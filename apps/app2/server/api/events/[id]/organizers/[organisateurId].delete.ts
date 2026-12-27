import {
  droitsAffiches,
  exigerDroitsAccordables,
  exigerGestionDesOrganisateurs,
  organisateurDeLaRoute,
} from '../../../../utils/organisateurs-evenement'

import type { CleDroit } from '../../../../../shared/modules-evenement'

/**
 * Retire un organisateur de l'événement. Son compte reste ; ses rattachements aux équipes et aux
 * créneaux de CET événement partent avec la ligne (cascade).
 *
 * Retirer quelqu'un, c'est lui retirer tous ses droits : il faut donc les avoir soi-même. Chacun peut
 * en revanche quitter l'équipe.
 */
export default defineEventHandler(async (event) => {
  const { eventId, userId, droits } = await exigerGestionDesOrganisateurs(event)
  const ligne = await organisateurDeLaRoute(event, eventId)
  if (ligne.organizer.userId !== userId) {
    const siens = droitsAffiches(ligne)
    exigerDroitsAccordables(
      droits,
      (Object.keys(siens) as CleDroit[]).filter((cle) => siens[cle])
    )
  }
  await prisma.editionOrganizer.delete({ where: { id: ligne.id } })
  return createSuccessResponse({ id: ligne.id }, 'Organisateur retiré')
})
