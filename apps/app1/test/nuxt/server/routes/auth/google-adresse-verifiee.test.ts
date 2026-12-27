import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { H3Event } from 'h3'

/**
 * SEC-8 — une adresse que Google ne déclare pas vérifiée ne rattache ni ne crée aucun compte.
 *
 * La route est jouée pour de vrai : seuls les appels à Google, les cookies et l'ouverture de
 * session sont doublés.
 */
const { fetchGoogle, redirection, ouvrirSession, cookies } = vi.hoisted(() => ({
  fetchGoogle: vi.fn(),
  redirection: vi.fn((_event: unknown, adresse: string) => adresse),
  ouvrirSession: vi.fn(),
  cookies: {} as Record<string, string>,
}))

vi.mock('ofetch', async (original) => ({
  ...(await original<typeof import('ofetch')>()),
  $fetch: fetchGoogle,
}))
vi.mock('h3', async (original) => ({
  ...(await original<typeof import('h3')>()),
  getQuery: () => ({ code: 'code', state: 'etat' }),
  getCookie: (_event: unknown, nom: string) => cookies[nom],
  setCookie: vi.fn(),
  getRequestURL: () => new URL('https://site.exemple/auth/google'),
  sendRedirect: redirection,
}))
vi.mock('../../../../../server/utils/session-helpers', () => ({ ouvrirSession }))

import googleHandler from '../../../../../../../layers/auth/server/routes/auth/google.get'

const prismaMock = (globalThis as any).prisma

const compte = {
  id: 7,
  email: 'camille@exemple.fr',
  pseudo: 'camille',
  isEmailVerified: true,
  profilePicture: null,
  authProvider: 'email',
  googleId: null as string | null,
  sessionVersion: 0,
}

const REFUS = '/login?erreur=google-adresse-non-verifiee'

function reponseGoogle(attestation: Record<string, unknown>) {
  fetchGoogle.mockResolvedValueOnce({ access_token: 'jeton' }).mockResolvedValueOnce({
    sub: 'google-1',
    email: compte.email,
    name: 'Camille',
    ...attestation,
  })
}

/** Les comptes trouvables : par identifiant Google, puis par adresse. */
function comptesEnBase(trouves: { parIdentifiant?: unknown; parAdresse?: unknown }) {
  prismaMock.user.findUnique.mockImplementation(({ where }: any) =>
    Promise.resolve(
      where.googleId
        ? (trouves.parIdentifiant ?? null)
        : where.email
          ? (trouves.parAdresse ?? null)
          : null
    )
  )
}

describe('connexion Google et adresse vérifiée', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    fetchGoogle.mockReset()
    vi.stubEnv('NUXT_OAUTH_GOOGLE_CLIENT_ID', 'client')
    vi.stubEnv('NUXT_OAUTH_GOOGLE_CLIENT_SECRET', 'secret')
    for (const nom of Object.keys(cookies)) Reflect.deleteProperty(cookies, nom)
    cookies.oauth_state = 'etat'
    prismaMock.user.update.mockResolvedValue(compte)
    prismaMock.user.create.mockResolvedValue(compte)
  })

  it.each([
    ['déclarée non vérifiée', { email_verified: false }],
    ['sans attestation', {}],
  ])('ne rattache pas un compte existant par une adresse %s', async (_, attestation) => {
    comptesEnBase({ parAdresse: compte })
    reponseGoogle(attestation)

    await expect(googleHandler({} as H3Event)).resolves.toBe(REFUS)
    expect(ouvrirSession).not.toHaveBeenCalled()
    expect(prismaMock.user.update).not.toHaveBeenCalled()
  })

  it('ne crée pas de compte sur une adresse non vérifiée', async () => {
    comptesEnBase({})
    reponseGoogle({ email_verified: false })

    await expect(googleHandler({} as H3Event)).resolves.toBe(REFUS)
    expect(prismaMock.user.create).not.toHaveBeenCalled()
    expect(ouvrirSession).not.toHaveBeenCalled()
  })

  it('garde la destination demandée dans le refus', async () => {
    cookies.oauth_returnTo = '/editions/3?onglet=repas'
    comptesEnBase({ parAdresse: compte })
    reponseGoogle({ email_verified: false })

    await expect(googleHandler({} as H3Event)).resolves.toBe(
      `${REFUS}&returnTo=${encodeURIComponent('/editions/3?onglet=repas')}`
    )
  })

  it('connecte un compte déjà lié à Google, quelle que soit l’attestation', async () => {
    comptesEnBase({ parIdentifiant: { ...compte, googleId: 'google-1' } })
    reponseGoogle({ email_verified: false })

    await expect(googleHandler({} as H3Event)).resolves.toBe('/')
    expect(ouvrirSession).toHaveBeenCalledOnce()
  })

  it.each([true, 'true'])('rattache par une adresse vérifiée (%s)', async (email_verified) => {
    comptesEnBase({ parAdresse: compte })
    reponseGoogle({ email_verified })

    await expect(googleHandler({} as H3Event)).resolves.toBe('/')
    expect(ouvrirSession).toHaveBeenCalledOnce()
    expect(prismaMock.user.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ googleId: 'google-1' }) })
    )
  })

  it('crée un compte sur une adresse vérifiée', async () => {
    comptesEnBase({})
    reponseGoogle({ email_verified: true })

    await expect(googleHandler({} as H3Event)).resolves.toBe('/auth/complete-profile')
    expect(prismaMock.user.create).toHaveBeenCalledOnce()
  })
})
