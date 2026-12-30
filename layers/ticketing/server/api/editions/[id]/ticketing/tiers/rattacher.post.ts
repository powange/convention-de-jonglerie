import { z } from 'zod'

import { rattacherTarif } from '../../../../../utils/editions/ticketing/rattachement-tarif'

import { wrapApiHandler } from '#server/utils/api-helpers'
import { requireAuth } from '#server/utils/auth-utils'
import { canManageTicketingById } from '#server/utils/permissions/edition-permissions'
import { validateEditionId } from '#server/utils/validation-helpers'

const bodySchema = z.object({
  paires: z
    .array(z.object({ manuelId: z.number().int(), importeId: z.number().int() }))
    .min(1)
    .max(100)
    .refine((paires) => new Set(paires.map((p) => p.manuelId)).size === paires.length, {
      message: 'Un tarif saisi à la main ne se rattache qu’une fois',
    }),
})

/** Rattache des tarifs saisis à la main à leurs doubles importés de HelloAsso : tous, ou aucun. */
export default wrapApiHandler(
  async (event) => {
    const user = requireAuth(event)
    const editionId = validateEditionId(event)

    const allowed = await canManageTicketingById(editionId, user.id, event)
    if (!allowed)
      throw createError({
        status: 403,
        message: 'Droits insuffisants pour modifier ces données',
      })

    const { paires } = bodySchema.parse(await readBody(event))
    await prisma.$transaction(
      async (tx) => {
        for (const { manuelId, importeId } of paires) {
          await rattacherTarif(tx, editionId, manuelId, importeId)
        }
      },
      { timeout: 30_000 }
    )

    return createSuccessResponse({ rattaches: paires.length })
  },
  { operationName: 'POST rattacher ticketing tiers' }
)
