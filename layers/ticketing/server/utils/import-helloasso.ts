import { statutDeCommandeHelloAsso, suitesDeLAnnulationSource } from './synchronisation-helloasso'
import { ETATS_DE_BILLET_ANNULE } from './ticketing/billets-qui-comptent'

import type { Prisma } from '#server/types/prisma'
import type { fetchOrdersFromHelloAsso } from './editions/ticketing/helloasso'

/**
 * L'enregistrement des commandes HelloAsso, par lots.
 *
 * L'import écrivait billet par billet : une commande de deux billets à option coûtait une dizaine
 * de requêtes, même quand rien n'avait changé. Mesuré : 9 à 10 s pour 1 000 commandes, et à 2 000
 * le plafond de 15 s était dépassé — l'import échouait alors en entier, à chaque essai.
 *
 * Ici, l'existant est lu une fois, puis on n'écrit que ce qui diffère : les créations par lots, les
 * mises à jour une à une. La règle « tout ou rien » ne change pas, l'appelant garde sa transaction.
 */

type CommandeHelloAsso = Awaited<ReturnType<typeof fetchOrdersFromHelloAsso>>['data'][number]
type LigneHelloAsso = CommandeHelloAsso['items'][number]
type OptionChoisie = NonNullable<LigneHelloAsso['options']>[number]

interface JournalImport {
  debug: (message: string, donnees?: unknown) => void
  warn: (message: string, donnees?: unknown) => void
}

/** Assez grand pour que le nombre de requêtes reste faible, assez petit pour une requête SQL. */
const TAILLE_DE_LOT = 500

/** La charge HelloAsso donne-t-elle cette ligne pour annulée ? */
const annuleeALaSource = (etat: string) =>
  (ETATS_DE_BILLET_ANNULE as readonly string[]).includes(etat)

/**
 * Total d'une commande : ses lignes, **options comprises**.
 *
 * Le prix d'une option est enregistré dans sa propre table et n'entrait dans aucun total. Sur
 * une édition, deux cent quatre-vingt-onze euros de bouteilles étaient ainsi encaissés sans
 * apparaître : ni dans le montant affiché de la commande, ni dans la trésorerie.
 */
function totalDeLaCommande(commande: CommandeHelloAsso) {
  return commande.items.reduce(
    (somme, ligne) =>
      somme + ligne.amount + (ligne.options ?? []).reduce((s, o) => s + (o.amount || 0), 0),
    0
  )
}

/** Forme comparable d'une valeur : MySQL ne conserve pas l'ordre des clés d'un JSON. */
function comparable(valeur: unknown): unknown {
  if (valeur instanceof Date) return valeur.getTime()
  if (valeur === null || typeof valeur !== 'object') return valeur
  return JSON.stringify(valeur, (_cle, v) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1)))
      : v
  )
}

/**
 * Écrire ces données changerait-il la ligne ?
 *
 * `undefined` veut dire « ne pas toucher », comme pour Prisma : la clé est ignorée.
 */
export function ecritureUtile(enBase: object, voulu: object): boolean {
  const actuel = enBase as Record<string, unknown>
  return Object.entries(voulu).some(
    ([cle, valeur]) => valeur !== undefined && comparable(actuel[cle]) !== comparable(valeur)
  )
}

async function parLots<T>(lignes: readonly T[], ecrire: (lot: T[]) => Promise<unknown>) {
  for (let i = 0; i < lignes.length; i += TAILLE_DE_LOT) {
    await ecrire(lignes.slice(i, i + TAILLE_DE_LOT))
  }
}

/**
 * Regroupe ce que HelloAsso a rendu, une entrée par commande et par ligne.
 *
 * ⚠️ Une même commande peut arriver DEUX FOIS : les pages sont lues l'une après l'autre, et une
 * vente entre deux pages décale les suivantes. Écrire une à une l'absorbait ; créer par lots
 * échouerait (commande) ou doublerait (billet, qui n'a pas de contrainte d'unicité). La dernière
 * version reçue gagne, comme avant.
 */
function sansDoublons(commandes: readonly CommandeHelloAsso[]) {
  const parCommande = new Map<
    number,
    {
      commande: CommandeHelloAsso
      lignes: Map<number, { ligne: LigneHelloAsso; options: OptionChoisie[] }>
    }
  >()
  for (const commande of commandes) {
    const entree = parCommande.get(commande.id) ?? { commande, lignes: new Map() }
    entree.commande = commande
    for (const ligne of commande.items) {
      const options = [...(entree.lignes.get(ligne.id)?.options ?? []), ...(ligne.options ?? [])]
      entree.lignes.set(ligne.id, { ligne, options })
    }
    parCommande.set(commande.id, entree)
  }
  return [...parCommande.values()]
}

export async function enregistrerCommandesHelloAsso(
  tx: Prisma.TransactionClient,
  {
    billetterieId,
    editionId,
    commandes,
    journal,
  }: {
    billetterieId: string
    editionId: number
    commandes: readonly CommandeHelloAsso[]
    journal: JournalImport
  }
) {
  const maintenant = new Date()
  const recues = sansDoublons(commandes)

  const tarifs = await tx.ticketingTier.findMany({ where: { editionId } })
  const optionsDisponibles = await tx.ticketingOption.findMany({
    where: { editionId },
    include: { meals: true },
  })
  journal.debug('tarifs disponibles', { nombre: tarifs.length })

  // --- Les commandes ---------------------------------------------------------------------------

  const commandesEnBase = await tx.ticketingOrder.findMany({
    where: { externalTicketingId: billetterieId },
  })
  const commandeParIdSource = new Map(commandesEnBase.map((c) => [c.helloAssoOrderId, c]))
  const idParCommande = new Map<number, number>()
  const commandesACreer: Prisma.TicketingOrderCreateManyInput[] = []

  for (const { commande } of recues) {
    const donnees = {
      payerFirstName: commande.payer.firstName,
      payerLastName: commande.payer.lastName,
      payerEmail: commande.payer.email,
      amount: totalDeLaCommande(commande),
      // Le statut suit la source : « Annulée » quand HelloAsso a annulé toutes les lignes.
      status: statutDeCommandeHelloAsso(commande.items.map((l) => annuleeALaSource(l.state))),
      paymentMethod: 'card', // HelloAsso = paiement par carte
      orderDate: new Date(commande.date),
    }
    const existante = commandeParIdSource.get(commande.id)
    if (!existante) {
      commandesACreer.push({
        externalTicketingId: billetterieId,
        helloAssoOrderId: commande.id,
        editionId,
        ...donnees,
      })
      continue
    }
    idParCommande.set(commande.id, existante.id)
    if (ecritureUtile(existante, donnees)) {
      await tx.ticketingOrder.update({ where: { id: existante.id }, data: donnees })
    }
  }

  if (commandesACreer.length > 0) {
    await parLots(commandesACreer, (data) => tx.ticketingOrder.createMany({ data }))
    // `createMany` ne rend pas les identifiants sous MySQL : on les relit.
    const relues = await tx.ticketingOrder.findMany({
      where: { externalTicketingId: billetterieId },
      select: { id: true, helloAssoOrderId: true },
    })
    for (const { id, helloAssoOrderId } of relues) {
      if (helloAssoOrderId !== null) idParCommande.set(helloAssoOrderId, id)
    }
  }

  // --- Les billets -----------------------------------------------------------------------------

  const cleDeLigne = (orderId: number, helloAssoItemId: number | null) =>
    `${orderId}-${helloAssoItemId}`

  const lignesEnBase = await tx.ticketingOrderItem.findMany({
    where: { order: { externalTicketingId: billetterieId }, helloAssoItemId: { not: null } },
    include: { selectedOptions: true, mealAccess: { select: { mealId: true } } },
    orderBy: { id: 'asc' },
  })
  type LigneEnBase = (typeof lignesEnBase)[number]
  const ligneParCle = new Map<string, LigneEnBase>()
  for (const ligne of lignesEnBase) {
    const cle = cleDeLigne(ligne.orderId, ligne.helloAssoItemId)
    // Deux lignes pour un même billet : la première, comme le faisait la recherche unitaire.
    if (!ligneParCle.has(cle)) ligneParCle.set(cle, ligne)
  }

  const idParLigne = new Map<string, number>()
  const lignesACreer: Prisma.TicketingOrderItemCreateManyInput[] = []
  const choix: { cle: string; existante?: LigneEnBase; options: OptionChoisie[] }[] = []

  for (const { commande, lignes } of recues) {
    const orderId = idParCommande.get(commande.id)
    if (orderId === undefined) {
      throw new Error(`Commande HelloAsso ${commande.id} introuvable après son enregistrement`)
    }

    for (const { ligne, options } of lignes.values()) {
      const tarif = tarifs.find((t) => {
        // Utiliser le tierId de HelloAsso si disponible
        if (ligne.tierId && t.helloAssoTierId === ligne.tierId) return true
        // Sinon, repli sur le nom (sans regarder le prix : tarifs libres)
        return t.name === ligne.name || t.name === ligne.priceCategory
      })
      journaliserRapprochement(journal, commande, ligne, tarif?.name)

      const cle = cleDeLigne(orderId, ligne.id)
      const existante = ligneParCle.get(cle)

      // `customFields` ne contient que les vrais champs personnalisés : les options ont leur table.
      const donnees = {
        tierId: tarif?.id,
        firstName: ligne.user?.firstName || commande.payer.firstName,
        lastName: ligne.user?.lastName || commande.payer.lastName,
        email: ligne.user?.email || commande.payer.email,
        name: ligne.name || null,
        type: ligne.type,
        amount: ligne.amount,
        // Ce que la source dit de l'annulation, qu'on suive son état ou non : sa date, moitié de la
        // détection d'un double remboursement, et le remboursement qu'elle vaut.
        ...suitesDeLAnnulationSource(existante ?? null, annuleeALaSource(ligne.state), maintenant),
        qrCode: ligne.qrCode,
        customFields: ligne.customFields || undefined,
      }

      if (existante) {
        idParLigne.set(cle, existante.id)
        /*
         * `state` est le seul champ que le fournisseur ne réécrit pas toujours : une annulation
         * faite ICI doit lui survivre. Sans cette réserve, on annulait un billet, quelqu'un
         * appuyait sur « Synchroniser », et le billet redevenait valide sans que rien ne le signale.
         *
         * `canceledAt` fait le départ : nul, l'annulation vient de la source et elle gouverne ;
         * renseigné, elle vient d'ici. Lever l'annulation le remet à nul, et la source reprend la
         * main d'elle-même.
         */
        const data = existante.canceledAt !== null ? donnees : { ...donnees, state: ligne.state }
        if (ecritureUtile(existante, data)) {
          await tx.ticketingOrderItem.update({ where: { id: existante.id }, data })
        }
      } else {
        lignesACreer.push({
          ...donnees,
          orderId,
          helloAssoItemId: ligne.id,
          state: ligne.state,
        })
      }

      if (options.length > 0) choix.push({ cle, existante, options })
    }
  }

  if (lignesACreer.length > 0) {
    await parLots(lignesACreer, (data) => tx.ticketingOrderItem.createMany({ data }))
    const relues = await tx.ticketingOrderItem.findMany({
      where: { order: { externalTicketingId: billetterieId }, helloAssoItemId: { not: null } },
      select: { id: true, orderId: true, helloAssoItemId: true },
      orderBy: { id: 'asc' },
    })
    for (const { id, orderId, helloAssoItemId } of relues) {
      const cle = cleDeLigne(orderId, helloAssoItemId)
      if (!idParLigne.has(cle)) idParLigne.set(cle, id)
    }
  }

  // --- Les options choisies et les repas qu'elles ouvrent --------------------------------------

  const optionsACreer: Prisma.TicketingOrderItemOptionCreateManyInput[] = []
  const repasACreer: Prisma.TicketingOrderItemMealCreateManyInput[] = []

  for (const { cle, existante, options } of choix) {
    const orderItemId = idParLigne.get(cle)
    if (orderItemId === undefined) {
      throw new Error(`Billet HelloAsso ${cle} introuvable après son enregistrement`)
    }

    // Une même option choisie deux fois ne fait qu'une ligne : la dernière gagne, comme avant.
    const retenues = new Map<number, Pick<OptionChoisie, 'amount' | 'customFields'>>()
    const repas = new Set<number>()
    for (const choisie of options) {
      // Par identifiant HelloAsso, sinon par identifiant local (option créée à la main).
      const option = optionsDisponibles.find(
        (o) => o.helloAssoOptionId === String(choisie.optionId) || o.id === choisie.optionId
      )
      if (!option) {
        journal.warn('option HelloAsso non rapprochée', {
          optionId: choisie.optionId,
          optionName: choisie.name,
          availableOptions: optionsDisponibles.map((o) => ({
            id: o.id,
            helloAssoOptionId: o.helloAssoOptionId,
            name: o.name,
          })),
        })
        continue
      }
      retenues.set(option.id, choisie)
      for (const { mealId } of option.meals) repas.add(mealId)
    }

    for (const [optionId, choisie] of retenues) {
      const donnees = {
        amount: choisie.amount || 0,
        customFields: choisie.customFields || undefined,
      }
      const enBase = existante?.selectedOptions.find((o) => o.optionId === optionId)
      if (!enBase) optionsACreer.push({ orderItemId, optionId, ...donnees })
      else if (ecritureUtile(enBase, donnees)) {
        await tx.ticketingOrderItemOption.update({ where: { id: enBase.id }, data: donnees })
      }
    }
    for (const mealId of repas) {
      if (!existante?.mealAccess.some((acces) => acces.mealId === mealId)) {
        repasACreer.push({ orderItemId, mealId })
      }
    }
  }

  await parLots(optionsACreer, (data) => tx.ticketingOrderItemOption.createMany({ data }))
  await parLots(repasACreer, (data) => tx.ticketingOrderItemMeal.createMany({ data }))
}

/**
 * Seule la vraie anomalie — un billet qu'on n'a pas su rapprocher — passe en avertissement.
 *
 * Un DON HelloAsso arrive sans identifiant de tarif et sans nom : il ne se rapproche d'aucun tarif
 * parce que ce n'est pas un billet. L'annoncer comme les autres noyait les vrais orphelins.
 */
function journaliserRapprochement(
  journal: JournalImport,
  commande: CommandeHelloAsso,
  ligne: LigneHelloAsso,
  tarif: string | undefined
) {
  if (tarif !== undefined) {
    journal.debug('billet rapproché', { tarif, ligne: ligne.id })
  } else if (ligne.type === 'Donation') {
    journal.debug('ligne sans tarif : un don, pas un billet', {
      commande: commande.id,
      ligne: ligne.id,
    })
  } else {
    journal.warn('billet non rapproché d’un tarif', {
      commande: commande.id,
      ligne: ligne.id,
      type: ligne.type,
      tarifHelloAsso: ligne.tierId,
      nom: ligne.name,
      categorie: ligne.priceCategory,
    })
  }
}
