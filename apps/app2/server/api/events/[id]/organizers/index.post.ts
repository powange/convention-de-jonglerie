import { z } from 'zod'

import {
  createPendingUserAndInvite,
  envoyerAjoutOrganisateur,
  envoyerInvitation,
  estEnAttente,
  selectionActivation,
} from '../../../../utils/invitation'
import { NotificationService } from '../../../../utils/notification-service'
import {
  droitsEnBase,
  schemaDroits,
  exigerDroitsAccordables,
  exigerGestionDesOrganisateurs,
} from '../../../../utils/organisateurs-evenement'
import { signalerAjout, verifierAjout } from '../../../../utils/quotas'
import { invitationRateLimiter } from '../../../../utils/rate-limiter'

import type { CleDroit } from '../../../../../shared/modules-evenement'

import { sanitizeEmail } from '#server/utils/validation-helpers'

/**
 * Ajoute un organisateur à l'événement (décision de l'utilisateur : compte existant OU invitation).
 *
 * - `identifiant` = adresse e-mail ou pseudo d'un compte existant → ajouté, et prévenu par une
 *   notification interne et un courriel ;
 * - adresse e-mail sans compte → `prenom` et `nom` requis : un compte en attente est créé ;
 * - compte en attente (nouveau, ou invité par un autre événement) → le lien d'activation part à SON
 *   adresse, et n'est jamais rendu ici.
 *
 * `invitation` et `courrielEnvoye` disent à la page quoi annoncer.
 */
const schema = z.object({
  identifiant: z.string().trim().min(1, 'Indiquez une adresse e-mail ou un pseudo').max(191),
  prenom: z.string().trim().max(100).optional(),
  nom: z.string().trim().max(100).optional(),
  droits: schemaDroits,
})

export default defineEventHandler(async (event) => {
  const { eventId, userId, droits: mesDroits } = await exigerGestionDesOrganisateurs(event)
  const resultat = schema.safeParse(await readBody(event))
  if (!resultat.success) {
    throw createError({
      status: 400,
      message: resultat.error.issues[0]?.message ?? 'Données invalides',
    })
  }
  const { identifiant, prenom, nom, droits } = resultat.data
  exigerDroitsAccordables(
    mesDroits,
    (Object.keys(droits) as CleDroit[]).filter((cle) => droits[cle])
  )
  const estUneAdresse = identifiant.includes('@')

  // Le plafond de co-organisateurs de la formule du propriétaire (invitations en attente comprises),
  // vérifié AVANT de créer un compte invité qui resterait orphelin.
  await verifierAjout(eventId, 'organisateurs', { userId })

  const evenement = await prisma.event.findUniqueOrThrow({
    where: { id: eventId },
    select: { name: true, publicId: true, ownerId: true },
  })

  const existant = await prisma.user.findFirst({
    where: estUneAdresse ? { email: sanitizeEmail(identifiant) } : { pseudo: identifiant },
    select: { id: true, email: true, prenom: true, ...selectionActivation },
  })

  /** La personne doit-elle encore activer son compte ? */
  const invite = !existant || estEnAttente(existant)
  let courrielEnvoye = false
  let compteId = existant?.id
  if (!compteId) {
    if (!estUneAdresse) {
      throw createError({ status: 404, message: 'Aucun compte avec ce pseudo' })
    }
    if (!prenom || !nom) {
      // Le client affiche alors les champs prénom et nom, pour inviter.
      throw createError({
        status: 404,
        message: 'Aucun compte avec cette adresse : indiquez un prénom et un nom pour inviter',
        data: { inviter: true },
      })
    }
    await invitationRateLimiter(event)
    const cree = await createPendingUserAndInvite({
      email: identifiant,
      prenom,
      nom,
      role: 'organizer',
      eventName: evenement.name,
      event,
    })
    compteId = cree.user.id
    courrielEnvoye = cree.courrielEnvoye
  }

  if (compteId === evenement.ownerId) {
    throw createError({ status: 409, message: 'Le propriétaire a déjà tous les droits' })
  }
  const deja = await prisma.editionOrganizer.findFirst({
    where: { editionId: eventId, organizer: { userId: compteId } },
    select: { id: true },
  })
  if (deja) throw createError({ status: 409, message: 'Déjà organisateur de cet événement' })
  if (existant) await invitationRateLimiter(event)

  const fiche =
    (await prisma.organizer.findFirst({ where: { userId: compteId }, select: { id: true } })) ??
    (await prisma.organizer.create({ data: { userId: compteId }, select: { id: true } }))
  const ligne = await prisma.editionOrganizer.create({
    data: { editionId: eventId, organizerId: fiche.id, ...droitsEnBase(droits) },
    select: { id: true },
  })
  signalerAjout(eventId, 'organisateurs', { userId })

  // Prévenu une fois l'ajout fait, et sans jamais l'annuler : un courriel perdu se renvoie.
  if (existant && !invite) {
    const auteur = await prisma.user.findUnique({ where: { id: userId }, select: { pseudo: true } })
    await NotificationService.create({
      userId: existant.id,
      type: 'INFO',
      category: 'organizer',
      entityType: 'Event',
      entityId: String(eventId),
      titleText: `Vous êtes organisateur de « ${evenement.name} »`,
      messageText: `${auteur?.pseudo ?? 'Un organisateur'} vous a ajouté à l'équipe d'organisation.`,
      actionText: "Voir l'événement",
      actionUrl: `/events/${evenement.publicId}`,
    }).catch((e) => console.error('[organisateurs] notification non créée :', e))
    courrielEnvoye = await envoyerAjoutOrganisateur({
      email: existant.email,
      prenom: existant.prenom,
      eventName: evenement.name,
      eventPublicId: evenement.publicId,
    })
  } else if (existant) {
    courrielEnvoye = await envoyerInvitation({
      userId: existant.id,
      email: existant.email,
      prenom: existant.prenom,
      role: 'organizer',
      eventName: evenement.name,
    })
  }

  return createSuccessResponse(
    { id: ligne.id, invitation: invite, courrielEnvoye },
    'Organisateur ajouté'
  )
})
