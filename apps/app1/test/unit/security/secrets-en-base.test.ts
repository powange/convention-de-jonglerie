import { createHash } from 'node:crypto'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  REPONSE_ANONYMISEE,
  anonymiserReponses,
  textesDe,
} from '../../../server/utils/anonymisation-billetterie'
import {
  chiffrerCleAnthropicEnBase,
  estChiffree,
  lireCleAnthropic,
} from '../../../server/utils/cle-anthropic'
import { encrypt } from '../../../server/utils/encryption'
import { masquerSecretsDeLAdresse } from '../../../server/utils/error-logger'
import {
  apiTokenAdminSelect,
  empreinteDuJeton,
  estUneEmpreinte,
  finDuJeton,
} from '../../../server/utils/jetons-api'
import { requireApiToken } from '../../../server/utils/public-api-auth'

/** Aucun secret ne doit se lire dans la base ni dans ses sauvegardes (SEC-10). */
const JETON = '0123456789abcdef0123456789abcdef'
const CLE = 'sk-ant-api03-exemple_de-cle'

const prisma = {
  apiToken: { findUnique: vi.fn(), update: vi.fn() },
  aiConfig: { findUnique: vi.fn(), updateMany: vi.fn() },
}

beforeEach(() => {
  vi.resetAllMocks()
  vi.stubGlobal('prisma', prisma)
  vi.stubGlobal('createError', (e: { message: string }) => Object.assign(new Error(e.message), e))
  vi.stubGlobal('getHeader', () => undefined)
  vi.stubGlobal('getQuery', (event: { query: object }) => event.query)
  vi.stubEnv('ENCRYPTION_SECRET', 'un-secret-de-test-assez-long-pour-scrypt')
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

describe('les tokens d’API', () => {
  /** Une base réduite à une ligne, retrouvée par la valeur exacte de sa colonne `token`. */
  const enBase = (token: string, ligne = {}) =>
    prisma.apiToken.findUnique.mockImplementation(async ({ where }) =>
      where.token === token
        ? { id: 1, name: 'Fédération', isActive: true, scopes: null, ...ligne }
        : null
    )
  const appeler = (token: string) => requireApiToken({ query: { token } } as never, 'editions')

  it('l’empreinte est celle que calcule la migration', () => {
    // CONCAT('sha256:', SHA2(token, 256))
    expect(empreinteDuJeton(JETON)).toBe(
      `sha256:${createHash('sha256').update(JETON).digest('hex')}`
    )
    expect(estUneEmpreinte(empreinteDuJeton(JETON))).toBe(true)
    expect(finDuJeton(JETON)).toBe('cdef')
  })

  it('l’administration ne lit jamais la colonne `token`', () => {
    expect(apiTokenAdminSelect).not.toHaveProperty('token')
  })

  it('un partenaire garde le token qu’il avait', async () => {
    enBase(empreinteDuJeton(JETON))
    await expect(appeler(JETON)).resolves.toEqual({ id: 1, name: 'Fédération' })
    expect(prisma.apiToken.update.mock.calls[0]![0].data).toEqual({ lastUsedAt: expect.any(Date) })
  })

  it('l’empreinte lue en base ne sert pas de token', async () => {
    enBase(empreinteDuJeton(JETON))
    await expect(appeler(empreinteDuJeton(JETON))).rejects.toMatchObject({ status: 401 })
  })

  it('un token encore en clair est accepté, puis converti', async () => {
    enBase(JETON)
    await expect(appeler(JETON)).resolves.toMatchObject({ id: 1 })
    expect(prisma.apiToken.update.mock.calls[0]![0].data).toMatchObject({
      token: empreinteDuJeton(JETON),
      tokenEnd: 'cdef',
    })
  })

  it('un token révoqué ou inconnu est refusé', async () => {
    enBase(empreinteDuJeton(JETON), { isActive: false })
    await expect(appeler(JETON)).rejects.toMatchObject({ status: 401 })
    await expect(appeler('autre')).rejects.toMatchObject({ status: 401 })
    expect(prisma.apiToken.update).not.toHaveBeenCalled()
  })
})

describe('la clé Anthropic', () => {
  it('se lit chiffrée comme en clair', () => {
    expect(estChiffree(CLE)).toBe(false)
    expect(estChiffree(encrypt(CLE))).toBe(true)
    expect(lireCleAnthropic(encrypt(CLE))).toBe(CLE)
    expect(lireCleAnthropic(CLE)).toBe(CLE)
    expect(lireCleAnthropic(null)).toBeNull()
  })

  it('illisible avec un autre secret, elle vaut absence de clé', () => {
    const erreur = vi.spyOn(console, 'error').mockImplementation(() => {})
    const chiffree = encrypt(CLE)
    vi.stubEnv('ENCRYPTION_SECRET', 'le-secret-d-un-autre-environnement')
    expect(lireCleAnthropic(chiffree)).toBeNull()
    expect(erreur).toHaveBeenCalledOnce()
    expect(erreur.mock.calls[0]!.join(' ')).not.toContain(chiffree)
  })

  it('restée en clair, elle est chiffrée au démarrage, sans écraser une saisie récente', async () => {
    prisma.aiConfig.findUnique.mockResolvedValue({ anthropicApiKey: CLE })
    prisma.aiConfig.updateMany.mockResolvedValue({ count: 1 })
    await expect(chiffrerCleAnthropicEnBase()).resolves.toBe(true)
    const { where, data } = prisma.aiConfig.updateMany.mock.calls[0]![0]
    expect(where).toEqual({ id: 'default', anthropicApiKey: CLE })
    expect(lireCleAnthropic(data.anthropicApiKey)).toBe(CLE)
  })

  it.each([
    ['absente', () => null],
    ['déjà chiffrée', () => encrypt(CLE)],
  ])('%s, elle n’est pas touchée', async (_nom, valeur) => {
    prisma.aiConfig.findUnique.mockResolvedValue({ anthropicApiKey: valeur() })
    await expect(chiffrerCleAnthropicEnBase()).resolves.toBe(false)
    expect(prisma.aiConfig.updateMany).not.toHaveBeenCalled()
  })
})

describe('l’adresse gardée par le journal d’erreurs', () => {
  it.each([
    [`/api/public/editions?token=${JETON}`, '/api/public/editions?token=***'],
    ['/a?limit=5&TOKEN=x&page=2#fin', '/a?limit=5&TOKEN=***&page=2#fin'],
    ['https://site.test/reset?token=x', 'https://site.test/reset?token=***'],
    ['/a?tokens=3&code=fr', '/a?tokens=3&code=fr'],
    ['/a/token=x', '/a/token=x'],
  ])('%s', (adresse, attendue) => expect(masquerSecretsDeLAdresse(adresse)).toBe(attendue))
})

describe('les réponses des participants', () => {
  it('garde les choix de liste et remplace ce qui a été écrit', () => {
    const choix = new Set(textesDe(['Végétarien', { label: 'Sans gluten' }]))
    expect(
      anonymiserReponses(
        [
          { name: 'Régime', answer: 'Végétarien', customFieldId: 3 },
          { name: 'Autre régime', answer: 'Sans gluten' },
          { name: 'Majeur', answer: 'Oui' },
          { name: 'Téléphone', answer: '0600000000' },
          { name: 'Vide', answer: '' },
        ],
        choix
      )
    ).toEqual([
      { name: 'Régime', answer: 'Végétarien', customFieldId: 3 },
      { name: 'Autre régime', answer: 'Sans gluten' },
      { name: 'Majeur', answer: 'Oui' },
      { name: 'Téléphone', answer: REPONSE_ANONYMISEE },
      { name: 'Vide', answer: '' },
    ])
  })

  it('n’en garde rien quand la forme est inattendue', () => {
    expect(anonymiserReponses({ note: 'Jean' }, new Set())).toBeNull()
  })
})
