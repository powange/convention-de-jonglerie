import { enregistrerCommandesHelloAsso } from '../../../../../utils/import-helloasso'
import { synchronisationUnique } from '../../../../../utils/synchronisation-unique'

import { createLogger } from '#core/server/utils/logger'
import { requireAuth } from '#server/utils/auth-utils'
import { fetchOrdersFromHelloAsso } from '#server/utils/editions/ticketing/helloasso'
import { decrypt } from '#server/utils/encryption'
import { canManageTicketingById } from '#server/utils/permissions/edition-permissions'

/*
 * ⚠️ UN JOURNAL À NIVEAUX, PAS DES `console.log` — constat O3. `createLogger` existait déjà et
 * n'était pas employé ici : `LOG_LEVEL` vaut `info` en production, donc tout ce qui est en `debug`
 * en disparaît sans qu'on ait à choisir entre « tout » et « rien ».
 */
const journal = createLogger('HELLOASSO-IMPORT')

/**
 * POST .../ticketing/helloasso/import — importe les commandes HelloAsso dans la base.
 *
 * ## ⚠️ POURQUOI CE FICHIER S'APPELLE DÉSORMAIS `import.post.ts` — constat F7
 *
 * Cet import vivait dans `orders.get.ts`, c'est-à-dire **sur un GET**. Or il écrit : six
 * opérations Prisma (`upsert` de la commande, `update`/`create` des lignes, `upsert` des options,
 * `create` des repas) puis la date de dernière synchronisation.
 *
 * **Un GET est rejoué sans intention** — un rechargement, un retour arrière, un préchargement du
 * navigateur, un lien ouvert deux fois. Les écritures étant des `upsert`, les données n'en
 * souffrent pas : le coût est en **temps et en verrous**, sur une transaction qui touche plusieurs
 * centaines de lignes.
 *
 * 📍 `orders.post.ts`, juste à côté, N'ÉTAIT PAS la solution : lu en entier, il n'écrit rien —
 * c'est une lecture paginée, et il est documenté comme telle. Y verser l'import aurait changé le
 * contrat d'un point d'API documenté, et fait écrire un endpoint annoncé comme lisant. D'où une
 * route **nommée par son action**, qui dit ce qu'elle fait.
 */
export default wrapApiHandler(
  async (event) => {
    const user = requireAuth(event)

    const editionId = validateEditionId(event)

    // Vérifier les permissions
    const allowed = await canManageTicketingById(editionId, user.id, event)
    if (!allowed)
      throw createError({
        status: 403,
        message: 'Droits insuffisants pour accéder à cette configuration',
      })

    // Récupérer la configuration HelloAsso
    const config = await prisma.externalTicketing.findUnique({
      where: { editionId },
      include: {
        helloAssoConfig: true,
      },
    })

    if (!config || !config.helloAssoConfig) {
      throw createError({
        status: 404,
        message: 'Configuration HelloAsso introuvable',
      })
    }

    const haConfig = config.helloAssoConfig

    /*
     * ⚠️ UNE SEULE SYNCHRONISATION À LA FOIS PAR ÉDITION — constat B6.
     *
     * Ce verrou avait été posé après la panne du 23 août 2026 (« Lock wait timeout exceeded »,
     * pool de connexions épuisé) — mais sur la synchronisation des TARIFS seulement. L'import des
     * commandes, qui est **la transaction la plus lourde du module** (une boucle d'upserts sur
     * toutes les commandes), restait dehors.
     *
     * Or c'est lui que déclenche le bouton « Synchroniser HelloAsso » de l'écran de contrôle
     * d'accès — **ouvert simultanément sur plusieurs téléphones à l'entrée**. Deux agents qui
     * cliquent à la même minute reproduisaient exactement le scénario de la panne : chaque
     * requête bloquée retient une connexion cinquante secondes durant, et quelques
     * rechargements suffisent à épuiser le pool. Ce n'est alors plus le guichet qui tombe, mais
     * toute l'application.
     *
     * Le second appel reçoit le résultat du premier plutôt qu'un refus : deux téléphones qui
     * demandent la même chose obtiennent la même réponse.
     *
     * 📍 Le verrou est posé APRÈS les contrôles de droits et de configuration : un appel sans
     * droit doit être refusé immédiatement, et non attendre la fin d'une synchronisation à
     * laquelle il n'a pas accès.
     */
    return synchronisationUnique(`helloasso-import-${editionId}`, async () => {
      try {
        // Déchiffrer le client secret
        const clientSecret = decrypt(haConfig.clientSecret)

        // Récupérer les commandes via l'utilitaire (toutes les pages)
        const result = await fetchOrdersFromHelloAsso(
          {
            clientId: haConfig.clientId,
            clientSecret,
          },
          {
            organizationSlug: haConfig.organizationSlug,
            formType: haConfig.formType,
            formSlug: haConfig.formSlug,
          },
          {
            withDetails: true,
            pageSize: 100, // Nombre de commandes par page (max 100)
          }
        )

        // Sauvegarder les commandes et items en BDD
        journal.info('commandes à enregistrer', { nombre: result.data?.length || 0 })
        if (result.data && result.data.length > 0) {
          /*
           * Tout ou rien : un échec ne laisse jamais un import partiel.
           *
           * Le délai est choisi, et non hérité des 5 s de Prisma. Un import ordinaire n'en use
           * qu'une petite partie (voir `enregistrerCommandesHelloAsso`) ; la marge sert au cas où
           * toutes les lignes ont changé, qui reste une mise à jour par ligne.
           */
          await prisma.$transaction(
            (tx) =>
              enregistrerCommandesHelloAsso(tx, {
                billetterieId: config.id,
                editionId,
                commandes: result.data,
                journal,
              }),
            { timeout: 30_000 }
          )
        }

        // Mettre à jour la date de dernière synchronisation
        await prisma.externalTicketing.update({
          where: { id: config.id },
          data: { lastSyncAt: new Date() },
        })

        // Récupérer les statistiques
        const totalOrders = await prisma.ticketingOrder.count({
          where: { externalTicketingId: config.id },
        })

        const totalItems = await prisma.ticketingOrderItem.count({
          where: {
            order: {
              externalTicketingId: config.id,
            },
          },
        })

        return createSuccessResponse({
          orders: result.data,
          pagination: result.pagination,
          stats: {
            totalOrders,
            totalItems,
          },
        })
      } catch (error: unknown) {
        journal.error('échec de la récupération des commandes', error)
        throw error
      }
    })
  },
  { operationName: 'POST ticketing helloasso import' }
)
