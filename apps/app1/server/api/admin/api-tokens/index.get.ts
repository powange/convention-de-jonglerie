import { requireGlobalAdminWithDbCheck } from '#server/utils/admin-auth'
import { wrapApiHandler } from '#server/utils/api-helpers'
import { apiTokenAdminSelect } from '#server/utils/jetons-api'
import { PUBLIC_API_ENDPOINTS } from '#server/utils/public-api-endpoints'

/**
 * Liste des tokens d'API publique (réservé aux super-admins).
 *
 * Renvoie aussi le registre des endpoints publics disponibles afin que
 * l'administration puisse proposer les droits attribuables à chaque token.
 */
export default wrapApiHandler(
  async (event) => {
    await requireGlobalAdminWithDbCheck(event)

    const tokens = await prisma.apiToken.findMany({
      select: apiTokenAdminSelect,
      orderBy: { createdAt: 'desc' },
    })

    return { tokens, endpoints: PUBLIC_API_ENDPOINTS }
  },
  { operationName: 'AdminListApiTokens' }
)
