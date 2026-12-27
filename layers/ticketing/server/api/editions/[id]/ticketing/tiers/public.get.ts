import { wrapApiHandler } from '#server/utils/api-helpers'
import { applyCustomName } from '#server/utils/editions/ticketing/tiers'
import { evenementPublie } from '#server/utils/evenement-publie'
import { validateEditionId } from '#server/utils/validation-helpers'

/**
 * Route publique pour récupérer les tarifs actifs d'une édition
 * Utilisée pour le SEO (Schema.org)
 *
 * Seule route de billetterie accessible sans session : elle ne parle que d'un événement publié,
 * au sens de l'app hôte (`evenementPublie`). Ni plus ni moins que sa page publique.
 */
export default wrapApiHandler(
  async (event) => {
    const editionId = validateEditionId(event)

    // Même réponse pour « n'existe pas » et « existe mais cachée » : distinguer les deux
    // rendrait la route bavarde sur ce qu'elle est justement censée taire.
    if (!(await evenementPublie(editionId))) {
      throw createError({ status: 404, message: 'Edition not found' })
    }

    const tiers = await prisma.ticketingTier.findMany({
      where: {
        editionId,
        isActive: true,
      },
      select: {
        id: true,
        name: true,
        customName: true,
        description: true,
        price: true,
        position: true,
      },
      orderBy: [{ position: 'asc' }, { price: 'desc' }],
    })

    // Appliquer le nom personnalisé
    return tiers.map(applyCustomName)
  },
  { operationName: 'GET public ticketing tiers' }
)
