import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  tableauDesCommandes,
  tableauDesParticipants,
  toutesLesCommandes,
} from '../../../../../layers/ticketing/app/utils/ticketing/export-commandes'

/** Des formateurs reconnaissables : on vérifie ce que l'export compose, pas les libellés. */
const F = {
  date: (d: string | Date) => String(d).slice(0, 10),
  t: (cle: string) => cle.replace('ticketing.orders.', ''),
}

const billet = (p: Record<string, unknown> = {}): any => ({
  id: 10,
  name: 'Pass',
  type: 'Registration',
  amount: 2500,
  firstName: 'Ada',
  lastName: 'Lovelace',
  email: 'ada@example.com',
  selectedOptions: [],
  entryValidated: false,
  annule: false,
  donneAcces: true,
  retenuParLesFiltres: true,
  ...p,
})
const commande = (p: Record<string, unknown> = {}): any => ({
  id: 1,
  payerFirstName: 'Grace',
  payerLastName: 'Hopper',
  payerEmail: 'grace@example.com',
  amount: 2500,
  status: 'Processed',
  paymentMethod: 'card',
  orderDate: '2027-06-05T10:00:00Z',
  items: [billet()],
  ...p,
})

/** Les lignes en objets, pour lire une colonne par son nom et non par son rang. */
const enObjets = ({ entetes, lignes }: { entetes: string[]; lignes: string[][] }) =>
  lignes.map((l) =>
    Object.fromEntries(entetes.map((e, i) => [e.replace('export.column.', ''), l[i]]))
  )

describe('toutesLesCommandes', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('lit toutes les pages avec les mêmes filtres, sans doubler une commande décalée', async () => {
    const pages: Record<string, number[]> = { '1': [1, 2], '2': [2, 3], '3': [4] }
    const appels: URLSearchParams[] = []
    vi.stubGlobal(
      '$fetch',
      vi.fn(async (url: string) => {
        const p = new URL(url, 'http://x').searchParams
        appels.push(p)
        return {
          data: pages[p.get('page')!]!.map((id) => ({ id })),
          pagination: { totalPages: 3 },
        }
      })
    )

    const commandes = await toutesLesCommandes(42, { search: 'ada', tierIds: [5] })

    expect(commandes.map((c) => c.id)).toEqual([1, 2, 3, 4])
    expect(appels).toHaveLength(3)
    for (const p of appels) {
      expect([p.get('search'), p.get('tierIds'), p.get('limit')]).toEqual(['ada', '5', '100'])
    }
  })

  it('s’arrête à la première page quand il n’y a rien', async () => {
    const appel = vi.fn().mockResolvedValue({ data: [], pagination: { totalPages: 0 } })
    vi.stubGlobal('$fetch', appel)
    expect(await toutesLesCommandes(42, {})).toEqual([])
    expect(appel).toHaveBeenCalledTimes(1)
  })
})

describe('tableauDesCommandes', () => {
  it('retire du net ce qui est annulé et ce qui est rendu', () => {
    const [ligne] = enObjets(
      tableauDesCommandes(
        [commande({ amount: 7500, canceledAmount: 2500, discountAmount: 550 })],
        F
      )
    )
    expect(ligne).toMatchObject({
      amount: '75.00',
      canceled_amount: '25.00',
      discount: '5.50',
      net: '44.50',
      origin: 'export.on_site',
      status: 'status_processed',
      payment_method: 'pay_card',
    })
  })

  it('ne montre que les billets retenus par les filtres', () => {
    const items = [billet(), billet({ name: 'Repas', retenuParLesFiltres: false })]
    const [ligne] = enObjets(tableauDesCommandes([commande({ items })], F))
    expect(ligne!.tickets).toBe('Pass')
  })

  it('dit « annulée » une commande que le prestataire nomme « Refunded »', () => {
    const [ligne] = enObjets(tableauDesCommandes([commande({ status: 'Refunded' })], F))
    expect(ligne!.status).toBe('canceled_badge')
  })
})

describe('tableauDesParticipants', () => {
  it('rend une ligne par billet, sans les dons ni les billets écartés par les filtres', () => {
    const items = [
      billet({ id: 10 }),
      billet({ id: 11, donneAcces: false, type: 'Donation' }),
      billet({ id: 12, retenuParLesFiltres: false }),
      billet({ id: 13 }),
    ]
    const lignes = enObjets(tableauDesParticipants([commande({ items })], F))
    expect(lignes.map((l) => l.ticket_number)).toEqual(['10', '13'])
    expect(lignes[0]).toMatchObject({ first_name: 'Ada', payer: 'Grace Hopper', net: '25.00' })
  })

  it('garde un billet annulé, marqué comme tel et sans recette', () => {
    const [ligne] = enObjets(
      tableauDesParticipants([commande({ items: [billet({ annule: true })] })], F)
    )
    expect(ligne).toMatchObject({ ticket_status: 'export.ticket_canceled', net: '0.00' })
  })

  it('ajoute une colonne par question, vide pour qui n’a pas répondu', () => {
    const items = [
      billet({ customFields: [{ name: 'Régime', answer: 'Végétarien' }] }),
      billet({ customFields: [{ name: 'Âge', answer: 12 }] }),
      billet({ customFields: null }),
    ]
    const { entetes, lignes } = tableauDesParticipants([commande({ items })], F)
    expect(entetes.slice(-2)).toEqual(['Régime', 'Âge'])
    expect(lignes.map((l) => l.slice(-2))).toEqual([
      ['Végétarien', ''],
      ['', '12'],
      ['', ''],
    ])
  })

  it('n’imprime ni adresse, ni réponses : la feuille n’a pas la place', () => {
    const items = [billet({ customFields: [{ name: 'Régime', answer: 'Végétarien' }] })]
    const { entetes } = tableauDesParticipants([commande({ items })], F, true)
    expect(entetes).not.toContain('export.column.email')
    expect(entetes).not.toContain('Régime')
  })
})
