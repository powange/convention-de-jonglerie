import { beforeEach, describe, expect, it, vi } from 'vitest'

import { chargerFlowvent } from './charger'

/**
 * L'utilisation d'un code promo est comptée puis enregistrée sous verrou : deux paiements
 * simultanés passent l'un après l'autre.
 *
 * La base est simulée avec ce qui compte ici : `FOR UPDATE` fait attendre la fin de la transaction
 * qui tient le verrou.
 */
const CODE = {
  id: 4,
  code: 'JONGLE',
  advantage: 'percent',
  percentOff: 20,
  maxRedemptions: 1 as number | null,
}
const utilisations: { promoCodeId: number; userId: number }[] = []
const abonnements: number[] = []
let verrou: Promise<void> = Promise.resolve()
const unTour = () => new Promise((fini) => setTimeout(fini, 2))

const prisma = {
  subscription: { findUnique: async () => null },
  user: { findUnique: async () => ({ email: 'camille@exemple.fr' }) },
  $transaction: async (travail: (tx: unknown) => Promise<unknown>) => {
    let liberer = () => {}
    const ecrites: typeof utilisations = []
    const tx = {
      $queryRaw: async (sql: TemplateStringsArray) => {
        if (!sql.join('?').includes('FROM PromoCode WHERE id = ? FOR UPDATE')) return []
        const precedent = verrou
        verrou = new Promise((fini) => (liberer = fini))
        await precedent
        return [{ id: CODE.id }]
      },
      promoCodeRedemption: {
        findUnique: async ({ where }: any) => {
          await unTour()
          const { userId } = where.promoCodeId_userId
          return utilisations.find((u) => u.userId === userId) ?? null
        },
        count: async () => {
          await unTour()
          return utilisations.length
        },
        create: async ({ data }: any) => {
          await unTour()
          ecrites.push(data)
        },
      },
      subscription: {
        upsert: async ({ create }: any) => {
          abonnements.push(create.userId)
          return create
        },
      },
    }
    try {
      const resultat = await travail(tx)
      utilisations.push(...ecrites)
      return resultat
    } finally {
      liberer()
    }
  },
}

const payer = chargerFlowvent('server/api/subscription/checkout.post.ts', {
  globales: { readBody: async () => ({ plan: 'monthly', formule: 'association', code: 'JONGLE' }) },
  modules: {
    '#imports': { requireUserSession: async (e: { id: number }) => ({ user: { id: e.id } }) },
    'utils/prisma': { __esModule: true, default: prisma },
    'utils/quotas': { verifierFormuleChoisie: vi.fn() },
    'utils/codes-promo': {
      chargerCode: async () => CODE,
      codeRepris: async () => null,
      refusPourLeCompte: async () => null,
    },
    'utils/subscription': {
      SUBSCRIPTION_PLANS: ['monthly', 'yearly'],
      SUBSCRIPTION_FORMULES: ['association', 'festival', 'grand'],
      isSubscriptionActive: () => false,
    },
    'shared/codes-promo': {
      finAvantage: () => null,
      finPeriodeAvecCode: (_c: unknown, _d: Date, fin: Date) => fin,
      normaliserCode: (c: string) => c,
      prixRemise: (prix: number) => prix,
      resumeAvantage: () => '20 %',
    },
  },
}).default as (e: { id: number }) => Promise<{ success: boolean }>

const messages = (resultats: PromiseSettledResult<unknown>[]) =>
  resultats.map((r) => (r.status === 'rejected' ? `${r.reason.status} ${r.reason.message}` : 'ok'))

describe('Flowvent — payer avec un code promo', () => {
  beforeEach(() => {
    utilisations.length = 0
    abonnements.length = 0
    verrou = Promise.resolve()
    CODE.maxRedemptions = 1
  })

  it('la dernière utilisation ne va qu’à un seul des deux comptes', async () => {
    const resultats = await Promise.allSettled([payer({ id: 1 }), payer({ id: 2 })])
    expect(messages(resultats)).toEqual([
      'ok',
      "400 Ce code a atteint son nombre maximal d'utilisations",
    ])
    expect(utilisations.map((u) => u.userId)).toEqual([1])
    expect(abonnements).toEqual([1])
  })

  it('un double clic du même compte donne un refus lisible', async () => {
    CODE.maxRedemptions = null
    const resultats = await Promise.allSettled([payer({ id: 1 }), payer({ id: 1 })])
    expect(messages(resultats)).toEqual(['ok', '400 Vous avez déjà utilisé ce code'])
    expect(utilisations).toHaveLength(1)
  })

  it('un code encore disponible sert aux deux', async () => {
    CODE.maxRedemptions = 2
    const resultats = await Promise.allSettled([payer({ id: 1 }), payer({ id: 2 })])
    expect(messages(resultats)).toEqual(['ok', 'ok'])
    expect(utilisations).toHaveLength(2)
  })
})
