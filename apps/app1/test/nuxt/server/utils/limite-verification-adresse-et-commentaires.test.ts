import { beforeEach, describe, expect, it, vi } from 'vitest'

// La vraie fabrique : `test/setup.ts` la remplace par une fonction vide.
vi.mock('../../../../server/utils/rate-limiter', async (importOriginal) => importOriginal())

vi.useFakeTimers()

/** Une requête venant de cette adresse, avec ou sans compte connecté. */
const requete = (ip: string, compte?: number) =>
  ({
    path: '/api/essai',
    context: { user: compte ? { id: compte } : null },
    node: { req: { headers: { 'x-forwarded-for': ip }, socket: { remoteAddress: ip } } },
  }) as any

/** Combien d'appels passent sur `total`, en laissant `ecartMs` entre deux. */
async function passages(
  limiteur: (event: any) => Promise<void>,
  event: () => any,
  total: number,
  ecartMs: number
) {
  let passes = 0
  for (let i = 0; i < total; i++) {
    try {
      await limiteur(event())
      passes++
    } catch (erreur) {
      expect(erreur).toMatchObject({ statusCode: 429 })
    }
    vi.advanceTimersByTime(ecartMs)
  }
  return passes
}

let checkEmail: (event: any) => Promise<void>
let feedback: (event: any) => Promise<void>

beforeEach(async () => {
  // Compteurs neufs à chaque cas : ils vivent dans le module.
  vi.resetModules()
  checkEmail = (await import('../../../../server/utils/rate-limiter')).checkEmailRateLimiter
  feedback = (await import('../../../../server/utils/api-rate-limiter')).feedbackRateLimiter
})

describe('la vérification d’adresse', () => {
  it('laisse passer dix essais par minute et par adresse', async () => {
    expect(await passages(checkEmail, () => requete('203.0.113.1'), 15, 0)).toBe(10)
    expect(await passages(checkEmail, () => requete('203.0.113.2'), 5, 0)).toBe(5)
  })

  it('s’arrête à cent vingt par heure pour qui respecte la limite par minute', async () => {
    expect(await passages(checkEmail, () => requete('203.0.113.3'), 200, 10_000)).toBe(120)
  })

  it('compte par compte derrière une connexion partagée', async () => {
    expect(await passages(checkEmail, () => requete('203.0.113.4', 1), 200, 10_000)).toBe(120)
    // Une collègue du même guichet garde son propre compteur.
    expect(await passages(checkEmail, () => requete('203.0.113.4', 2), 5, 10_000)).toBe(5)
  })
})

describe('les commentaires', () => {
  it('s’arrêtent à dix par heure et par adresse, puis reprennent', async () => {
    expect(await passages(feedback, () => requete('203.0.113.5'), 14, 1000)).toBe(10)
    vi.advanceTimersByTime(60 * 60 * 1000)
    expect(await passages(feedback, () => requete('203.0.113.5'), 1, 0)).toBe(1)
  })

  it('un compte ne consomme pas la limite des visiteurs de la même connexion', async () => {
    expect(await passages(feedback, () => requete('203.0.113.6', 1), 14, 0)).toBe(10)
    expect(await passages(feedback, () => requete('203.0.113.6'), 1, 0)).toBe(1)
  })
})
