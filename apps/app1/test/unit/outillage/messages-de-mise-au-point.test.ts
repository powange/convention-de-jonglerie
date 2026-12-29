import { readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

import ts from 'typescript'
import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  addSSEConnection,
  broadcastToEditionSSE,
  removeSSEConnection,
} from '../../../../../layers/core/server/socle/sse-manager'

/**
 * Les messages de mise au point ne partent pas en production.
 *
 * - Côté navigateur, un `console.log` doit être sous une condition de développement.
 * - Côté serveur, ce qui s'exécute à chaque connexion, diffusion ou notification passe par
 *   `createLogger(…).debug`, muet en production tant que `LOG_LEVEL` ne le demande pas.
 */
const RACINE = resolve(import.meta.dirname, '../../../../..')

const TEMPS_REEL = [
  'layers/core/server/socle/sse-manager.ts',
  'layers/ticketing/server/utils/ticketing-counter-sse.ts',
  'layers/ticketing/server/api/editions/[id]/ticketing/counters',
  'apps/app1/server/api/notifications/stream.get.ts',
  'apps/app1/server/utils/notification-stream-manager.ts',
  'apps/app1/server/utils/conversation-presence-service.ts',
  'apps/app1/server/utils/notification-service.ts',
  'apps/app1/server/utils/geocoding.ts',
]
const NAVIGATEUR = [
  'apps/app1/app',
  'apps/app2/app',
  ...readdirSync(join(RACINE, 'layers')).map((layer) => `layers/${layer}/app`),
]

function fichiers(relatif: string): string[] {
  if (/\.(ts|vue)$/.test(relatif)) return [relatif]
  try {
    return readdirSync(join(RACINE, relatif), { recursive: true, encoding: 'utf8' })
      .filter((f) => /\.(ts|vue)$/.test(f))
      .map((f) => `${relatif}/${f}`)
  } catch {
    return [] // un layer sans dossier `app`
  }
}

/** Les `console.log` d'un fichier qui ne sont sous aucune condition de développement. */
function messagesNus(relatif: string): string[] {
  let code = readFileSync(join(RACINE, relatif), 'utf8')
  if (relatif.endsWith('.vue')) {
    code = [...code.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)].map((m) => m[1]).join('\n')
  }
  if (!code.includes('console.')) return []
  const source = ts.createSourceFile(relatif, code, ts.ScriptTarget.Latest, true)
  const nus: string[] = []
  const visiter = (noeud: ts.Node) => {
    if (
      ts.isCallExpression(noeud) &&
      /^console\.(log|info|debug)$/.test(noeud.expression.getText()) &&
      !enDeveloppement(noeud)
    ) {
      nus.push(`${relatif} : ${noeud.getText().slice(0, 80)}`)
    }
    ts.forEachChild(noeud, visiter)
  }
  visiter(source)
  return nus
}

function enDeveloppement(noeud: ts.Node): boolean {
  for (let n = noeud; n.parent; n = n.parent) {
    const parent = n.parent
    if (
      ts.isIfStatement(parent) &&
      parent.thenStatement === n &&
      /import\.meta\.dev/.test(parent.expression.getText())
    ) {
      return true
    }
  }
  return false
}

describe('messages de mise au point', () => {
  it('le navigateur n’en affiche aucun en production', () => {
    const examines = NAVIGATEUR.flatMap(fichiers)
    expect(examines.length).toBeGreaterThan(300)
    expect(examines.flatMap(messagesNus)).toEqual([])
  })

  it('le temps réel et les notifications passent par le journal à niveaux', () => {
    const examines = TEMPS_REEL.flatMap(fichiers)
    expect(examines.length).toBeGreaterThan(10)
    expect(examines.flatMap(messagesNus)).toEqual([])
  })
})

describe('diffusion en temps réel', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
  })

  const diffuser = () => {
    const recus: string[] = []
    const pousser = (message: string) => void recus.push(message)
    addSSEConnection(1, pousser)
    broadcastToEditionSSE(1, { type: 'essai' })
    removeSSEConnection(1, pousser)
    return recus
  }

  it('reste muette en production, et délivre toujours', () => {
    vi.stubEnv('NODE_ENV', 'production')
    vi.stubEnv('LOG_LEVEL', '')
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})

    expect(diffuser()).toEqual(['{"type":"essai"}'])
    expect(log).not.toHaveBeenCalled()
  })

  it('reparle avec LOG_LEVEL=debug', () => {
    vi.stubEnv('NODE_ENV', 'production')
    vi.stubEnv('LOG_LEVEL', 'debug')
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})

    diffuser()
    expect(log.mock.calls.flat().join('\n')).toContain('Diffusion à 1 client(s)')
  })
})
