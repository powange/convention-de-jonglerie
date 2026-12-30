import { decisionSuppression } from '../../../../../utils/synchronisation-helloasso'
import { synchronisationUnique } from '../../../../../utils/synchronisation-unique'

import { createLogger } from '#core/server/utils/logger'
import { requireAuth } from '#server/utils/auth-utils'
import { getHelloAssoTiersAndOptions } from '#server/utils/editions/ticketing/helloasso'
import { decrypt } from '#server/utils/encryption'
import { canManageTicketingById } from '#server/utils/permissions/edition-permissions'

/*
 * ⚠️ UN JOURNAL À NIVEAUX — constat O3. Ce point d'API comptait douze `console.log`, dont un
 * déversement complet indenté du retour de HelloAsso. `LOG_LEVEL` vaut `info` en production :
 * tout ce qui est en `debug` en disparaît.
 */
const journal = createLogger('HELLOASSO-TARIFS')

/*
 * Le délai des trois transactions, choisi plutôt qu'hérité des 5 s de Prisma : elles écrivent une à
 * une les lignes de chaque tarif, de ses champs et de ses options, et un gros formulaire sur une
 * base chargée pouvait les dépasser.
 */
const DELAI = { timeout: 30_000 }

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

    journal.debug('récupération des tarifs', { edition: editionId, configuration: haConfig.id })

    // Une seule synchronisation à la fois par édition. Deux appels concurrents — deux onglets,
    // un rechargement — écrivaient les mêmes lignes en parallèle et se bloquaient jusqu'au
    // « Lock wait timeout exceeded » de MySQL, en retenant chacun une connexion cinquante
    // secondes durant. Le second appel reçoit désormais le résultat du premier.
    return synchronisationUnique(`helloasso-tiers-${editionId}`, async () => {
      try {
        // Déchiffrer le client secret
        const clientSecret = decrypt(haConfig.clientSecret)

        journal.debug('identifiants et formulaire', {
          clientId: haConfig.clientId,
          secretDechiffre: Boolean(clientSecret),
          organizationSlug: haConfig.organizationSlug,
          formType: haConfig.formType,
          formSlug: haConfig.formSlug,
        })

        // Récupérer les tarifs et options via l'utilitaire
        const result = await getHelloAssoTiersAndOptions(
          {
            clientId: haConfig.clientId,
            clientSecret,
          },
          {
            organizationSlug: haConfig.organizationSlug,
            formType: haConfig.formType,
            formSlug: haConfig.formSlug,
          }
        )

        // Logger le retour complet de l'API HelloAsso
        /*
         * ⚠️ LE SECOND DÉVERSEMENT COMPLET INDENTÉ — constat O3. Même défaut que dans
         * `helloasso.ts` : des centaines de lignes physiques par appel. En `debug`, et compact.
         */
        journal.debug('retour complet de HelloAsso', result)
        journal.info('tarifs et options reçus', {
          tarifs: result.tiers?.length || 0,
          options: result.options?.length || 0,
        })

        // Sauvegarder les tarifs en BDD
        // Utiliser une transaction pour synchroniser les tarifs
        await prisma.$transaction(async (tx) => {
          // Récupérer les tarifs existants
          const existingTiers = await tx.ticketingTier.findMany({
            where: { externalTicketingId: config.id },
          })

          const fetchedTierIds = new Set((result.tiers || []).map((t) => t.id))

          // Supprimer les tarifs qui n'existent plus dans HelloAsso — sauf quand la réponse est
          // vraisemblablement incomplète : la suppression emporte en cascade les associations de
          // quotas, les articles à remettre et les liens de champs personnalisés, c'est-à-dire le
          // travail saisi ici et que HelloAsso ne pourra jamais restituer.
          const { aSupprimer: tiersToDelete, refus } = decisionSuppression(
            existingTiers,
            fetchedTierIds,
            { cle: (t) => t.helloAssoTierId, rienDeRecu: 'aucun tarif' }
          )
          if (refus) {
            journal.warn('synchronisation partielle', { edition: editionId, raison: refus })
          }
          /*
           * Un tarif retiré chez HelloAsso mais qui porte des billets VENDUS ici est conservé.
           *
           * `TicketingOrderItem.tierId` est en `ON DELETE SET NULL` : le supprimer ne supprimerait
           * pas ses billets, il les détacherait — et un billet détaché perd ses quotas, ses repas,
           * ses articles à remettre et son `countAsParticipant`. Douze billets de la base portent
           * déjà cette trace, tous de la marchandise dont les tarifs ont été retirés après la vente.
           *
           * Conserver le tarif crée une divergence durable avec HelloAsso, et c'est le prix assumé :
           * un tarif en trop se voit et se corrige, un billet vidé de son sens ne se remarque pas.
           * D'où le journal, qui nomme ce qu'on garde et pourquoi.
           */
          const idsVendus = new Set(
            (
              await tx.ticketingOrderItem.findMany({
                where: { tierId: { in: tiersToDelete.map((t) => t.id) } },
                select: { tierId: true },
                distinct: ['tierId'],
              })
            ).map((billet) => billet.tierId)
          )
          const tiersConserves = tiersToDelete.filter((t) => idsVendus.has(t.id))
          const tiersSupprimables = tiersToDelete.filter((t) => !idsVendus.has(t.id))

          if (tiersConserves.length > 0) {
            journal.warn('tarifs retirés chez HelloAsso mais conservés ici (billets vendus)', {
              edition: editionId,
              tarifs: tiersConserves.map((t) => t.name),
            })
          }

          if (tiersSupprimables.length > 0) {
            journal.info('suppression de tarifs obsolètes', {
              tarifs: tiersSupprimables.map((t) => t.name),
            })
            await tx.ticketingTier.deleteMany({
              where: {
                id: { in: tiersSupprimables.map((t) => t.id) },
              },
            })
          }

          // Créer ou mettre à jour les tarifs et leurs customFields
          if (result.tiers && result.tiers.length > 0) {
            for (const tier of result.tiers) {
              const upsertedTier = await tx.ticketingTier.upsert({
                where: {
                  externalTicketingId_helloAssoTierId: {
                    externalTicketingId: config.id,
                    helloAssoTierId: tier.id,
                  },
                },
                create: {
                  externalTicketingId: config.id,
                  helloAssoTierId: tier.id,
                  editionId: editionId,
                  name: tier.name,
                  description: tier.description,
                  price: tier.price,
                  minAmount: tier.minAmount,
                  maxAmount: tier.maxAmount,
                  isActive: tier.isActive,
                },
                update: {
                  name: tier.name,
                  description: tier.description,
                  price: tier.price,
                  minAmount: tier.minAmount,
                  maxAmount: tier.maxAmount,
                  isActive: tier.isActive,
                },
              })

              // Gérer les customFields pour ce tarif
              const tierCustomFieldIds = (tier.customFields || []).map((cf) => cf.id)

              // Supprimer les associations obsolètes pour ce tarif
              if (tierCustomFieldIds.length > 0) {
                // Récupérer les customFields actuellement associés à ce tarif
                const currentAssociations = await tx.ticketingTierCustomFieldAssociation.findMany({
                  where: { tierId: upsertedTier.id },
                  include: { customField: true },
                })

                // Supprimer les associations dont le customField n'existe plus dans HelloAsso
                const associationsToDelete = currentAssociations.filter(
                  (assoc) =>
                    assoc.customField.helloAssoCustomFieldId !== null &&
                    !tierCustomFieldIds.includes(assoc.customField.helloAssoCustomFieldId)
                )

                if (associationsToDelete.length > 0) {
                  await tx.ticketingTierCustomFieldAssociation.deleteMany({
                    where: {
                      id: { in: associationsToDelete.map((a) => a.id) },
                    },
                  })
                }
              } else {
                // Plus aucun champ chez HelloAsso : retirer les siens, pas ceux saisis ici.
                await tx.ticketingTierCustomFieldAssociation.deleteMany({
                  where: {
                    tierId: upsertedTier.id,
                    customField: { helloAssoCustomFieldId: { not: null } },
                  },
                })
              }

              // Créer ou mettre à jour les customFields
              if (tier.customFields && tier.customFields.length > 0) {
                for (const customField of tier.customFields) {
                  // Créer ou mettre à jour le customField
                  const upsertedCustomField = await tx.ticketingTierCustomField.upsert({
                    where: {
                      externalTicketingId_helloAssoCustomFieldId: {
                        externalTicketingId: config.id,
                        helloAssoCustomFieldId: customField.id,
                      },
                    },
                    create: {
                      externalTicketingId: config.id,
                      helloAssoCustomFieldId: customField.id,
                      editionId: editionId,
                      label: customField.label,
                      type: customField.type,
                      isRequired: customField.isRequired,
                      values: customField.values,
                    },
                    update: {
                      label: customField.label,
                      type: customField.type,
                      isRequired: customField.isRequired,
                      values: customField.values,
                    },
                  })

                  // Créer l'association tier-customField si elle n'existe pas déjà
                  await tx.ticketingTierCustomFieldAssociation.upsert({
                    where: {
                      tierId_customFieldId: {
                        tierId: upsertedTier.id,
                        customFieldId: upsertedCustomField.id,
                      },
                    },
                    create: {
                      tierId: upsertedTier.id,
                      customFieldId: upsertedCustomField.id,
                    },
                    update: {},
                  })
                }
              }
            }

            // Nettoyer les custom fields orphelins (non associés à aucun tarif)
            const allCustomFields = await tx.ticketingTierCustomField.findMany({
              where: { externalTicketingId: config.id },
              include: { tiers: true },
            })

            const orphanCustomFields = allCustomFields.filter((cf) => cf.tiers.length === 0)
            if (orphanCustomFields.length > 0) {
              await tx.ticketingTierCustomField.deleteMany({
                where: {
                  id: { in: orphanCustomFields.map((cf) => cf.id) },
                },
              })
            }
          }
        }, DELAI)

        // Sauvegarder les options en BDD
        await prisma.$transaction(async (tx) => {
          // Récupérer les options existantes
          const existingOptions = await tx.ticketingOption.findMany({
            where: { externalTicketingId: config.id },
          })

          const fetchedOptionIds = new Set((result.options || []).map((o) => String(o.id)))

          /*
           * Supprimer les options que HelloAsso ne renvoie plus — sous la MÊME garde que les tarifs.
           *
           * Elle manquait ici, et la cascade d'une option va plus loin que celle d'un tarif : elle
           * emporte les `TicketingOrderItemOption`, c'est-à-dire le relevé de ce que chaque
           * participant a acheté. Une réponse HelloAsso incomplète faisait donc perdre la trace de
           * ventes déjà encaissées — le montant restait, son détail disparaissait.
           */
          const { aSupprimer: optionsToDelete, refus: refusOptions } = decisionSuppression(
            existingOptions,
            fetchedOptionIds,
            { cle: (o) => o.helloAssoOptionId, rienDeRecu: 'aucune option' }
          )
          if (refusOptions) {
            journal.warn('synchronisation partielle des options', {
              edition: editionId,
              raison: refusOptions,
            })
          }
          if (optionsToDelete.length > 0) {
            journal.info('suppression d’options obsolètes', {
              options: optionsToDelete.map((o) => o.name),
            })
            await tx.ticketingOption.deleteMany({
              where: {
                id: { in: optionsToDelete.map((o) => o.id) },
              },
            })
          }

          // Créer ou mettre à jour les options
          if (result.options && result.options.length > 0) {
            for (const option of result.options) {
              await tx.ticketingOption.upsert({
                where: {
                  externalTicketingId_helloAssoOptionId: {
                    externalTicketingId: config.id,
                    helloAssoOptionId: String(option.id),
                  },
                },
                create: {
                  externalTicketingId: config.id,
                  helloAssoOptionId: String(option.id),
                  editionId: editionId,
                  name: option.name,
                  description: option.description,
                  type: option.type,
                  isRequired: option.isRequired,
                  choices: option.choices,
                  price: option.price, // Prix de l'option en centimes
                },
                update: {
                  name: option.name,
                  description: option.description,
                  type: option.type,
                  isRequired: option.isRequired,
                  choices: option.choices,
                  price: option.price, // Prix de l'option en centimes
                },
              })
            }
          }
        }, DELAI)

        // Créer les associations tarif-option
        await prisma.$transaction(async (tx) => {
          // Récupérer tous les tarifs sauvegardés
          const savedTiers = await tx.ticketingTier.findMany({
            where: { externalTicketingId: config.id },
          })

          // Récupérer toutes les options sauvegardées
          const savedOptions = await tx.ticketingOption.findMany({
            where: { externalTicketingId: config.id },
          })

          // Créer un map helloAssoOptionId -> dbOptionId
          const optionIdMap = new Map<string, number>()
          for (const opt of savedOptions) {
            if (opt.helloAssoOptionId) {
              optionIdMap.set(opt.helloAssoOptionId, opt.id)
            }
          }

          const optionsImportees = new Set(optionIdMap.values())

          // Pour chaque tarif HelloAsso avec des options
          for (const haTier of result.tiers || []) {
            // Trouver le tarif sauvegardé correspondant
            const savedTier = savedTiers.find((t) => t.helloAssoTierId === haTier.id)
            if (!savedTier) continue

            // Récupérer les associations existantes pour ce tarif
            const existingAssociations = await tx.ticketingTierOption.findMany({
              where: { tierId: savedTier.id },
            })
            const existingOptionIds = new Set(existingAssociations.map((a) => a.optionId))

            // Supprimer les associations obsolètes
            const expectedOptionIds = new Set<number>()
            for (const haOptionId of haTier.extraOptionIds || []) {
              const dbOptionId = optionIdMap.get(String(haOptionId))
              if (dbOptionId) {
                expectedOptionIds.add(dbOptionId)
              }
            }

            // Une option saisie ici n'est jamais dans la réponse de HelloAsso : son lien reste.
            const associationsToDelete = existingAssociations.filter(
              (a) => optionsImportees.has(a.optionId) && !expectedOptionIds.has(a.optionId)
            )
            if (associationsToDelete.length > 0) {
              await tx.ticketingTierOption.deleteMany({
                where: { id: { in: associationsToDelete.map((a) => a.id) } },
              })
            }

            // Créer les nouvelles associations
            for (const haOptionId of haTier.extraOptionIds || []) {
              const dbOptionId = optionIdMap.get(String(haOptionId))
              if (dbOptionId && !existingOptionIds.has(dbOptionId)) {
                await tx.ticketingTierOption.create({
                  data: {
                    tierId: savedTier.id,
                    optionId: dbOptionId,
                  },
                })
              }
            }
          }
        }, DELAI)

        // Mettre à jour la date de dernière synchronisation
        await prisma.externalTicketing.update({
          where: { id: config.id },
          data: { lastSyncAt: new Date() },
        })

        return result
      } catch (error: unknown) {
        journal.error('échec de la récupération des tarifs', error)

        // L'utilitaire gère déjà les erreurs, on les relance simplement
        throw error
      }
    })
  },
  { operationName: 'POST ticketing helloasso tiers (synchronisation)' }
)
