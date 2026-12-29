import { beforeEach, describe, expect, it, vi } from 'vitest'

import {
  ecritureUtile,
  enregistrerCommandesHelloAsso,
} from '../../../../../layers/ticketing/server/utils/import-helloasso'

/**
 * L'enregistrement par lots des commandes HelloAsso.
 *
 * Une base en mémoire remplace Prisma : on regarde ce qu'elle CONTIENT après l'import, et ce qui a
 * été écrit, plutôt que la forme des appels.
 */
type Ligne = Record<string, any>

function baseEnMemoire() {
  const ecritures: string[] = []
  const table = (nom: string) => {
    const lignes: Ligne[] = []
    return {
      lignes,
      findMany: vi.fn(async () => lignes.map((l) => ({ ...l }))),
      createMany: vi.fn(async ({ data }: { data: Ligne[] }) => {
        ecritures.push(`${nom}+${data.length}`)
        for (const l of data) lignes.push({ id: lignes.length + 1, ...l })
      }),
      update: vi.fn(async ({ where, data }: { where: { id: number }; data: Ligne }) => {
        ecritures.push(`${nom}~${where.id}`)
        const definies = Object.entries(data).filter(([, v]) => v !== undefined)
        Object.assign(lignes.find((l) => l.id === where.id)!, Object.fromEntries(definies))
      }),
    }
  }
  const tx = {
    ticketingTier: table('tarif'),
    ticketingOption: table('option'),
    ticketingOrder: table('commande'),
    ticketingOrderItem: table('billet'),
    ticketingOrderItemOption: table('choix'),
    ticketingOrderItemMeal: table('repas'),
  }
  // Les relations que l'import demande avec chaque billet.
  tx.ticketingOrderItem.findMany.mockImplementation(async () =>
    tx.ticketingOrderItem.lignes.map((l) => ({
      canceledAt: null,
      sourceCanceledAt: null,
      refunded: false,
      ...l,
      selectedOptions: tx.ticketingOrderItemOption.lignes.filter((o) => o.orderItemId === l.id),
      mealAccess: tx.ticketingOrderItemMeal.lignes.filter((m) => m.orderItemId === l.id),
    }))
  )
  return { tx, ecritures }
}

const commande = (id: number, surcharge: Ligne = {}) => ({
  id,
  date: '2026-06-01T10:00:00Z',
  payer: { firstName: 'Léa', lastName: 'Martin', email: 'lea@exemple.fr' },
  items: [
    {
      id: id * 10,
      name: 'Pass',
      priceCategory: 'Pass',
      type: 'Registration',
      amount: 4500,
      state: 'Processed',
      qrCode: `QR${id}`,
      customFields: [{ name: 'Allergie', answer: 'noix' }],
      options: [{ optionId: 77, name: 'Repas', amount: 900 }],
    },
  ],
  ...surcharge,
})

describe('enregistrerCommandesHelloAsso', () => {
  let base: ReturnType<typeof baseEnMemoire>
  const journal = { debug: vi.fn(), warn: vi.fn() }
  const importer = (...commandes: Ligne[]) => {
    base.ecritures.length = 0
    return enregistrerCommandesHelloAsso(base.tx as never, {
      billetterieId: 'ext-1',
      editionId: 22,
      commandes: commandes as never,
      journal,
    })
  }

  beforeEach(() => {
    base = baseEnMemoire()
    journal.warn.mockClear()
    base.tx.ticketingTier.lignes.push({ id: 1, name: 'Pass', helloAssoTierId: 5 })
    base.tx.ticketingOption.lignes.push({
      id: 3,
      helloAssoOptionId: '77',
      name: 'Repas',
      meals: [{ mealId: 8 }, { mealId: 9 }],
    })
  })

  it('crée commande, billet, option et repas', async () => {
    await importer(commande(1), commande(2))

    expect(base.tx.ticketingOrder.lignes).toHaveLength(2)
    expect(base.tx.ticketingOrder.lignes[0]).toMatchObject({ amount: 5400, status: 'Processed' })
    expect(base.tx.ticketingOrderItem.lignes[1]).toMatchObject({ orderId: 2, tierId: 1 })
    expect(base.tx.ticketingOrderItemOption.lignes).toHaveLength(2)
    expect(base.tx.ticketingOrderItemMeal.lignes).toHaveLength(4)
  })

  it('relancé à l’identique, n’écrit rien', async () => {
    await importer(commande(1), commande(2))
    await importer(commande(1), commande(2))

    expect(base.ecritures).toEqual([])
  })

  it('n’écrit que la ligne qui a changé', async () => {
    await importer(commande(1), commande(2))
    const modifiee = commande(2)
    modifiee.items[0]!.name = 'Pass renommé'
    await importer(commande(1), modifiee)

    expect(base.ecritures).toEqual(['billet~2'])
  })

  it('une commande reçue deux fois n’est enregistrée qu’une fois', async () => {
    // Une vente pendant la lecture des pages décale les suivantes : la même commande revient.
    await importer(commande(1), commande(2), commande(1))

    expect(base.tx.ticketingOrder.lignes).toHaveLength(2)
    expect(base.tx.ticketingOrderItem.lignes).toHaveLength(2)
    expect(base.tx.ticketingOrderItemOption.lignes).toHaveLength(2)
    expect(base.tx.ticketingOrderItemMeal.lignes).toHaveLength(4)
  })

  it('garde l’annulation faite ici, et le repas déjà servi', async () => {
    await importer(commande(1))
    Object.assign(base.tx.ticketingOrderItem.lignes[0]!, {
      state: 'Canceled',
      canceledAt: new Date(),
    })
    base.tx.ticketingOrderItemMeal.lignes[0]!.consumedAt = new Date()
    await importer(commande(1))

    expect(base.tx.ticketingOrderItem.lignes[0]!.state).toBe('Canceled')
    expect(base.tx.ticketingOrderItemMeal.lignes[0]!.consumedAt).toBeInstanceOf(Date)
    expect(base.ecritures).toEqual([])
  })

  it('ajoute à un billet connu l’option et le repas qui lui manquent', async () => {
    const nue = commande(1)
    nue.items[0]!.options = []
    await importer(nue)
    await importer(commande(1))

    expect(base.ecritures).toEqual(['commande~1', 'choix+1', 'repas+2'])
  })

  it('n’alerte pas pour un don, mais pour un billet sans tarif', async () => {
    const orpheline = commande(1)
    orpheline.items[0]!.name = 'Inconnu'
    orpheline.items[0]!.priceCategory = 'Inconnu'
    const don = commande(2)
    don.items[0] = { id: 20, type: 'Donation', amount: 500, state: 'Processed' } as never
    await importer(orpheline, don)

    expect(journal.warn).toHaveBeenCalledTimes(1)
    expect(journal.warn.mock.calls[0]![1]).toMatchObject({ commande: 1 })
  })
})

describe('ecritureUtile', () => {
  it('ignore ce qu’on demande de ne pas toucher', () => {
    expect(ecritureUtile({ qrCode: 'A' }, { qrCode: undefined })).toBe(false)
  })

  it('compare les dates par leur valeur et les JSON sans l’ordre des clés', () => {
    const enBase = { le: new Date('2026-06-01'), champs: [{ a: 1, b: 2 }] }
    expect(ecritureUtile(enBase, { le: new Date('2026-06-01'), champs: [{ b: 2, a: 1 }] })).toBe(
      false
    )
    expect(ecritureUtile(enBase, { champs: [{ b: 2, a: 3 }] })).toBe(true)
  })

  it('distingue vide, zéro et absent', () => {
    expect(ecritureUtile({ nom: null }, { nom: '' })).toBe(true)
    expect(ecritureUtile({ montant: null }, { montant: 0 })).toBe(true)
  })
})
