import { describe, expect, it, vi } from 'vitest'

import { chargerFlowvent } from './charger'

/** Une saisie invalide est un refus expliqué (400), pas une panne du serveur (500). */
const lireLaBase = vi.fn()
const modele = { count: lireLaBase, findMany: lireLaBase, update: lireLaBase }

const charger = (route: string, requete: unknown) =>
  chargerFlowvent(`server/api/${route}`, {
    globales: {
      prisma: { user: modele, event: modele },
      requireUserSession: async () => ({ user: { id: 1 } }),
      getQuery: () => requete,
      readBody: async () => requete,
      createSuccessResponse: (data: unknown) => ({ success: true, data }),
    },
    modules: {
      'utils/administration': { exigerAdministrateur: async () => undefined },
      'utils/subscription': { isSubscriptionActive: () => false },
    },
  }).default

describe('Flowvent — une saisie invalide', () => {
  it.each([
    ['admin/users/index.get.ts', { page: '0' }],
    ['admin/users/index.get.ts', { tri: 'inconnu' }],
    ['admin/events/index.get.ts', { page: 'deux' }],
    ['profile/categories.put.ts', { isArtist: 'oui' }],
    ['profile/categories.put.ts', undefined],
  ])('%s refuse %j par un 400', async (route, requete) => {
    await expect(charger(route, requete)({})).rejects.toMatchObject({ status: 400 })
    expect(lireLaBase).not.toHaveBeenCalled()
  })

  it('une saisie valable garde sa réponse, sans enveloppe pour les listes d’administration', async () => {
    lireLaBase.mockImplementation(async (a: { take?: number }) => (a.take ? [] : 0))
    expect(await charger('admin/events/index.get.ts', { page: '2' })({})).toEqual({
      total: 0,
      parPage: 25,
      evenements: [],
    })
  })
})
