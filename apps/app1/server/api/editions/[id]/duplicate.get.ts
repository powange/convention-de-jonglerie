import { wrapApiHandler } from '#server/utils/api-helpers'
import { requireAuth } from '#server/utils/auth-utils'
import { getConventionForEditionCreation } from '#server/utils/permissions/convention-permissions'
import { validateEditionId } from '#server/utils/validation-helpers'

/**
 * Ce que la duplication d'une édition emporterait, compté, et ce qu'elle laisserait derrière.
 *
 * La fenêtre de duplication s'en sert pour afficher, à côté de chaque case, ce qu'elle recopie
 * (« 6 tarifs, 2 options ») — et pour nommer ce qui ne part JAMAIS : les inscriptions, commandes et
 * participants, qui appartiennent à l'édition passée.
 *
 * Même garde que la duplication elle-même : il faut pouvoir créer une édition dans la convention.
 */
export default wrapApiHandler(
  async (event) => {
    const user = requireAuth(event)
    const editionId = validateEditionId(event)

    const edition = await prisma.edition.findUnique({
      where: { id: editionId },
      select: {
        conventionId: true,
        name: true,
        startDate: true,
        endDate: true,
        timezone: true,
        imageUrl: true,
        event: { select: { volunteerSettings: { select: { eventId: true } } } },
      },
    })
    if (!edition) {
      throw createError({ statusCode: 404, statusMessage: 'Edition not found' })
    }
    await getConventionForEditionCreation(edition.conventionId, user)

    const parEdition = { where: { editionId } }
    const parEvenement = { where: { eventId: editionId } }

    const [
      zones,
      marqueurs,
      programme,
      organisateurs,
      equipes,
      creneaux,
      repas,
      tarifs,
      tarifsImportes,
      options,
      optionsImportees,
      quotas,
      champs,
      articles,
      faq,
      lieuxAteliers,
      groupesStock,
      etiquettesStock,
      groupesTaches,
      codesTresorerie,
      beneficiaires,
      // Ce qui ne part jamais.
      candidatures,
      commandes,
      artistes,
      spectacles,
      appels,
      ateliers,
      taches,
      materiel,
      ecritures,
      offresCovoiturage,
      demandesCovoiturage,
      objetsTrouves,
      publications,
    ] = await Promise.all([
      prisma.editionZone.count(parEdition),
      prisma.editionMarker.count(parEdition),
      prisma.editionProgramItem.count(parEdition),
      prisma.editionOrganizer.count(parEdition),
      prisma.volunteerTeam.count(parEvenement),
      prisma.volunteerTimeSlot.count(parEvenement),
      prisma.volunteerMeal.count(parEdition),
      prisma.ticketingTier.count({ where: { editionId, helloAssoTierId: null } }),
      prisma.ticketingTier.count({ where: { editionId, helloAssoTierId: { not: null } } }),
      prisma.ticketingOption.count({ where: { editionId, helloAssoOptionId: null } }),
      prisma.ticketingOption.count({ where: { editionId, helloAssoOptionId: { not: null } } }),
      prisma.ticketingQuota.count(parEdition),
      prisma.ticketingTierCustomField.count({ where: { editionId, helloAssoCustomFieldId: null } }),
      prisma.ticketingHandoutItem.count(parEdition),
      prisma.faqEntry.count(parEdition),
      prisma.workshopLocation.count(parEdition),
      prisma.stockGroup.count(parEdition),
      prisma.stockTag.count(parEdition),
      prisma.taskGroup.count(parEdition),
      prisma.treasurySourceCode.count(parEdition),
      prisma.treasuryPayee.count(parEdition),
      prisma.editionVolunteerApplication.count(parEvenement),
      prisma.ticketingOrder.count(parEdition),
      prisma.editionArtist.count(parEdition),
      prisma.show.count(parEdition),
      prisma.editionShowCall.count(parEdition),
      prisma.workshop.count(parEdition),
      prisma.task.count({ where: { group: { editionId } } }),
      prisma.stockItem.count({ where: { group: { editionId } } }),
      prisma.treasuryEntry.count(parEdition),
      prisma.carpoolOffer.count(parEdition),
      prisma.carpoolRequest.count(parEdition),
      prisma.lostFoundItem.count(parEdition),
      prisma.editionPost.count(parEdition),
    ])

    return createSuccessResponse({
      edition: {
        name: edition.name,
        startDate: edition.startDate,
        endDate: edition.endDate,
        timezone: edition.timezone,
      },
      /** Par case de la fenêtre : ce qu'elle emporterait, élément par élément. */
      sections: {
        affiche: { affiche: edition.imageUrl ? 1 : 0 },
        carte: { zones, marqueurs },
        programme: { elements: programme },
        organisateurs: { organisateurs },
        reglagesBenevoles: { reglages: edition.event?.volunteerSettings ? 1 : 0 },
        equipesBenevoles: { equipes, creneaux },
        repas: { repas },
        billetterie: { tarifs, options, quotas, champs, articles },
        faq: { questions: faq },
        ateliers: { lieux: lieuxAteliers },
        stock: { groupes: groupesStock, etiquettes: etiquettesStock },
        taches: { groupes: groupesTaches },
        tresorerie: { codes: codesTresorerie, beneficiaires },
      },
      /** Ce qui reste propre à l'édition source, quoi qu'on coche. */
      nonCopie: {
        candidatures,
        commandes,
        artistes,
        spectacles,
        appels,
        ateliers,
        taches,
        materiel,
        ecritures,
        covoiturage: offresCovoiturage + demandesCovoiturage,
        objetsTrouves,
        publications,
        tarifsImportes,
        optionsImportees,
      },
    })
  },
  { operationName: 'PreviewEditionDuplication' }
)
