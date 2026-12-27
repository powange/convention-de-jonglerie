import {
  envoyerInvitation,
  estEnAttente,
  selectionActivation,
} from '../../../../../utils/invitation'
import {
  exigerGestionDesOrganisateurs,
  organisateurDeLaRoute,
} from '../../../../../utils/organisateurs-evenement'
import { invitationRateLimiter } from '../../../../../utils/rate-limiter'

/**
 * Renvoie l'invitation d'un organisateur qui n'a pas encore activé son compte : un lien neuf part
 * à SON adresse. Il n'est jamais rendu à l'organisateur qui le demande (cf. `envoyerInvitation`).
 */
export default defineEventHandler(async (event) => {
  const { eventId } = await exigerGestionDesOrganisateurs(event)
  const ligne = await organisateurDeLaRoute(event, eventId)
  const compte = await prisma.user.findUniqueOrThrow({
    where: { id: ligne.organizer.userId },
    select: { id: true, email: true, prenom: true, ...selectionActivation },
  })
  if (!estEnAttente(compte)) {
    throw createError({ status: 409, message: 'Ce compte est déjà activé' })
  }
  await invitationRateLimiter(event)
  const evenement = await prisma.event.findUniqueOrThrow({
    where: { id: eventId },
    select: { name: true },
  })
  const courrielEnvoye = await envoyerInvitation({
    userId: compte.id,
    email: compte.email,
    prenom: compte.prenom,
    role: 'organizer',
    eventName: evenement.name,
  })
  if (!courrielEnvoye) {
    throw createError({
      status: 502,
      message: "Le courriel d'invitation n'est pas parti. Réessayez dans quelques minutes.",
    })
  }
  return createSuccessResponse({ courrielEnvoye }, 'Invitation renvoyée')
})
