import { beforeEach, describe, expect, it, vi } from 'vitest'

import { chargerFlowvent } from './charger'

/**
 * « Gérer les organisateurs » ne donne pas les autres droits : on n'accorde, ne retire et ne
 * modifie que ce qu'on a soi-même, et jamais ses propres droits. Le propriétaire garde tout.
 */
const COLONNES = {
  canEditEvent: false,
  canManageOrganizers: false,
  canManageVolunteers: false,
  canManageStock: false,
  canManageArtists: false,
  canManageMeals: false,
  canManageTicketing: false,
  canManageTreasury: false,
}
const PROPRIETAIRE = 1
const DELEGUE = 2
const AUTRE = 3

let appelant = DELEGUE
let corps: Record<string, unknown> = {}
/** La ligne visée par la route. */
let cible: Record<string, unknown> = {}

const prisma = {
  event: { findUnique: vi.fn(), findUniqueOrThrow: vi.fn() },
  user: { findUnique: vi.fn(), findFirst: vi.fn() },
  organizer: { findFirst: vi.fn() },
  editionOrganizer: {
    findFirst: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
    create: vi.fn(),
  },
}
const doublures = {
  globales: {
    prisma,
    requireUserSession: async () => ({ user: { id: appelant } }),
    getRouterParam: () => '9',
    readBody: async () => corps,
    createSuccessResponse: (data: unknown) => ({ success: true, data }),
  },
  modules: {
    'nitropack/runtime': { useEvent: () => ({ method: 'GET' }) },
    'evenement-public': { idDepuisLaRoute: async () => 3 },
    quotas: { verifierAjout: vi.fn(), evenementsEnSurnombre: vi.fn(), etatDesQuotas: vi.fn() },
    subscription: { selectionCouverture: {}, couvertureDe: vi.fn() },
    invitation: {
      selectionActivation: {},
      estEnAttente: () => false,
      envoyerAjoutOrganisateur: vi.fn(),
    },
    'notification-service': { NotificationService: { create: async () => null } },
    'rate-limiter': { invitationRateLimiter: vi.fn() },
    'validation-helpers': { sanitizeEmail: (e: string) => e },
  },
}
const DOSSIER = 'server/api/events/[id]/organizers'
const appeler = (fichier: string) => chargerFlowvent(`${DOSSIER}/${fichier}`, doublures).default({})
const regler = (c: Record<string, unknown>) => {
  corps = c
  return appeler('[organisateurId].patch.ts')
}

describe('Flowvent — les droits qu’un organisateur peut donner', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    appelant = DELEGUE
    cible = { id: 9, ...COLONNES, organizer: { userId: AUTRE } }
    prisma.event.findUnique.mockResolvedValue({ ownerId: PROPRIETAIRE })
    prisma.event.findUniqueOrThrow.mockResolvedValue({
      name: 'Festival',
      publicId: 'Abc',
      ownerId: PROPRIETAIRE,
    })
    prisma.user.findUnique.mockResolvedValue({ isGlobalAdmin: false, pseudo: 'x' })
    prisma.user.findFirst.mockResolvedValue({ id: AUTRE, email: 'a@b.fr', prenom: 'A' })
    prisma.organizer.findFirst.mockResolvedValue({ id: 5 })
    // Le délégué gère les organisateurs et les bénévoles, rien d'autre.
    prisma.editionOrganizer.findFirst.mockImplementation(async ({ where }: any) => {
      if (where.id) return cible
      return where.organizer.userId === DELEGUE
        ? { ...COLONNES, canManageOrganizers: true, canManageVolunteers: true }
        : null
    })
    prisma.editionOrganizer.update.mockImplementation(async ({ data }: any) => ({
      ...COLONNES,
      ...data,
    }))
    prisma.editionOrganizer.create.mockResolvedValue({ id: 10 })
  })

  it('accorde un droit qu’on a', async () => {
    const reponse = await regler({ benevoles: true })
    expect(reponse.data.droits.benevoles).toBe(true)
  })

  it('refuse d’accorder un droit qu’on n’a pas', async () => {
    await expect(regler({ billetterie: true })).rejects.toMatchObject({ status: 403 })
    expect(prisma.editionOrganizer.update).not.toHaveBeenCalled()
  })

  it('refuse de retirer un droit qu’on n’a pas', async () => {
    cible.canManageTreasury = true
    await expect(regler({ tresorerie: false })).rejects.toMatchObject({ status: 403 })
  })

  it('ne refuse pas un droit renvoyé sans changement', async () => {
    cible.canManageTreasury = true
    await regler({ tresorerie: true, benevoles: true })
    expect(prisma.editionOrganizer.update).toHaveBeenCalledOnce()
  })

  it('refuse de modifier ses propres droits, même un droit qu’on a', async () => {
    cible.organizer = { userId: DELEGUE }
    await expect(regler({ benevoles: true })).rejects.toMatchObject({
      status: 403,
      message: expect.stringContaining('vos propres droits'),
    })
  })

  it('laisse le propriétaire et un administrateur tout régler', async () => {
    appelant = PROPRIETAIRE
    expect((await regler({ tresorerie: true })).data.droits.tresorerie).toBe(true)
    appelant = 42
    prisma.user.findUnique.mockResolvedValue({ isGlobalAdmin: true })
    expect((await regler({ billetterie: true })).data.droits.billetterie).toBe(true)
  })

  it('applique la même règle à l’ajout', async () => {
    corps = { identifiant: 'pseudo', droits: { benevoles: true, tresorerie: true } }
    await expect(appeler('index.post.ts')).rejects.toMatchObject({ status: 403 })
    corps = { identifiant: 'pseudo', droits: { benevoles: true, tresorerie: false } }
    prisma.editionOrganizer.findFirst.mockImplementation(async ({ where }: any) =>
      where.organizer?.userId === DELEGUE
        ? { ...COLONNES, canManageOrganizers: true, canManageVolunteers: true }
        : null
    )
    expect((await appeler('index.post.ts')).data.id).toBe(10)
  })

  it('ne retire pas quelqu’un qui a plus de droits, mais laisse quitter l’équipe', async () => {
    cible.canManageTreasury = true
    await expect(appeler('[organisateurId].delete.ts')).rejects.toMatchObject({ status: 403 })
    cible = { ...cible, canManageTreasury: false, canManageVolunteers: true }
    await appeler('[organisateurId].delete.ts')
    cible = { ...cible, canManageTreasury: true, organizer: { userId: DELEGUE } }
    await appeler('[organisateurId].delete.ts')
    expect(prisma.editionOrganizer.delete).toHaveBeenCalledTimes(2)
  })
})
