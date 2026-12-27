import { nombreAConserver } from '#server/utils/backup-automatique'
import { creerSauvegarde, purgerSauvegardesAutomatiques } from '#server/utils/backup-creation'
import { NotificationService, safeNotify } from '#server/utils/notification-service'

/**
 * Tâche planifiée : sauvegarde la base et les fichiers déposés, chaque nuit — commune à app1 et
 * Flowvent, chacune la programme dans son catalogue.
 *
 * Les anciennes ne sont effacées qu'APRÈS la réussite de la nouvelle : une série d'échecs ne vide
 * jamais la liste. Un échec prévient chaque administrateur, sans quoi personne ne saurait que les
 * sauvegardes ont cessé avant d'en avoir besoin.
 *
 * `SAUVEGARDES_AUTO_CONSERVEES` règle le nombre de copies gardées ; `0` éteint la tâche.
 */
export default defineTask({
  meta: {
    name: 'sauvegarde-automatique',
    description: 'Back up the database and uploaded files, then drop the oldest automatic backups',
  },
  async run() {
    const conservees = nombreAConserver(process.env.SAUVEGARDES_AUTO_CONSERVEES)
    if (conservees === 0) {
      console.log('[CRON sauvegarde-automatique] désactivée (SAUVEGARDES_AUTO_CONSERVEES=0)')
      return { result: { success: true, desactivee: true } }
    }

    try {
      const { filename, size } = await creerSauvegarde({ automatique: true })
      const effacees = await purgerSauvegardesAutomatiques(conservees)
      console.log(
        `[CRON sauvegarde-automatique] ${filename} (${Math.round(size / 1024)} Ko), ${effacees.length} ancienne(s) effacée(s)`
      )
      return { result: { success: true, filename, size, effacees: effacees.length } }
    } catch (error) {
      console.error('[CRON sauvegarde-automatique] Erreur:', error)
      await prevenirAdministrateurs(error)
      throw error
    }
  },
})

async function prevenirAdministrateurs(erreur: unknown) {
  await safeNotify(async () => {
    const administrateurs = await prisma.user.findMany({
      where: { isGlobalAdmin: true },
      select: { id: true },
    })
    // Le détail d'une erreur inattendue reste dans les journaux : il peut citer la ligne de commande.
    const raison =
      erreur instanceof Error && erreur.name === 'SauvegardeRefusee'
        ? erreur.message
        : 'Le détail est dans les journaux du serveur.'
    for (const { id } of administrateurs) {
      await safeNotify(
        () =>
          NotificationService.create({
            userId: id,
            type: 'ERROR',
            category: 'system',
            titleText: 'La sauvegarde automatique a échoué',
            messageText: `La sauvegarde de cette nuit n'a pas été faite. ${raison}`,
            actionText: 'Voir les sauvegardes',
            actionUrl: '/admin/backup',
          }),
        'sauvegarde-automatique'
      )
    }
  }, 'sauvegarde-automatique')
}
