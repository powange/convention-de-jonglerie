import { describe, it, expect, vi, beforeEach } from 'vitest'

// `wrapApiHandler` arrive par l'auto-import de Nitro : sans ce relais, le fichier n'est pas
// montable et l'échec arrive AU CHARGEMENT, avant qu'aucun cas ne s'exécute.
vi.hoisted(() => {
  if (!(globalThis as any).wrapApiHandler) {
    ;(globalThis as any).wrapApiHandler = (handler: any) => handler
  }
})

const creerSession = vi.hoisted(() =>
  vi.fn(async () => ({ id: 'cs_test', url: 'https://checkout.stripe.test/cs_test' }))
)

vi.mock('../../../../../server/utils/stripe', () => ({
  getStripeClient: vi.fn(async () => ({ checkout: { sessions: { create: creerSession } } })),
}))

vi.mock('../../../../../server/utils/api-rate-limiter', () => ({
  checkoutRateLimiter: vi.fn(async () => undefined),
}))

import handler from '../../../../../server/api/project-costs/checkout.post'
import { MAX_CAFES_PAR_DON } from '../../../../../shared/utils/cafes-du-projet'
import { global } from '../../../globales-nitro'

/**
 * Le nombre de cafés qu'un don peut offrir en une fois.
 *
 * Le plafond était de 50, posé DEUX fois sans lien — dans le champ de la page et dans le schéma de
 * ce point d'API —, si bien qu'un don plus généreux était impossible. Il vient maintenant d'une
 * seule constante partagée ; il reste fini, pour qu'un zéro de trop ne parte pas chez Stripe.
 */
describe('POST /api/project-costs/checkout', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  const payer = (quantity: unknown) => {
    global.readBody = vi.fn().mockResolvedValue({ quantity })
    return handler({ context: {} } as any)
  }

  it('accepte plus de 50 cafés, l’ancien plafond', async () => {
    await payer(51)

    expect(creerSession).toHaveBeenCalledTimes(1)
    expect((creerSession.mock.calls[0] as any)[0].line_items[0].quantity).toBe(51)
  })

  it('accepte le plafond lui-même, 1000 cafés', async () => {
    expect(MAX_CAFES_PAR_DON).toBe(1000)

    await payer(MAX_CAFES_PAR_DON)

    expect((creerSession.mock.calls[0] as any)[0].line_items[0].quantity).toBe(1000)
  })

  it('refuse au-delà du plafond, sans ouvrir de paiement', async () => {
    await expect(payer(MAX_CAFES_PAR_DON + 1)).rejects.toBeTruthy()
    expect(creerSession).not.toHaveBeenCalled()
  })

  it('refuse zéro café et une quantité fractionnaire', async () => {
    await expect(payer(0)).rejects.toBeTruthy()
    await expect(payer(2.5)).rejects.toBeTruthy()
    expect(creerSession).not.toHaveBeenCalled()
  })
})
