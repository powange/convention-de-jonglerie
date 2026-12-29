import { existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

import { afterEach, describe, expect, it, vi } from 'vitest'

import { chargerFlowvent } from './charger'

/** Ce que Flowvent dit aux moteurs de recherche : la production seule, et rien de privé. */
const APP2 = resolve(import.meta.dirname, '../../../../app2')
const r = chargerFlowvent('shared/referencement.ts')
const SITE = 'https://flowvent.org'
const PROD = { NODE_ENV: 'production' }
const RELEASE = { NODE_ENV: 'production', NUXT_ENV: 'release' }

let entetes: Record<string, string> = {}
const repondre = (fichier: string) =>
  chargerFlowvent(fichier, {
    globales: {
      setResponseHeader: (_e: unknown, nom: string, valeur: string) => (entetes[nom] = valeur),
    },
    modules: { emailService: { getSiteUrl: () => `${SITE}/` } },
  }).default({})
const environnement = (env: { NODE_ENV: string; NUXT_ENV?: string }) => {
  vi.stubEnv('NODE_ENV', env.NODE_ENV)
  vi.stubEnv('NUXT_ENV', env.NUXT_ENV ?? '')
}

afterEach(() => {
  vi.unstubAllEnvs()
  entetes = {}
})

describe('Flowvent — adresse canonique', () => {
  it.each([
    ['/', `${SITE}/`],
    ['/pricing', `${SITE}/pricing`],
    ['/pricing/', `${SITE}/pricing`],
    ['/events/AbC-123', `${SITE}/events/AbC-123`],
    ['/events/AbC-123/shows-call/4', `${SITE}/events/AbC-123/shows-call/4`],
  ])('%s', (chemin, attendu) => {
    expect(r.adresseCanonique(SITE, chemin)).toBe(attendu)
    expect(r.adresseCanonique(`${SITE}/`, chemin)).toBe(attendu)
  })

  it.each([
    '/dashboard',
    '/admin/utilisateurs/3',
    '/events/new',
    '/events/12',
    '/events/12/program',
    '/events/AbC/gestion',
    '/events/AbC/artist-space',
    '/events/AbC/volunteers/notification/g1/confirm',
    '/survey/un-jeton-personnel',
    '/auth/reset-password',
  ])('aucune pour %s', (chemin) => {
    expect(r.adresseCanonique(SITE, chemin)).toBeNull()
  })

  it('aucune sans adresse du site', () => {
    expect(r.adresseCanonique('', '/')).toBeNull()
  })
})

describe('Flowvent — indexation', () => {
  it('la production seulement', () => {
    expect(r.estIndexable(PROD)).toBe(true)
    expect(r.estIndexable(RELEASE)).toBe(false)
    expect(r.estIndexable({ NODE_ENV: 'development' })).toBe(false)
  })

  it('le site de test se déclare bien comme tel, et pas la production', () => {
    const compose = (nom: string) => readFileSync(join(APP2, `docker-compose.${nom}.yml`), 'utf8')
    expect(compose('release')).toMatch(/^\s+NUXT_ENV: 'release'$/m)
    expect(compose('prod')).not.toMatch(/^\s+NUXT_ENV:/m)
  })

  it('hors production : tout est refusé à l’index, et le plan n’existe pas', () => {
    environnement(RELEASE)
    repondre('server/middleware/hors-index.ts')
    expect(entetes['X-Robots-Tag']).toBe('noindex, nofollow')
    expect(() => repondre('server/routes/sitemap.xml.ts')).toThrow('indisponible')
    // Une page interdite de lecture ne montrerait pas son refus d'indexation.
    expect(repondre('server/routes/robots.txt.ts')).toBe('User-agent: *\nAllow: /\n')
  })

  it('en production : rien n’est refusé, sauf les espaces privés', () => {
    environnement(PROD)
    repondre('server/middleware/hors-index.ts')
    expect(entetes).toEqual({})
    const robots = repondre('server/routes/robots.txt.ts') as string
    expect(robots).toContain('Disallow: /events/*/gestion\n')
    expect(robots).toContain('Disallow: /dashboard\n')
    expect(robots).not.toMatch(/^Disallow: \/$/m)
    expect(robots).toContain(`\nSitemap: ${SITE}/sitemap.xml\n`)
  })

  it('le plan ne contient que les pages de Flowvent, aucun événement', () => {
    environnement(PROD)
    const plan = repondre('server/routes/sitemap.xml.ts') as string
    expect([...plan.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1])).toEqual([
      `${SITE}/`,
      `${SITE}/pricing`,
      `${SITE}/privacy-policy`,
    ])
    expect(entetes['content-type']).toContain('application/xml')
  })
})

describe('Flowvent — image de partage', () => {
  it('existe, aux dimensions attendues par les aperçus', () => {
    const fichier = join(APP2, 'public', r.IMAGE_DE_PARTAGE.split('?')[0])
    expect(existsSync(fichier)).toBe(true)
    const png = readFileSync(fichier)
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1200, 630])
  })

  it('porte une adresse complète, sans toucher à celles qui le sont déjà', () => {
    expect(r.adresseComplete(`${SITE}/`, '/uploads/a.jpg')).toBe(`${SITE}/uploads/a.jpg`)
    expect(r.adresseComplete(SITE, 'https://ailleurs.fr/a.jpg')).toBe('https://ailleurs.fr/a.jpg')
  })
})
