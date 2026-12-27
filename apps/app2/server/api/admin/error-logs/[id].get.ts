import { exigerAdministrateur } from '../../../utils/administration'

import { wrapApiHandler } from '#server/utils/api-helpers'

/** Une panne en détail, et le nombre de pannes identiques encore à traiter. */
export default wrapApiHandler(
  async (event) => {
    await exigerAdministrateur(event)
    const erreur = await prisma.apiErrorLog.findUnique({
      where: { id: getRouterParam(event, 'id') ?? '' },
      include: { user: { select: { id: true, pseudo: true } } },
    })
    if (!erreur) throw createError({ status: 404, message: 'Erreur introuvable' })
    const identiques = await prisma.apiErrorLog.count({
      where: { resolved: false, method: erreur.method, message: erreur.message },
    })
    return { erreur, identiques }
  },
  { operationName: 'GetAdminErrorLog' }
)
