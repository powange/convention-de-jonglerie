import { articlesMarquesRetenus } from '../../../shared/utils/articles-de-commande-retenus'
import { commandeEstAnnulee } from '../commande-annulee'

import { nomDuFournisseur } from './fournisseur'
import { fetchOrders, type Order, type OrderItem } from './orders'

import { fromCents } from '#core/shared/utils/money'
import { montantNetDeLaLigne, remiseDeLaLigne } from '#core/shared/utils/remise-de-ligne'

/** Le plus que le serveur rende en une page. */
const TAILLE_DE_PAGE = 100

type Criteres = Omit<NonNullable<Parameters<typeof fetchOrders>[1]>, 'page' | 'limit'>

/** Toutes les commandes de la sélection, et pas seulement la page affichée. */
export async function toutesLesCommandes(editionId: number, criteres: Criteres): Promise<Order[]> {
  // Une commande importée pendant la lecture décale les pages : la clé évite de compter deux fois
  // celle qui reparaît sur la suivante.
  const commandes = new Map<number, Order>()
  let page = 1
  let derniere = 1
  do {
    const reponse = await fetchOrders(editionId, { ...criteres, page, limit: TAILLE_DE_PAGE })
    for (const commande of reponse.data) commandes.set(commande.id, commande)
    derniere = reponse.pagination.totalPages
  } while (page++ < derniere)
  return [...commandes.values()]
}

interface Colonne<T> {
  /** La clé du libellé, sous `ticketing.orders.export.column`. */
  id: string
  valeur: (ligne: T) => string
  /** Absente de la feuille imprimée, où la place manque. */
  tableurSeulement?: boolean
}

export interface FormateursDExport {
  date: (valeur: string | Date) => string
  /** Traduit une clé. */
  t: (cle: string) => string
}

export interface TableauDExport {
  entetes: string[]
  lignes: string[][]
}

/** Un nombre que le tableur sait additionner, et non « 12,00 € ». */
const montant = (centimes: number) => (fromCents(centimes) ?? 0).toFixed(2)

const statutDeLaCommande = (commande: Order, t: FormateursDExport['t']) => {
  if (commandeEstAnnulee(commande)) return t('ticketing.orders.canceled_badge')
  if (commande.status === 'Pending') return t('ticketing.orders.status_pending')
  if (commande.status === 'Onsite') return t('ticketing.orders.status_onsite')
  return commande.status === 'Processed' ? t('ticketing.orders.status_processed') : commande.status
}

const moyenDePaiement = (commande: Order, t: FormateursDExport['t']) => {
  if (commande.paymentMethod === 'cash') return t('ticketing.orders.pay_cash')
  if (commande.paymentMethod === 'card') return t('ticketing.orders.pay_card')
  if (commande.paymentMethod === 'check') return t('ticketing.orders.pay_check')
  return ''
}

const nomDuPayeur = (commande: Order) =>
  [commande.payerFirstName, commande.payerLastName].filter(Boolean).join(' ')

/** Les lignes de cette commande que les filtres retiennent, comme à l'écran. */
const lignesRetenues = (commande: Order): OrderItem[] => articlesMarquesRetenus(commande.items)

function composer<T>(
  colonnes: Colonne<T>[],
  donnees: T[],
  impression: boolean,
  t: FormateursDExport['t']
): TableauDExport {
  const retenues = colonnes.filter((colonne) => !impression || !colonne.tableurSeulement)
  return {
    entetes: retenues.map((colonne) => t(`ticketing.orders.export.column.${colonne.id}`)),
    lignes: donnees.map((ligne) => retenues.map((colonne) => colonne.valeur(ligne))),
  }
}

/** Une ligne par commande. `impression` : seulement ce qui tient sur une feuille. */
export function tableauDesCommandes(
  commandes: Order[],
  { date, t }: FormateursDExport,
  impression = false
): TableauDExport {
  const annule = (c: Order) => c.canceledAmount ?? 0
  const remise = (c: Order) => c.discountAmount ?? 0
  const colonnes: Colonne<Order>[] = [
    { id: 'order_number', valeur: (c) => String(c.id) },
    { id: 'order_date', valeur: (c) => date(c.orderDate) },
    { id: 'first_name', valeur: (c) => c.payerFirstName ?? '' },
    { id: 'last_name', valeur: (c) => c.payerLastName ?? '' },
    { id: 'email', valeur: (c) => c.payerEmail ?? '', tableurSeulement: true },
    { id: 'status', valeur: (c) => statutDeLaCommande(c, t) },
    { id: 'payment_method', valeur: (c) => moyenDePaiement(c, t) },
    { id: 'check_number', valeur: (c) => c.checkNumber ?? '', tableurSeulement: true },
    {
      id: 'origin',
      valeur: (c) =>
        nomDuFournisseur(c.externalTicketing?.provider) ?? t('ticketing.orders.export.on_site'),
      tableurSeulement: true,
    },
    {
      id: 'tickets',
      valeur: (c) =>
        lignesRetenues(c)
          .map((ligne) => ligne.name || ligne.type || '')
          .filter(Boolean)
          .join(', '),
    },
    { id: 'amount', valeur: (c) => montant(c.amount) },
    { id: 'canceled_amount', valeur: (c) => montant(annule(c)), tableurSeulement: true },
    { id: 'discount', valeur: (c) => montant(remise(c)), tableurSeulement: true },
    { id: 'net', valeur: (c) => montant(c.amount - annule(c) - remise(c)) },
  ]
  return composer(colonnes, commandes, impression, t)
}

/** Les réponses d'un billet aux questions de la billetterie, par intitulé. */
function reponses(ligne: OrderItem): Map<string, string> {
  const champs: { name?: string; answer?: unknown }[] = Array.isArray(ligne.customFields)
    ? ligne.customFields
    : []
  return new Map(champs.filter((c) => c?.name).map((c) => [c.name!, String(c.answer ?? '')]))
}

/**
 * Une ligne par billet donnant accès ; dons, adhésions et paiements n'en sont pas.
 *
 * Les billets annulés restent dans la liste, avec leur état : les retirer en silence ferait
 * chercher pourquoi une personne qui a payé n'y figure pas.
 */
export function tableauDesParticipants(
  commandes: Order[],
  { date, t }: FormateursDExport,
  impression = false
): TableauDExport {
  type Billet = { commande: Order; ligne: OrderItem }
  const billets: Billet[] = commandes.flatMap((commande) =>
    lignesRetenues(commande)
      .filter((ligne) => ligne.donneAcces !== false)
      .map((ligne) => ({ commande, ligne }))
  )
  const colonnes: Colonne<Billet>[] = [
    { id: 'ticket_number', valeur: ({ ligne }) => String(ligne.id), tableurSeulement: true },
    { id: 'last_name', valeur: ({ ligne }) => ligne.lastName ?? '' },
    { id: 'first_name', valeur: ({ ligne }) => ligne.firstName ?? '' },
    { id: 'email', valeur: ({ ligne }) => ligne.email ?? '', tableurSeulement: true },
    { id: 'ticket', valeur: ({ ligne }) => ligne.name || ligne.type || '' },
    {
      id: 'options',
      valeur: ({ ligne }) =>
        (ligne.selectedOptions ?? []).map((choix) => choix.option.name).join(', '),
    },
    {
      id: 'ticket_status',
      valeur: ({ ligne }) =>
        t(
          ligne.annule
            ? 'ticketing.orders.export.ticket_canceled'
            : 'ticketing.orders.export.ticket_valid'
        ),
    },
    {
      id: 'entered_at',
      valeur: ({ ligne }) =>
        ligne.entryValidated && ligne.entryValidatedAt ? date(ligne.entryValidatedAt) : '',
    },
    {
      id: 'discount',
      valeur: ({ ligne }) => montant(remiseDeLaLigne(ligne)),
      tableurSeulement: true,
    },
    {
      id: 'net',
      valeur: ({ ligne }) => montant(ligne.annule ? 0 : montantNetDeLaLigne(ligne)),
      tableurSeulement: true,
    },
    {
      id: 'order_number',
      valeur: ({ commande }) => String(commande.id),
    },
    { id: 'payer', valeur: ({ commande }) => nomDuPayeur(commande), tableurSeulement: true },
    {
      id: 'status',
      valeur: ({ commande }) => statutDeLaCommande(commande, t),
    },
  ]
  const tableau = composer(colonnes, billets, impression, t)
  if (impression) return tableau

  // Une colonne par question posée à l'achat, dans l'ordre où on les rencontre.
  const parBillet = billets.map(({ ligne }) => reponses(ligne))
  const questions = [...new Set(parBillet.flatMap((r) => [...r.keys()]))]
  return {
    entetes: [...tableau.entetes, ...questions],
    lignes: tableau.lignes.map((ligne, i) => [
      ...ligne,
      ...questions.map((question) => parBillet[i]!.get(question) ?? ''),
    ]),
  }
}
