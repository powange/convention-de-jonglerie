import { droitsSurEvenement } from '../../../../utils/droits-evenement'
import { idDepuisLaRoute } from '../../../../utils/evenement-public'
import { NotificationService } from '../../../../utils/notification-service'
import {
  droitsAffiches,
  exigerDroitsAccordables,
  exigerGestionDesOrganisateurs,
  organisateurDeLaRoute,
} from '../../../../utils/organisateurs-evenement'

import type { CleDroit } from '../../../../../shared/modules-evenement'

/**
 * Retire un organisateur de l'événement. Son compte reste ; ses rattachements aux équipes et aux
 * créneaux de CET événement, et ses repas, partent avec la ligne (cascade).
 *
 * - Soi-même : quitter l'événement est toujours possible, sans aucun droit et même en lecture seule
 *   (événement archivé). Le propriétaire est alors prévenu. Lui-même n'a pas de ligne : il ne peut
 *   pas laisser son événement sans personne.
 * - Quelqu'un d'autre : il faut gérer les organisateurs, et avoir soi-même tous ses droits, puisque
 *   c'est les lui retirer.
 */
export default defineEventHandler(async (event) => {
  const { user } = await requireUserSession(event)
  const userId = (user as { id: number }).id
  const eventId = await idDepuisLaRoute(event)
  if (!(await droitsSurEvenement(eventId, userId)).voir) {
    throw createError({ status: 404, message: 'Événement introuvable' })
  }
  const ligne = await organisateurDeLaRoute(event, eventId)

  if (ligne.organizer.userId === userId) {
    await prisma.editionOrganizer.delete({ where: { id: ligne.id } })
    // Une notification perdue n'annule pas le départ.
    await prevenirLeProprietaire(eventId, userId).catch((e) =>
      console.error('[organisateurs] départ non notifié :', e)
    )
    return createSuccessResponse({ id: ligne.id }, 'Événement quitté')
  }

  const { droits } = await exigerGestionDesOrganisateurs(event)
  const siens = droitsAffiches(ligne)
  exigerDroitsAccordables(
    droits,
    (Object.keys(siens) as CleDroit[]).filter((cle) => siens[cle])
  )
  await prisma.editionOrganizer.delete({ where: { id: ligne.id } })
  return createSuccessResponse({ id: ligne.id }, 'Organisateur retiré')
})

async function prevenirLeProprietaire(eventId: number, userId: number) {
  const [evenement, compte] = await Promise.all([
    prisma.event.findUniqueOrThrow({
      where: { id: eventId },
      select: { name: true, publicId: true, ownerId: true },
    }),
    prisma.user.findUnique({
      where: { id: userId },
      select: { pseudo: true, prenom: true, nom: true },
    }),
  ])
  const nom = [compte?.prenom, compte?.nom].filter(Boolean).join(' ') || compte?.pseudo
  await NotificationService.create({
    userId: evenement.ownerId,
    type: 'INFO',
    category: 'organizer',
    entityType: 'Event',
    entityId: String(eventId),
    titleText: `${nom ?? 'Un organisateur'} a quitté « ${evenement.name} »`,
    messageText: "Cette personne ne fait plus partie de l'équipe d'organisation.",
    actionText: 'Voir les organisateurs',
    actionUrl: `/events/${evenement.publicId}/gestion/organisateurs`,
  })
}
