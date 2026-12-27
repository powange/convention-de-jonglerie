import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

import { describe, expect, it, vi } from 'vitest'

import { chargerFlowvent } from '../flowvent/charger'

/** Les en-têtes de protection de Flowvent. Sa configuration est lue comme du texte (cf. charger.ts). */
const config = readFileSync(
  join(resolve(process.cwd(), '..', '..'), 'apps/app2/nuxt.config.ts'),
  'utf8'
)

describe('Flowvent — en-têtes de protection', () => {
  it.each([
    ['X-Content-Type-Options', 'nosniff'],
    ['X-Frame-Options', 'SAMEORIGIN'],
    ['Referrer-Policy', 'strict-origin-when-cross-origin'],
  ])('%s est envoyé sur toutes les adresses', (nom, valeur) => {
    const regle = /'\/\*\*': \{\s*headers: \{([^}]*)\}/.exec(config)?.[1] ?? ''
    expect(regle).toContain(`'${nom}': '${valeur}'`)
  })

  it('le rendu n’annonce plus le logiciel', () => {
    const hook = vi.fn()
    chargerFlowvent('server/plugins/sans-x-powered-by.ts', {
      globales: { defineNitroPlugin: (f: (app: unknown) => void) => f({ hooks: { hook } }) },
    })
    expect(hook.mock.calls[0]![0]).toBe('render:response')
    const reponse = { headers: { 'content-type': 'text/html', 'x-powered-by': 'Nuxt' } }
    hook.mock.calls[0]![1](reponse)
    expect(reponse.headers).toEqual({ 'content-type': 'text/html' })
  })
})
