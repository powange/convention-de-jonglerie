import { exigerEchangesOuverts } from '../../../../../../utils/echanges-ouverts'
import { exigerPlanningPublie } from '../../../../../../utils/planning-publie'

import { wrapApiHandler } from '#server/utils/api-helpers'
import { requireAuth } from '#server/utils/auth-utils'
import { NotificationHelpers, safeNotify } from '#server/utils/notification-service'
import { validateEditionId } from '#server/utils/validation-helpers'
import { useVolunteerPorts } from '#server/volunteers/ports/registry'

/**
 * DELETE .../swaps/:swapId — le demandeur retire sa demande.
 *
 * Marquée annulée plutôt que supprimée : la cible a pu recevoir la notification, et un
 * effacement pur lui laisserait une demande fantôme dont plus rien n'expliquerait la disparition.
 */
export default wrapApiHandler(
  async (event) => {
    const user = requireAuth(event)
    const editionId = validateEditionId(event)
    await exigerEchangesOuverts(editionId)
    // Les échanges sont fermés tant que le planning n'est pas publié : un bénévole qui ne connaît
    // pas son créneau n'a rien à échanger, et `candidates` divulguerait les créneaux des autres
    // par la bande. Les deux endpoints réservés à la gestion (`pending`, `decide`) restent
    // ouverts, pour qu'un responsable puisse solder un reliquat après avoir dépublié.
    await exigerPlanningPublie(editionId, false)
    const swapId = String(getRouterParam(event, 'swapId') || '')

    const demande = await prisma.volunteerSwapRequest.findFirst({
      where: { id: swapId, eventId: editionId },
      select: { id: true, requesterId: true, targetId: true, status: true },
    })
    if (!demande) throw createError({ status: 404, message: 'Demande introuvable' })
    if (demande.requesterId !== user.id) {
      throw createError({ status: 403, message: 'Seul l’auteur peut retirer sa demande' })
    }
    if (!['PENDING_PEER', 'PENDING_MANAGER'].includes(demande.status)) {
      throw createError({ status: 409, message: 'Cette demande est déjà close' })
    }

    await prisma.volunteerSwapRequest.update({
      where: { id: demande.id },
      data: { status: 'CANCELLED' },
    })

    // La personne sollicitée a été prévenue de la demande : elle l'est aussi de son retrait.
    await safeNotify(async () => {
      const nom = await useVolunteerPorts().eventScope.getDisplayName(editionId)
      await NotificationHelpers.volunteerSwap(demande.targetId, 'CANCELLED', {
        editionId,
        editionName: nom || `Édition #${editionId}`,
        swapId: demande.id,
        otherName: user.pseudo,
      })
    }, 'volunteer swap cancelled')

    return createSuccessResponse({ status: 'CANCELLED' })
  },
  { operationName: 'CancelVolunteerSwapRequest' }
)
