import { beforeEach, describe, expect, it, vi } from 'vitest'

import { chargerFlowvent } from './charger'

/**
 * Les écrans partagés cherchent une personne par `/api/users/search`. La route n'existait que dans
 * app1 : dans Flowvent, on ne pouvait pas ajouter quelqu'un qui avait déjà un compte.
 */
const PERSONNE = { id: 7, pseudo: 'camille', email: 'camille@exemple.fr' }
const ORGANISATEUR = { isGlobalAdmin: false, events: [{ id: 1 }], organizers: [] }

const findUnique = vi.fn()
const limiteur = vi.fn()
let compte: unknown
let requete: Record<string, unknown>

const { default: chercher } = chargerFlowvent('server/api/users/search.get.ts', {
  globales: {
    prisma: { user: { findUnique } },
    getQuery: () => requete,
    createSuccessResponse: (data: unknown) => ({ success: true, data }),
  },
  modules: {
    'utils/api-helpers': { wrapApiHandler: (f: unknown) => f },
    'utils/api-rate-limiter': { personSearchRateLimiter: limiteur },
    'utils/auth-utils': { requireAuth: () => ({ id: 1 }) },
  },
})

/** Les recherches de personne, hors lecture du compte de l'appelant. */
const recherches = () => findUnique.mock.calls.map(([a]) => a).filter((a) => 'email' in a.where)

beforeEach(() => {
  compte = ORGANISATEUR
  requete = { emailExact: PERSONNE.email }
  limiteur.mockReset().mockResolvedValue(undefined)
  findUnique.mockReset().mockImplementation(async ({ where }) => {
    if (where.id === 1) return compte
    return where.email === PERSONNE.email ? PERSONNE : null
  })
})

describe('Flowvent — rechercher une personne par son adresse', () => {
  it('la trouve, sans tenir compte des majuscules ni des espaces autour', async () => {
    requete = { emailExact: ' Camille@Exemple.fr ' }
    expect(await chercher({})).toEqual({ success: true, data: { users: [PERSONNE] } })
  })

  it('rend une liste vide pour une adresse inconnue', async () => {
    requete = { emailExact: 'personne@exemple.fr' }
    expect((await chercher({})).data.users).toEqual([])
  })

  it('ne lit que l’identité dont les écrans se servent', async () => {
    await chercher({})
    expect(Object.keys(recherches()[0].select).sort()).toEqual(
      ['id', 'pseudo', 'prenom', 'nom', 'profilePicture', 'email', 'emailHash'].sort()
    )
  })

  it.each([
    ['un nom', 'camille'],
    ['un début d’adresse', 'camille@'],
    ['rien', undefined],
  ])('refuse %s', async (_quoi, emailExact) => {
    requete = { emailExact }
    await expect(chercher({})).rejects.toThrow()
    expect(recherches()).toEqual([])
  })

  it('se refuse à qui ne gère aucun événement', async () => {
    compte = { isGlobalAdmin: false, events: [], organizers: [] }
    await expect(chercher({})).rejects.toMatchObject({ status: 403 })
    expect(recherches()).toEqual([])
  })

  it.each([
    [
      'organisatrice de l’événement d’un autre',
      { ...ORGANISATEUR, events: [], organizers: [{ id: 4 }] },
    ],
    ['administratrice', { isGlobalAdmin: true, events: [], organizers: [] }],
  ])('s’ouvre à une personne %s', async (_qui, valeur) => {
    compte = valeur
    expect((await chercher({})).data.users).toEqual([PERSONNE])
  })

  it('compte chaque recherche dans la limite de fréquence', async () => {
    limiteur.mockRejectedValue(Object.assign(new Error('trop'), { status: 429 }))
    await expect(chercher({})).rejects.toMatchObject({ status: 429 })
    expect(findUnique).not.toHaveBeenCalled()
  })
})
