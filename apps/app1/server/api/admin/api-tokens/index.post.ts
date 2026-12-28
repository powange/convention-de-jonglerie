import { z } from 'zod'

import { generateSecureToken } from '#core/server/utils/token-generator'
import { requireGlobalAdminWithDbCheck } from '#server/utils/admin-auth'
import { wrapApiHandler } from '#server/utils/api-helpers'
import { apiTokenAdminSelect, empreinteDuJeton, finDuJeton } from '#server/utils/jetons-api'
import {
  PUBLIC_API_ENDPOINT_KEYS,
  isPublicApiEndpointKey,
} from '#server/utils/public-api-endpoints'

const bodySchema = z.object({
  name: z.string().trim().min(1).max(100),
  // Clés d'endpoints autorisés ; par défaut, accès à tous les endpoints connus.
  scopes: z
    .array(z.string())
    .refine((keys) => keys.every(isPublicApiEndpointKey), {
      message: 'Endpoint inconnu',
    })
    .optional(),
})

/**
 * Création d'un token d'API publique (réservé aux super-admins).
 */
export default wrapApiHandler(
  async (event) => {
    const adminUser = await requireGlobalAdminWithDbCheck(event)

    const body = await readBody(event)
    const { name, scopes } = bodySchema.parse(body)

    const valeur = generateSecureToken(16)
    const token = await prisma.apiToken.create({
      data: {
        name,
        token: empreinteDuJeton(valeur),
        tokenEnd: finDuJeton(valeur),
        // Dédoublonne et conserve l'ordre du registre ; par défaut tous les endpoints.
        scopes: PUBLIC_API_ENDPOINT_KEYS.filter((key) =>
          (scopes ?? PUBLIC_API_ENDPOINT_KEYS).includes(key)
        ),
        createdById: adminUser.id,
      },
      select: apiTokenAdminSelect,
    })

    // Seule occasion de lire la valeur : la base n'en garde que l'empreinte.
    return { token, valeur }
  },
  { operationName: 'AdminCreateApiToken' }
)
