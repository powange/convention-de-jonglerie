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
const trouver = vi.fn()
const repondre = (fichier: string, path = '/') =>
  chargerFlowvent(fichier, {
    globales: {
      prisma: { event: { findUnique: trouver } },
      setResponseHeader: (_e: unknown, nom: string, valeur: string) => (entetes[nom] = valeur),
    },
    modules: { emailService: { getSiteUrl: () => `${SITE}/` } },
  }).default({ path })
const environnement = (env: { NODE_ENV: string; NUXT_ENV?: string }) => {
  vi.stubEnv('NODE_ENV', env.NODE_ENV)
  vi.stubEnv('NUXT_ENV', env.NUXT_ENV ?? '')
}

afterEach(() => {
  trouver.mockReset()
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

  it('hors production : tout est refusé à l’index, et le plan n’existe pas', async () => {
    environnement(RELEASE)
    await repondre('server/middleware/hors-index.ts')
    expect(entetes['X-Robots-Tag']).toBe('noindex, nofollow')
    expect(() => repondre('server/routes/sitemap.xml.ts')).toThrow('indisponible')
    // Une page interdite de lecture ne montrerait pas son refus d'indexation.
    expect(repondre('server/routes/robots.txt.ts')).toBe('User-agent: *\nAllow: /\n')
  })

  it('en production : rien n’est refusé, sauf les espaces privés', async () => {
    environnement(PROD)
    await repondre('server/middleware/hors-index.ts')
    expect(entetes).toEqual({})
    const robots = repondre('server/routes/robots.txt.ts') as string
    // Interdites de lecture, les pages d'événement ne pourraient pas montrer leur refus.
    expect(robots).not.toContain('/events')
    expect(robots).toContain('Disallow: /dashboard\n')
    expect(robots).not.toMatch(/^Disallow: \/$/m)
    expect(robots).toContain(`\nSitemap: ${SITE}/sitemap.xml\n`)
  })

  it.each([
    '/events/AbC-123',
    '/events/AbC-123?utm_source=x',
    '/events/AbC-123/program',
    '/events/AbC-123/shows-call/4',
    '/shows-call/open',
  ])('en production, un événement ne se trouve que par son lien : %s', async (chemin) => {
    environnement(PROD)
    trouver.mockResolvedValue({ pagePublique: true, indexationAutorisee: false })
    await repondre('server/middleware/hors-index.ts', chemin)
    expect(entetes['X-Robots-Tag']).toBe('noindex, nofollow')
  })

  it.each(['/', '/pricing', '/privacy-policy', '/login', '/eventsmania'])(
    'en production, %s reste indexable',
    async (chemin) => {
      environnement(PROD)
      await repondre('server/middleware/hors-index.ts', chemin)
      expect(entetes).toEqual({})
    }
  )

  describe('quand l’organisateur autorise les moteurs de recherche', () => {
    const demander = async (chemin: string, evenement: unknown) => {
      environnement(PROD)
      trouver.mockImplementation(async () => {
        if (evenement instanceof Error) throw evenement
        return evenement
      })
      await repondre('server/middleware/hors-index.ts', chemin)
      return entetes['X-Robots-Tag']
    }
    const AUTORISE = { pagePublique: true, indexationAutorisee: true }

    it.each(['/events/AbC', '/events/AbC/?x=1', '/events/AbC/program', '/events/AbC/shows-call/4'])(
      '%s s’indexe',
      async (chemin) => {
        expect(await demander(chemin, AUTORISE)).toBeUndefined()
        expect(trouver).toHaveBeenCalledWith(
          expect.objectContaining({ where: { publicId: 'AbC' } })
        )
      }
    )

    it.each(['/events/12', '/events/AbC/gestion', '/events/AbC/artist-space', '/shows-call/open'])(
      '%s ne s’indexe toujours pas',
      async (chemin) => {
        expect(await demander(chemin, AUTORISE)).toBe('noindex, nofollow')
      }
    )

    it('pas tant que la page est fermée, ni pour un événement inconnu, ni si la base ne répond pas', async () => {
      for (const reponse of [{ ...AUTORISE, pagePublique: false }, null, new Error('panne')]) {
        expect(await demander('/events/AbC', reponse)).toBe('noindex, nofollow')
      }
    })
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
