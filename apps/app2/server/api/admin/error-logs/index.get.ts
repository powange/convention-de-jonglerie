import { z } from 'zod'

import { exigerAdministrateur } from '../../../utils/administration'

import { wrapApiHandler } from '#server/utils/api-helpers'

/** Le journal des pannes, de la plus récente à la plus ancienne, paginé. */
const schema = z.object({
  q: z.string().trim().max(100).optional(),
  etat: z.enum(['a-traiter', 'traitees', 'toutes']).default('a-traiter'),
  page: z.coerce.number().int().min(1).default(1),
})
const PAR_PAGE = 25

export default wrapApiHandler(
  async (event) => {
    await exigerAdministrateur(event)
    const { q, etat, page } = schema.parse(getQuery(event))
    const where = {
      ...(etat === 'toutes' ? {} : { resolved: etat === 'traitees' }),
      ...(q ? { OR: [{ message: { contains: q } }, { path: { contains: q } }] } : {}),
    }
    const [total, erreurs] = await Promise.all([
      prisma.apiErrorLog.count({ where }),
      prisma.apiErrorLog.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * PAR_PAGE,
        take: PAR_PAGE,
        select: {
          id: true,
          message: true,
          statusCode: true,
          errorType: true,
          method: true,
          path: true,
          resolved: true,
          createdAt: true,
        },
      }),
    ])
    return { total, parPage: PAR_PAGE, erreurs }
  },
  { operationName: 'ListAdminErrorLogs' }
)
