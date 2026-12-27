import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.hoisted(() => {
  if (!(globalThis as any).wrapApiHandler) {
    ;(globalThis as any).wrapApiHandler = (handler: any) => handler
  }
})
const annoncer = vi.hoisted(() => vi.fn())
const paiement = vi.hoisted(() => ({ balance: null as null | { fee: number; net: number } }))

vi.mock('#server/utils/notification-service', () => ({
  NotificationHelpers: { coffeeDonationReceived: annoncer },
  safeNotify: (f: () => Promise<unknown>) => f(),
}))
vi.mock('#server/utils/stripe', () => ({
  getStripeClientWithWebhookSecret: async () => ({
    webhookSecret: 'secret',
    stripe: {
      webhooks: {
        constructEvent: () => ({
          type: 'checkout.session.completed',
          data: {
            object: {
              id: 'cs_1',
              amount_total: 300,
              metadata: { quantity: '3' },
              payment_intent: 'pi_1',
              customer_details: { name: 'Camille' },
            },
          },
        }),
      },
      paymentIntents: {
        retrieve: async () => ({ latest_charge: { balance_transaction: paiement.balance } }),
      },
    },
  }),
}))

import handler from '../../../../../server/api/project-costs/webhook.post'
import { global } from '../../../globales-nitro'

const dons = (globalThis as any).prisma.coffeeDonation

/** Stripe relivre un événement dont l'accusé s'est perdu : le don ne s'annonce qu'une fois. */
describe('POST /api/project-costs/webhook', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    paiement.balance = null
    ;(global as any).readRawBody = vi.fn().mockResolvedValue('{}')
    global.getHeader = vi.fn().mockReturnValue('signature')
  })
  const livrer = () => handler({ context: {} } as any)

  it('annonce un nouveau don', async () => {
    dons.createMany.mockResolvedValue({ count: 1 })
    expect(await livrer()).toEqual({ received: true })
    expect(annoncer).toHaveBeenCalledExactlyOnceWith(3, 300, 'Camille')
    expect(dons.createMany.mock.calls[0][0].skipDuplicates).toBe(true)
  })

  it('n’annonce pas une relivraison, mais l’accepte et complète les frais', async () => {
    dons.createMany.mockResolvedValue({ count: 0 })
    paiement.balance = { fee: 30, net: 270 }
    expect(await livrer()).toEqual({ received: true })
    expect(annoncer).not.toHaveBeenCalled()
    expect(dons.update).toHaveBeenCalledWith({
      where: { stripeSessionId: 'cs_1' },
      data: { feeCents: 30, netCents: 270 },
    })
  })

  it('une relivraison sans frais connus n’efface pas ceux déjà enregistrés', async () => {
    dons.createMany.mockResolvedValue({ count: 0 })
    await livrer()
    expect(dons.update).not.toHaveBeenCalled()
  })
})
