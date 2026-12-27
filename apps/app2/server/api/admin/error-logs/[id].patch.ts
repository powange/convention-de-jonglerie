import { z } from 'zod'

import { exigerAdministrateur } from '../../../utils/administration'

import { createSuccessResponse, wrapApiHandler } from '#server/utils/api-helpers'

const schema = z.object({ traitee: z.boolean() }).strict()

/**
 * Classer une panne comme traitée, avec toutes celles qui lui sont identiques (même méthode, même
 * message) ; ou la rouvrir, elle seule.
 */
export default wrapApiHandler(
  async (event) => {
    const adminId = await exigerAdministrateur(event)
    const { traitee } = schema.parse(await readBody(event))
    const erreur = await prisma.apiErrorLog.findUnique({
      where: { id: getRouterParam(event, 'id') ?? '' },
      select: { id: true, method: true, message: true },
    })
    if (!erreur) throw createError({ status: 404, message: 'Erreur introuvable' })

    const { count } = traitee
      ? await prisma.apiErrorLog.updateMany({
          where: { resolved: false, method: erreur.method, message: erreur.message },
          data: { resolved: true, resolvedBy: adminId, resolvedAt: new Date() },
        })
      : await prisma.apiErrorLog.updateMany({
          where: { id: erreur.id },
          data: { resolved: false, resolvedBy: null, resolvedAt: null },
        })
    return createSuccessResponse({ modifiees: count })
  },
  { operationName: 'UpdateAdminErrorLog' }
)
