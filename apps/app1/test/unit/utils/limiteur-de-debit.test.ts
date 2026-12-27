import { beforeAll, describe, expect, it, vi } from 'vitest'

import { adresseDuClient } from '#core/server/socle/adresse-client'
import {
  authRateLimiter,
  codeParCompteRateLimiter,
  connexionParCompteRateLimiter,
} from '#core/server/socle/limiteur-de-debit'

/**
 * Ce qu'une limite de tentatives doit compter ensemble, dans app1 comme dans Flowvent.
 */
const CLOUDFLARE = '172.68.10.20'
const PROXY = '172.18.0.3'

function requete({
  path = '/api/auth/login',
  route,
  xff,
  cf,
  socket = PROXY,
}: {
  path?: string
  route?: string
  xff?: string
  cf?: string
  socket?: string
}) {
  return {
    path,
    context: route ? { matchedRoute: { path: route } } : {},
    node: {
      req: {
        headers: {
          ...(xff ? { 'x-forwarded-for': xff } : {}),
          ...(cf ? { 'cf-connecting-ip': cf } : {}),
        },
        socket: { remoteAddress: socket },
      },
    },
  } as never
}

describe('adresse du client', () => {
  it.each([
    [
      'le relais Cloudflare, ajouté au bout',
      { xff: `203.0.113.9, ${CLOUDFLARE}`, cf: '203.0.113.9' },
    ],
    ['un proxy qui ne transmet que le relais', { xff: CLOUDFLARE, cf: '203.0.113.9' }],
    ['un proxy qui a déjà retrouvé le client', { xff: '203.0.113.9', cf: '203.0.113.9' }],
    ['un tunnel, tout étant interne', { xff: '172.18.0.9', cf: '203.0.113.9' }],
    ['sans Cloudflare', { xff: '203.0.113.9, 10.0.0.2' }],
    ['sans proxy', { socket: '::ffff:203.0.113.9' }],
  ])('la retrouve derrière %s', (_, r) => {
    expect(adresseDuClient(requete(r))).toBe('203.0.113.9')
  })

  it('⚠️ ignore ce que le client écrit lui-même en tête de chaîne', () => {
    expect(
      adresseDuClient(requete({ xff: `1.2.3.4, 203.0.113.9, ${CLOUDFLARE}`, cf: '203.0.113.9' }))
    ).toBe('203.0.113.9')
    expect(adresseDuClient(requete({ xff: '1.2.3.4, 203.0.113.9' }))).toBe('203.0.113.9')
  })

  it('⚠️ n’écoute pas `cf-connecting-ip` venu d’ailleurs que de Cloudflare', () => {
    expect(adresseDuClient(requete({ xff: '203.0.113.9', cf: '1.2.3.4' }))).toBe('203.0.113.9')
  })
})

describe('limite de tentatives', () => {
  beforeAll(() => {
    vi.stubGlobal('createError', (e: object) => Object.assign(new Error('limite'), e))
  })

  /** Combien de tentatives passent sur trente. */
  async function passent(faire: (i: number) => Promise<unknown>) {
    let n = 0
    for (let i = 0; i < 30; i += 1) {
      await faire(i).then(
        () => (n += 1),
        () => null
      )
    }
    return n
  }

  it('cinq par minute, quels que soient les paramètres de la requête', async () => {
    expect(
      await passent((i) =>
        authRateLimiter(requete({ path: `/api/auth/login?x=${i}`, xff: '198.51.100.1' }))
      )
    ).toBe(5)
  })

  it('cinq par minute, quelle que soit l’écriture du chemin', async () => {
    expect(
      await passent((i) =>
        authRateLimiter(
          requete({
            path: `/api/auth/login${'/'.repeat(i % 2)}`,
            route: '/api/auth/login',
            xff: '198.51.100.2',
          })
        )
      )
    ).toBe(5)
  })

  it('cinq par minute, quel que soit le début de `x-forwarded-for`', async () => {
    expect(
      await passent((i) =>
        authRateLimiter(requete({ xff: `10.1.1.${i}, 9.9.9.${i}, 198.51.100.3` }))
      )
    ).toBe(5)
  })

  it('deux visiteurs derrière le même relais ne partagent pas leur compteur', async () => {
    const depuis = (cf: string) => () => authRateLimiter(requete({ xff: CLOUDFLARE, cf }))
    expect(await passent(depuis('198.51.100.4'))).toBe(5)
    expect(await passent(depuis('198.51.100.5'))).toBe(5)
  })

  it('par compte : dix codes, et un mot de passe bien plus largement', async () => {
    expect(await passent(() => codeParCompteRateLimiter(1))).toBe(10)
    expect(await passent(() => codeParCompteRateLimiter(2))).toBe(10)
    // Au-dessus de ce qu'une seule machine peut tenter : elle ne doit pas pouvoir verrouiller.
    expect(await passent(() => connexionParCompteRateLimiter(1))).toBe(30)
  })
})
