import { z } from 'zod'

import { schemaAdresseEmail } from '#core/shared/utils/adresse-email'
import { wrapApiHandler } from '#server/utils/api-helpers'
import { personSearchRateLimiter } from '#server/utils/api-rate-limiter'
import { requireAuth } from '#server/utils/auth-utils'
import { organiseUnEvenement } from '#server/utils/organise-un-evenement'

const parametres = z.object({ emailExact: schemaAdresseEmail })

/**
 * GET /api/users/search?emailExact=… — retrouve UNE personne par son adresse exacte.
 *
 * Contrat d'hôte des écrans partagés, même réponse qu'app1 : ajout d'un bénévole, d'un artiste,
 * d'un participant, responsable d'un article du stock.
 *
 * L'adresse exacte seulement, jamais un nom ni un début d'adresse : la recherche ne doit pas
 * permettre de parcourir les comptes. Et réservée à qui gère un événement, seul à en avoir l'usage.
 */
export default wrapApiHandler(
  async (event) => {
    const utilisateur = requireAuth(event)
    await personSearchRateLimiter(event)
    if (!(await organiseUnEvenement(utilisateur.id))) {
      throw createError({
        status: 403,
        message: "Recherche réservée aux organisateurs d'événement",
      })
    }

    const { emailExact } = parametres.parse(getQuery(event))
    const personne = await prisma.user.findUnique({
      where: { email: emailExact.trim().toLowerCase() },
      select: {
        id: true,
        pseudo: true,
        prenom: true,
        nom: true,
        profilePicture: true,
        email: true,
        emailHash: true,
      },
    })
    return createSuccessResponse({ users: personne ? [personne] : [] })
  },
  { operationName: 'SearchUsers' }
)
