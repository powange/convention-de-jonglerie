/**
 * Les quotas de Flowvent : ce que la formule du PROPRIÉTAIRE d'un événement permet d'y ajouter.
 *
 * La grille, les seuils et la tolérance sont dans shared/formules.ts ; ici, on COMPTE et on
 * REFUSE. Quatre compteurs :
 * - `evenements` : les événements non archivés dont la personne est propriétaire ;
 * - `benevoles` : les candidatures ACCEPTÉES de l'événement (ajouts manuels compris), pas les
 *   candidatures en attente ou refusées ;
 * - `artistes` : les fiches d'artistes de l'événement, pas les candidatures d'appel à spectacles ;
 * - `organisateurs` : les co-organisateurs de l'événement, invitations en attente comprises (le
 *   propriétaire n'en est pas un).
 *
 * Un plafond ne retire jamais ce qui existe : il refuse un AJOUT au-delà de la marge tolérée. Il
 * interdit aussi de CHOISIR une formule trop petite (`verifierFormuleChoisie`), et la gestion d'un
 * événement qui dépasse après une fin d'abonnement passe en lecture seule (droits-evenement.ts). Un administrateur global n'est pas soumis aux quotas.
 */
import { createError } from 'h3'

import { contenuAlerte, doitAlerter, palierAlerte } from '../../shared/alerte-quota'
import {
  COMPTEURS,
  depassementsDe,
  etatQuota,
  formule,
  formuleQuiReleve,
  peutAjouter,
  phraseDepassement,
  plafondTolere,
} from '../../shared/formules'
import { gabaritCourriel } from '../../shared/gabarit-courriel'

import { getSiteUrl, sendEmail } from './emailService'
import prisma from './prisma'
import { couvertureDe, couvertureDuCompte, selectionCouverture } from './subscription'

import type { Couverture } from './subscription'
import type { AlerteSignalee } from '../../shared/alerte-quota'
import type {
  CleFormule,
  Compteur,
  Depassement,
  EtatQuota,
  TailleEvenement,
} from '../../shared/formules'

export type CompteurParEvenement = Exclude<Compteur, 'evenements'>

/** L'usage d'un compteur PAR ÉVÉNEMENT. */
export async function usageDeLEvenement(
  eventId: number,
  compteur: CompteurParEvenement
): Promise<number> {
  switch (compteur) {
    case 'benevoles':
      return prisma.editionVolunteerApplication.count({ where: { eventId, status: 'ACCEPTED' } })
    case 'artistes':
      return prisma.editionArtist.count({ where: { editionId: eventId } })
    case 'organisateurs':
      return prisma.editionOrganizer.count({ where: { editionId: eventId } })
  }
}

/** Les événements EN COURS (non archivés) d'un propriétaire. */
export function evenementsEnCours(ownerId: number): Promise<number> {
  return prisma.event.count({ where: { ownerId, archivedAt: null } })
}

/** Le propriétaire d'un événement et sa couverture. */
async function proprietaireEtCouverture(eventId: number) {
  const evenement = await prisma.event.findUnique({
    where: { id: eventId },
    select: { ownerId: true, owner: { select: { subscription: { select: selectionCouverture } } } },
  })
  if (!evenement) throw createError({ status: 404, message: 'Événement introuvable' })
  return { ownerId: evenement.ownerId, couverture: couvertureDe(evenement.owner.subscription) }
}

async function estAdministrateur(userId: number | undefined) {
  if (!userId) return false
  const u = await prisma.user.findUnique({ where: { id: userId }, select: { isGlobalAdmin: true } })
  return !!u?.isGlobalAdmin
}

/** Le message d'un refus : ce qui est plein, et quelle formule le permet. */
export function messageDeRefus(compteur: Compteur, couverture: Couverture): string {
  const plafond = couverture.plafonds[compteur] ?? 0
  const nom = formule(couverture.formule)!.libelle
  const unite = COMPTEURS.find((c) => c.cle === compteur)!.unite(plafond)
  // Une marge n'existe qu'au-delà de 10 plafonnés (arrondi à l'inférieur) : n'en parler que là.
  const marge = (plafondTolere(plafond) ?? 0) > plafond ? ', marge de 10 % comprise' : ''
  const releve = formuleQuiReleve(couverture.formule, compteur)
  const definition = releve ? formule(releve)! : null
  const suite = definition
    ? ` La formule ${definition.libelle} en comprend ${definition.plafonds[compteur] ?? 'un nombre illimité'}.`
    : ' Contactez-nous pour une formule sur devis.'
  return `La formule ${nom} comprend ${unite} : la limite est atteinte${marge}.${suite}`
}

/**
 * Garde d'AJOUT par événement : lève une 402 si ajouter `nombre` éléments dépasse la marge tolérée
 * par la formule du propriétaire. `userId` : la personne qui agit (un administrateur passe outre).
 *
 * Deux ajouts simultanés peuvent dépasser la marge d'une unité : c'est accepté, le plafond n'étant
 * pas une règle comptable. Une fois l'ajout fait, appeler `signalerAjout`.
 */
export async function verifierAjout(
  eventId: number,
  compteur: CompteurParEvenement,
  options: { nombre?: number; userId?: number } = {}
): Promise<void> {
  if (await estAdministrateur(options.userId)) return
  const { couverture } = await proprietaireEtCouverture(eventId)
  const plafond = couverture.plafonds[compteur]
  if (plafond === null) return
  const usage = await usageDeLEvenement(eventId, compteur)
  const nombre = options.nombre ?? 1
  if (!peutAjouter(usage, plafond, nombre)) {
    throw createError({ status: 402, message: messageDeRefus(compteur, couverture) })
  }
}

/**
 * À appeler APRÈS un ajout réussi : prévient le propriétaire si l'événement franchit 80 % ou la
 * limite de sa formule. L'usage est recompté, car la garde passe avant l'ajout, qui peut encore
 * échouer. Sans attendre, et sans jamais faire échouer l'ajout.
 */
export function signalerAjout(
  eventId: number,
  compteur: CompteurParEvenement,
  options: { userId?: number } = {}
): void {
  void (async () => {
    if (await estAdministrateur(options.userId)) return
    const { couverture } = await proprietaireEtCouverture(eventId)
    if (couverture.plafonds[compteur] === null) return
    await signalerSeuil(eventId, compteur, await usageDeLEvenement(eventId, compteur), couverture)
  })().catch((e) => console.error('[quotas] alerte de plafond non envoyée :', e))
}

const LIBELLES_ALERTE: Record<CompteurParEvenement, string> = {
  benevoles: 'bénévoles acceptés',
  artistes: 'artistes',
  organisateurs: 'co-organisateurs',
}

/**
 * Écrit au propriétaire quand un compteur de l'événement franchit 80 % puis la limite de sa
 * formule — une fois par palier, par compteur et par plafond (`Event.alertesQuota`). Le texte :
 * shared/alerte-quota.ts.
 */
export async function signalerSeuil(
  eventId: number,
  compteur: CompteurParEvenement,
  usage: number,
  couverture: Couverture
): Promise<boolean> {
  const plafond = couverture.plafonds[compteur]
  const palier = palierAlerte(usage, plafond)
  if (!palier || plafond === null) return false
  const evenement = await prisma.event.findUnique({
    where: { id: eventId },
    select: {
      name: true,
      publicId: true,
      alertesQuota: true,
      owner: { select: { email: true, prenom: true, pseudo: true } },
    },
  })
  if (!evenement) return false
  const deja = (evenement.alertesQuota ?? {}) as Record<string, AlerteSignalee | string>
  if (!doitAlerter(palier, plafond, deja[compteur])) return false

  // Le palier est retenu AVANT l'envoi : deux ajouts simultanés n'écrivent pas deux fois.
  await prisma.event.update({
    where: { id: eventId },
    data: { alertesQuota: { ...deja, [compteur]: { palier, plafond } } },
  })
  const releve = formuleQuiReleve(couverture.formule, compteur)
  const site = getSiteUrl()
  const contenu = contenuAlerte({
    nom: evenement.owner.prenom || evenement.owner.pseudo,
    evenement: evenement.name,
    quoi: LIBELLES_ALERTE[compteur],
    usage,
    plafond,
    marge: Math.max(0, (plafondTolere(plafond) ?? plafond) - usage),
    formule: formule(couverture.formule)!.libelle,
    formuleSuivante: releve
      ? { libelle: formule(releve)!.libelle, plafond: formule(releve)!.plafonds[compteur] }
      : null,
    palier,
    lienTarifs: `${site}/pricing`,
    lienEvenement: `${site}/events/${evenement.publicId}/gestion`,
  })
  return sendEmail({
    to: evenement.owner.email,
    subject: contenu.subject,
    text: contenu.text,
    html: gabaritCourriel({
      siteUrl: site,
      titre:
        palier === 'plein'
          ? `Limite de ${LIBELLES_ALERTE[compteur]} atteinte`
          : `Vous approchez de la limite de ${LIBELLES_ALERTE[compteur]}`,
      apercu: contenu.subject,
      salutation: `Bonjour ${evenement.owner.prenom || evenement.owner.pseudo}`,
      paragraphes: contenu.phrases,
      bouton: { libelle: 'Voir les formules', url: `${site}/pricing` },
      raison: `Vous recevez ce courriel car vous êtes propriétaire de « ${evenement.name} ».`,
    }),
  })
}

/** Garde de CRÉATION (ou de désarchivage) d'un événement par `ownerId`. */
export async function verifierNouvelEvenement(ownerId: number): Promise<void> {
  if (await estAdministrateur(ownerId)) return
  const couverture = await couvertureDuCompte(ownerId)
  const plafond = couverture.plafonds.evenements
  if (plafond === null) return
  if (!peutAjouter(await evenementsEnCours(ownerId), plafond)) {
    throw createError({ status: 402, message: messageDeRefus('evenements', couverture) })
  }
}

/**
 * Le propriétaire a-t-il plus d'événements en cours que sa formule n'en tolère ? Cela arrive après
 * une fin d'abonnement ou une descente de formule : la gestion de ses événements en cours passe
 * alors en lecture seule, jusqu'à ce qu'il en archive assez (il choisit lesquels).
 */
export async function evenementsEnSurnombre(ownerId: number, couverture: Couverture) {
  const tolere = plafondTolere(couverture.plafonds.evenements)
  if (tolere === null) return false
  return (await evenementsEnCours(ownerId)) > tolere
}

const COMPTEURS_PAR_EVENEMENT = ['benevoles', 'artistes', 'organisateurs'] as const

/** L'événement dépasse-t-il, marge comprise, un des plafonds par événement de cette couverture ? */
export async function evenementDepasse(eventId: number, couverture: Couverture): Promise<boolean> {
  const depasse = await Promise.all(
    COMPTEURS_PAR_EVENEMENT.map(async (compteur) => {
      const tolere = plafondTolere(couverture.plafonds[compteur])
      return tolere !== null && (await usageDeLEvenement(eventId, compteur)) > tolere
    })
  )
  return depasse.includes(true)
}

/** La taille de chacun des événements en cours d'un propriétaire. */
export async function taillesDesEvenements(ownerId: number): Promise<TailleEvenement[]> {
  const evenements = await prisma.event.findMany({
    where: { ownerId, archivedAt: null },
    orderBy: { id: 'asc' },
    select: {
      name: true,
      _count: {
        select: {
          volunteerApplications: { where: { status: 'ACCEPTED' } },
          artists: true,
          editionOrganizers: true,
        },
      },
    },
  })
  return evenements.map((e) => ({
    nom: e.name,
    benevoles: e._count.volunteerApplications,
    artistes: e._count.artists,
    organisateurs: e._count.editionOrganizers,
  }))
}

/** Ce qui empêche ce compte de tenir dans cette formule. Un administrateur n'a pas de plafond. */
export async function depassementsPour(
  ownerId: number,
  cles: readonly CleFormule[]
): Promise<Partial<Record<CleFormule, Depassement[]>>> {
  if (await estAdministrateur(ownerId)) return {}
  const tailles = await taillesDesEvenements(ownerId)
  return Object.fromEntries(
    cles
      .map((cle) => [cle, depassementsDe(formule(cle)!.plafonds, tailles)] as const)
      .filter(([, trop]) => trop.length > 0)
  )
}

/** Garde de SOUSCRIPTION : lève une 409 si la formule choisie est trop petite pour ce compte. */
export async function verifierFormuleChoisie(ownerId: number, cle: CleFormule): Promise<void> {
  const trop = (await depassementsPour(ownerId, [cle]))[cle]
  if (!trop) return
  throw createError({
    status: 409,
    message: `La formule ${formule(cle)!.libelle} est trop petite pour vos événements en cours. ${trop
      .map(phraseDepassement)
      .join(' ; ')}.`,
  })
}

export interface EtatDesQuotas {
  formule: Couverture['formule']
  payant: boolean
  compteurs: { cle: Compteur; usage: number; plafond: number | null; etat: EtatQuota }[]
}

/** L'état des quatre compteurs d'un événement, pour l'affichage (jauges). */
export async function etatDesQuotas(eventId: number): Promise<EtatDesQuotas> {
  const { ownerId, couverture } = await proprietaireEtCouverture(eventId)
  const usages: Record<Compteur, number> = {
    evenements: await evenementsEnCours(ownerId),
    benevoles: await usageDeLEvenement(eventId, 'benevoles'),
    artistes: await usageDeLEvenement(eventId, 'artistes'),
    organisateurs: await usageDeLEvenement(eventId, 'organisateurs'),
  }
  return {
    formule: couverture.formule,
    payant: couverture.payant,
    compteurs: COMPTEURS.map((c) => ({
      cle: c.cle,
      usage: usages[c.cle],
      plafond: couverture.plafonds[c.cle],
      etat: etatQuota(usages[c.cle], couverture.plafonds[c.cle]),
    })),
  }
}
