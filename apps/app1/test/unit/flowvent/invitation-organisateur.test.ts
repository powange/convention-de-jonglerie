import { beforeEach, describe, expect, it, vi } from 'vitest'

import { chargerFlowvent } from './charger'

/**
 * Le lien d'activation d'un compte invité part à la personne, et n'est jamais rendu à
 * l'organisateur qui l'invite : il permet de choisir le mot de passe du compte.
 */
const EN_ATTENTE = {
  id: 7,
  email: 'camille@exemple.fr',
  prenom: 'Camille',
  password: null,
  isEmailVerified: false,
  googleId: null,
  facebookId: null,
}
const ACTIF = { ...EN_ATTENTE, password: 'empreinte', isEmailVerified: true }

const sendEmail = vi.fn()
const notifier = vi.fn()
const limiteur = vi.fn()
const prisma = {
  user: { findFirst: vi.fn(), findUnique: vi.fn(), findUniqueOrThrow: vi.fn(), create: vi.fn() },
  event: { findUniqueOrThrow: vi.fn() },
  organizer: { findFirst: vi.fn(), create: vi.fn() },
  editionOrganizer: { findFirst: vi.fn(), create: vi.fn() },
  passwordResetToken: { create: vi.fn() },
}
let corps: Record<string, unknown> = {}

const doublures = {
  globales: {
    prisma,
    readBody: async () => corps,
    createSuccessResponse: (data: unknown) => ({ success: true, data }),
  },
  modules: {
    'utils/emailService': { sendEmail, getSiteUrl: () => 'https://flowvent.org' },
    'utils/email-hash': { getEmailHash: () => 'empreinte' },
    'utils/validation-helpers': {
      sanitizeEmail: (e: string) => e.trim().toLowerCase(),
      sanitizeString: (s: string) => s.trim(),
    },
    'utils/notification-service': { NotificationService: { create: notifier } },
    'utils/quotas': { verifierAjout: vi.fn(), signalerAjout: vi.fn() },
    'utils/rate-limiter': { invitationRateLimiter: limiteur },
    'utils/organisateurs-evenement': {
      exigerDroitsAccordables: vi.fn(),
      exigerGestionDesOrganisateurs: async () => ({ eventId: 3, userId: 1 }),
      organisateurDeLaRoute: async () => ({ id: 9, organizer: { userId: 7 } }),
      droitsEnBase: (d: unknown) => d,
      schemaDroits: { safeParse: () => ({ success: true }) },
    },
  },
}

const reponses = () => sendEmail.mock.calls.map(([m]) => m as { to: string; text: string })

describe('Flowvent — inviter un organisateur', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    sendEmail.mockResolvedValue(true)
    notifier.mockResolvedValue(null)
    prisma.event.findUniqueOrThrow.mockResolvedValue({
      name: 'Festival',
      publicId: 'Abc123',
      ownerId: 2,
    })
    prisma.user.findUnique.mockResolvedValue(null)
    prisma.editionOrganizer.findFirst.mockResolvedValue(null)
    prisma.organizer.findFirst.mockResolvedValue({ id: 5 })
    prisma.editionOrganizer.create.mockResolvedValue({ id: 9 })
  })

  const renvoyer = () =>
    chargerFlowvent(
      'server/api/events/[id]/organizers/[organisateurId]/lien.post.ts',
      doublures
    ).default({})

  it('renvoie l’invitation à la personne, sans rendre le lien', async () => {
    prisma.user.findUniqueOrThrow.mockResolvedValue(EN_ATTENTE)
    const reponse = await renvoyer()
    expect(reponses()[0]!.to).toBe('camille@exemple.fr')
    expect(reponses()[0]!.text).toMatch(/invitation\?token=[0-9a-f]{64}/)
    expect(JSON.stringify(reponse)).not.toContain('token')
    expect(limiteur).toHaveBeenCalled()
  })

  it.each([
    ['a un mot de passe', ACTIF],
    ['se connecte par Google', { ...EN_ATTENTE, googleId: 'g-1' }],
    ['se connecte par Facebook', { ...EN_ATTENTE, facebookId: 'f-1' }],
  ])('refuse un compte qui %s', async (_, compte) => {
    prisma.user.findUniqueOrThrow.mockResolvedValue(compte)
    await expect(renvoyer()).rejects.toMatchObject({ status: 409 })
    expect(prisma.passwordResetToken.create).not.toHaveBeenCalled()
  })

  it('dit que le courriel n’est pas parti', async () => {
    prisma.user.findUniqueOrThrow.mockResolvedValue(EN_ATTENTE)
    sendEmail.mockResolvedValue(false)
    await expect(renvoyer()).rejects.toMatchObject({ status: 502 })
  })
})

describe('Flowvent — ajouter un organisateur', () => {
  // `schemaDroits` sert ici à composer un schéma zod : le vrai module est chargé.
  const { 'utils/organisateurs-evenement': _, ...modules } = doublures.modules
  const ajouter = () =>
    chargerFlowvent('server/api/events/[id]/organizers/index.post.ts', {
      globales: {
        ...doublures.globales,
        requireUserSession: async () => ({ user: { id: 1 } }),
        getRouterParam: () => '3',
      },
      modules: {
        ...modules,
        'droits-evenement': {
          droitsSurEvenement: async () => ({ voir: true, organisateurs: true }),
        },
        'evenement-public': { idDepuisLaRoute: async () => 3 },
      },
    }).default({})

  beforeEach(() => {
    vi.clearAllMocks()
    sendEmail.mockResolvedValue(true)
    notifier.mockResolvedValue(null)
    prisma.event.findUniqueOrThrow.mockResolvedValue({
      name: 'Festival',
      publicId: 'Abc123',
      ownerId: 2,
    })
    prisma.user.findUnique.mockResolvedValue(null)
    prisma.editionOrganizer.findFirst.mockResolvedValue(null)
    prisma.organizer.findFirst.mockResolvedValue({ id: 5 })
    prisma.editionOrganizer.create.mockResolvedValue({ id: 9 })
    corps = { identifiant: 'camille@exemple.fr', prenom: 'Camille', nom: 'Roux', droits: {} }
  })

  it('compte à créer : invitation envoyée, lien absent de la réponse', async () => {
    prisma.user.findFirst.mockResolvedValue(null)
    prisma.user.create.mockResolvedValue({ id: 7 })
    const reponse = await ajouter()
    expect(reponse.data).toEqual({ id: 9, invitation: true, courrielEnvoye: true })
    expect(reponses()).toHaveLength(1)
    expect(reponses()[0]!.text).toContain('/auth/invitation?token=')
  })

  it('compte en attente, invité par un autre événement : l’invitation part à SON adresse', async () => {
    prisma.user.findFirst.mockResolvedValue(EN_ATTENTE)
    const reponse = await ajouter()
    expect(reponse.data).toEqual({ id: 9, invitation: true, courrielEnvoye: true })
    expect(reponses()[0]!.to).toBe('camille@exemple.fr')
  })

  it('compte actif : prévenu par notification ET par courriel, sans lien d’activation', async () => {
    prisma.user.findFirst.mockResolvedValue(ACTIF)
    const reponse = await ajouter()
    expect(reponse.data).toEqual({ id: 9, invitation: false, courrielEnvoye: true })
    expect(notifier).toHaveBeenCalledOnce()
    expect(reponses()[0]!.text).toContain('https://flowvent.org/events/Abc123')
    expect(prisma.passwordResetToken.create).not.toHaveBeenCalled()
  })

  it('un courriel perdu n’annule pas l’ajout', async () => {
    prisma.user.findFirst.mockResolvedValue(ACTIF)
    sendEmail.mockResolvedValue(false)
    expect((await ajouter()).data).toEqual({ id: 9, invitation: false, courrielEnvoye: false })
  })
})
