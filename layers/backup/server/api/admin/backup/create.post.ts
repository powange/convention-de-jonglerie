import { wrapApiHandler } from '#server/utils/api-helpers'
import { creerSauvegarde, SauvegardeRefusee } from '#server/utils/backup-creation'

export default wrapApiHandler(
  async (event) => {
    // Vérifier les permissions super admin
    const _user = await requireGlobalAdminWithDbCheck(event)

    try {
      return createSuccessResponse(await creerSauvegarde({ automatique: false }))
    } catch (erreur) {
      if (erreur instanceof SauvegardeRefusee) {
        throw createError({ status: erreur.statut, message: erreur.message })
      }
      throw erreur
    }
  },
  { operationName: 'CreateBackup' }
)
