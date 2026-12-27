import { z } from 'zod'

import { apresLaReponse } from '#core/server/utils/apres-la-reponse'
import { schemaAdresseEmail } from '#core/shared/utils/adresse-email'
import { isHttpError } from '#server/types/api'
import { requireAuth } from '#server/utils/auth-utils'
import { updateUserInfo } from '#server/utils/editions/ticketing/user-info-update'
import { canAccessEditionDataOrAccessControl } from '#server/utils/permissions/edition-permissions'
import { billetAnnule } from '#server/utils/ticketing/billets-qui-comptent'
import { journaliserMouvementDEntree } from '#server/utils/ticketing/journal-des-entrees'
import { departagerLesEntrees } from '#server/utils/ticketing/mouvement-de-validation'
import {
  annoncerArriveesDArtistes,
  annoncerArriveesDeBenevoles,
} from '#ticketing/server/utils/ticketing/annoncer-les-arrivees'

const bodySchema = z.object({
  participantIds: z.array(z.number()).min(1),
  type: z.enum(['ticket', 'volunteer', 'artist', 'organizer']).optional().default('ticket'),
  paymentMethod: z.enum(['cash', 'card', 'check']).nullable().optional(),
  checkNumber: z.string().optional(),
  userInfo: z
    .object({
      firstName: z.string().nullable().optional(),
      lastName: z.string().nullable().optional(),
      email: schemaAdresseEmail.nullable().optional(),
      phone: z.string().nullable().optional(),
    })
    .optional(),
})

export default wrapApiHandler(
  async (event) => {
    const user = requireAuth(event)

    const editionId = validateEditionId(event)

    // Vérifier les permissions (gestionnaires OU bénévoles en créneau actif de contrôle d'accès)
    const allowed = await canAccessEditionDataOrAccessControl(editionId, user.id, event)
    if (!allowed)
      throw createError({
        status: 403,
        message:
          "Droits insuffisants pour accéder à cette fonctionnalité - vous devez être gestionnaire ou en créneau actif de contrôle d'accès",
      })

    const body = bodySchema.parse(await readBody(event))

    /**
     * L'instant de CETTE validation, fabriqué une fois et écrit tel quel dans les quatre branches.
     *
     * C'est la signature de l'appel : relues après la mise à jour, les lignes qui portent cet
     * horodatage et cet auteur sont exactement celles qu'il a fait passer. Un `new Date()` posé
     * dans chaque `data` aurait rendu ce départage impossible.
     */
    const horodatage = new Date()

    try {
      if (body.type === 'volunteer') {
        // Valider les bénévoles
        const updateData: {
          entryValidated: boolean
          entryValidatedAt: Date
          entryValidatedBy: number
          userSnapshotPhone?: string | null
        } = {
          entryValidated: true,
          entryValidatedAt: horodatage,
          entryValidatedBy: user.id,
        }

        // Mettre à jour le téléphone snapshot si fourni
        if (body.userInfo?.phone !== undefined) {
          updateData.userSnapshotPhone = body.userInfo.phone
        }

        // La portée, sans condition sur l'état : elle sert au `where` de la mise à jour (auquel
        // on ajoute `entryValidated: false`, qui rend le double scan atomique) ET à la relecture
        // qui départage ensuite ce qu'on a validé de ce qu'un autre avait déjà validé.
        const porteeVolunteer = {
          id: {
            in: body.participantIds,
          },
          eventId: editionId,
          status: 'ACCEPTED' as const,
        }

        const result = await prisma.editionVolunteerApplication.updateMany({
          where: { ...porteeVolunteer, entryValidated: false },
          data: updateData,
        })

        // Mettre à jour les informations utilisateur si fournies
        if (body.userInfo && Object.keys(body.userInfo).length > 0) {
          // Récupérer les applications pour obtenir les userIds
          const applications = await prisma.editionVolunteerApplication.findMany({
            where: {
              id: {
                in: body.participantIds,
              },
              eventId: editionId,
            },
            select: {
              userId: true,
            },
          })

          const userIds = applications.map((app) => app.userId)

          // Mettre à jour les informations utilisateur
          await updateUserInfo(editionId, userIds, body.userInfo)
        }

        // Notifier via SSE uniquement si de nouvelles validations ont été effectuées
        if (result.count > 0) {
          try {
            const { broadcastToEditionSSE } = await import('#server/utils/sse-manager')
            for (const participantId of body.participantIds) {
              broadcastToEditionSSE(editionId, {
                type: 'entry-validated',
                editionId,
                participantType: 'volunteer',
                participantId,
              })
            }
            // Notifier aussi que les stats ont changé
            broadcastToEditionSSE(editionId, {
              type: 'stats-updated',
              editionId,
            })
          } catch (sseError) {
            console.error('[SSE] Failed to notify SSE clients:', sseError)
          }
        } // fin if (result.count > 0)

        const constat = await departagerLesEntrees({
          lignes: await prisma.editionVolunteerApplication.findMany({
            where: porteeVolunteer,
            select: {
              id: true,
              entryValidated: true,
              entryValidatedAt: true,
              entryValidatedBy: true,
            },
          }),
          horodatage,
          actorId: user.id,
        })

        await journaliserMouvementDEntree({
          editionId,
          type: 'volunteer',
          participantIds: constat.validees,
          mouvement: 'VALIDATED',
          actorId: user.id,
        })

        // Le guichet n'attend pas ces envois : la file avance dès l'entrée enregistrée.
        if (constat.validees.length > 0) {
          apresLaReponse(
            event,
            () => annoncerArriveesDeBenevoles(editionId, constat.validees),
            'arrivées au guichet'
          )
        }

        return createSuccessResponse({
          validated: result.count,
          type: 'volunteer',
          alreadyValidated: constat.dejaValidees,
        })
      } else if (body.type === 'artist') {
        // Valider les artistes
        // La portée, sans condition sur l'état : elle sert au `where` de la mise à jour (auquel
        // on ajoute `entryValidated: false`, qui rend le double scan atomique) ET à la relecture
        // qui départage ensuite ce qu'on a validé de ce qu'un autre avait déjà validé.
        const porteeArtist = {
          id: {
            in: body.participantIds,
          },
          editionId: editionId,
        }

        const result = await prisma.editionArtist.updateMany({
          where: { ...porteeArtist, entryValidated: false },
          data: {
            entryValidated: true,
            entryValidatedAt: horodatage,
            entryValidatedBy: user.id,
          },
        })

        // Mettre à jour les informations utilisateur si fournies
        if (body.userInfo && Object.keys(body.userInfo).length > 0) {
          // Récupérer les artistes pour obtenir leurs userIds
          const artists = await prisma.editionArtist.findMany({
            where: {
              id: {
                in: body.participantIds,
              },
              editionId: editionId,
            },
            select: {
              userId: true,
            },
          })

          const userIds = artists.map((artist) => artist.userId)

          // Mettre à jour les informations utilisateur
          await updateUserInfo(editionId, userIds, body.userInfo)
        }

        // Notifier via SSE uniquement si de nouvelles validations ont été effectuées
        if (result.count > 0) {
          try {
            const { broadcastToEditionSSE } = await import('#server/utils/sse-manager')
            for (const participantId of body.participantIds) {
              broadcastToEditionSSE(editionId, {
                type: 'entry-validated',
                editionId,
                participantType: 'artist',
                participantId,
              })
            }
            // Notifier aussi que les stats ont changé
            broadcastToEditionSSE(editionId, {
              type: 'stats-updated',
              editionId,
            })
          } catch (sseError) {
            console.error('[SSE] Failed to notify SSE clients:', sseError)
          }
        } // fin if (result.count > 0)

        const constat = await departagerLesEntrees({
          lignes: await prisma.editionArtist.findMany({
            where: porteeArtist,
            select: {
              id: true,
              entryValidated: true,
              entryValidatedAt: true,
              entryValidatedBy: true,
            },
          }),
          horodatage,
          actorId: user.id,
        })

        await journaliserMouvementDEntree({
          editionId,
          type: 'artist',
          participantIds: constat.validees,
          mouvement: 'VALIDATED',
          actorId: user.id,
        })

        // Le guichet n'attend pas ces envois : la file avance dès l'entrée enregistrée.
        if (constat.validees.length > 0) {
          apresLaReponse(
            event,
            () => annoncerArriveesDArtistes(editionId, constat.validees),
            'arrivées au guichet'
          )
        }

        return createSuccessResponse({
          validated: result.count,
          type: 'artist',
          alreadyValidated: constat.dejaValidees,
        })
      } else if (body.type === 'organizer') {
        // Valider les organisateurs
        // Les participantIds sont les IDs des EditionOrganizer
        // La portée, sans condition sur l'état : elle sert au `where` de la mise à jour (auquel
        // on ajoute `entryValidated: false`, qui rend le double scan atomique) ET à la relecture
        // qui départage ensuite ce qu'on a validé de ce qu'un autre avait déjà validé.
        const porteeOrganizer = {
          id: {
            in: body.participantIds,
          },
          editionId: editionId,
        }

        const result = await prisma.editionOrganizer.updateMany({
          where: { ...porteeOrganizer, entryValidated: false },
          data: {
            entryValidated: true,
            entryValidatedAt: horodatage,
            entryValidatedBy: user.id,
          },
        })

        // Mettre à jour les informations utilisateur si fournies
        if (body.userInfo && Object.keys(body.userInfo).length > 0) {
          // Récupérer les organisateurs pour obtenir leurs userIds
          const editionOrganizers = await prisma.editionOrganizer.findMany({
            where: {
              id: {
                in: body.participantIds,
              },
              editionId: editionId,
            },
            include: {
              organizer: {
                select: {
                  userId: true,
                },
              },
            },
          })

          const userIds = editionOrganizers.map((eo) => eo.organizer.userId)

          // Mettre à jour les informations utilisateur
          await updateUserInfo(editionId, userIds, body.userInfo)
        }

        // Notifier via SSE uniquement si de nouvelles validations ont été effectuées
        if (result.count > 0) {
          try {
            const { broadcastToEditionSSE } = await import('#server/utils/sse-manager')
            for (const participantId of body.participantIds) {
              broadcastToEditionSSE(editionId, {
                type: 'entry-validated',
                editionId,
                participantType: 'organizer',
                participantId,
              })
            }
            // Notifier aussi que les stats ont changé
            broadcastToEditionSSE(editionId, {
              type: 'stats-updated',
              editionId,
            })
          } catch (sseError) {
            console.error('[SSE] Failed to notify SSE clients:', sseError)
          }
        } // fin if (result.count > 0)

        const constat = await departagerLesEntrees({
          lignes: await prisma.editionOrganizer.findMany({
            where: porteeOrganizer,
            select: {
              id: true,
              entryValidated: true,
              entryValidatedAt: true,
              entryValidatedBy: true,
            },
          }),
          horodatage,
          actorId: user.id,
        })

        await journaliserMouvementDEntree({
          editionId,
          type: 'organizer',
          participantIds: constat.validees,
          mouvement: 'VALIDATED',
          actorId: user.id,
        })

        return createSuccessResponse({
          validated: result.count,
          type: 'organizer',
          alreadyValidated: constat.dejaValidees,
        })
      } else {
        // Les billets qui ne donnent plus droit d'entrée.
        //
        // Cette garde visait `state: 'Refunded'` — une valeur qu'AUCUNE ligne ne porte : l'état
        // d'annulation réellement écrit est `Canceled`. Quatre billets annulés de la production
        // avaient donc un code QR valide, une commande `Processed`, et se validaient comme des
        // billets ordinaires. Le vocabulaire vit désormais dans `billets-qui-comptent.ts`, où il
        // est relevé sur les données plutôt que supposé.
        const billetsAnnules = await prisma.ticketingOrderItem.findMany({
          where: {
            id: { in: body.participantIds },
            order: { editionId: editionId },
            ...billetAnnule(),
          },
          select: { id: true },
        })

        if (billetsAnnules.length > 0) {
          throw createError({
            status: 400,
            message:
              billetsAnnules.length === body.participantIds.length
                ? "Ce billet a été annulé et ne donne plus droit d'entrée"
                : `${billetsAnnules.length} billet(s) annulé(s) ne donnent plus droit d'entrée`,
          })
        }

        // Valider les billets en utilisant l'ID de OrderItem
        // La portée, sans condition sur l'état : elle sert au `where` de la mise à jour (auquel
        // on ajoute `entryValidated: false`, qui rend le double scan atomique) ET à la relecture
        // qui départage ensuite ce qu'on a validé de ce qu'un autre avait déjà validé.
        const porteeTicket = {
          id: {
            in: body.participantIds,
          },
          order: {
            editionId: editionId,
          },
        }

        const result = await prisma.ticketingOrderItem.updateMany({
          where: { ...porteeTicket, entryValidated: false },
          data: {
            entryValidated: true,
            entryValidatedAt: horodatage,
            entryValidatedBy: user.id,
          },
        })

        /*
         * Si le paiement est confirmé, solder la commande et ses lignes.
         *
         * ## ⚠️ LES TROIS REQUÊTES DE CE BLOC ÉTAIENT HORS DE L'ÉDITION
         *
         * La validation, juste au-dessus, est bornée par `porteeTicket` — qui porte
         * `order: { editionId }`. Ce bloc-ci, lui, travaillait sur `body.participantIds` **nus** :
         * la relecture des lignes, la mise à jour des commandes et celle des lignes.
         *
         * Un bénévole en créneau de contrôle d'accès sur l'édition A pouvait donc, avec des
         * identifiants de billets de l'édition B et un `paymentMethod`, marquer **payées** des
         * commandes en attente de B. La réponse annonçait `validated: 0` — la validation, elle,
         * était bien refusée — mais l'écriture avait eu lieu. Un encaissement fantôme sur une
         * édition qu'on n'administre pas, invisible dans la réponse.
         *
         * Les trois requêtes reprennent donc la MÊME borne que la validation. `porteeTicket` est
         * réutilisé tel quel pour les lignes ; les commandes portent `editionId` en direct.
         */
        if (body.paymentMethod) {
          // Les lignes concernées, pour en déduire les commandes — bornées à l'édition.
          const validatedItems = await prisma.ticketingOrderItem.findMany({
            where: porteeTicket,
            select: {
              orderId: true,
              state: true,
            },
          })

          // Extraire les IDs uniques des commandes
          const orderIds = [...new Set(validatedItems.map((item) => item.orderId))]

          // Transaction atomique pour mettre à jour commandes et items ensemble
          await prisma.$transaction([
            prisma.ticketingOrder.updateMany({
              where: {
                id: {
                  in: orderIds,
                },
                // ⚠️ Ceinture ET bretelles : `orderIds` ne vient déjà plus que de l'édition, mais
                // le `where` de l'écriture la redit. Une relecture future qui élargirait la
                // requête ci-dessus ne rouvrirait pas la brèche pour autant.
                editionId: editionId,
                status: 'Pending',
              },
              data: {
                status: 'Onsite',
                paymentMethod: body.paymentMethod,
                checkNumber: body.paymentMethod === 'check' ? body.checkNumber : null,
              },
            }),
            prisma.ticketingOrderItem.updateMany({
              where: {
                ...porteeTicket,
                state: 'Pending',
              },
              data: {
                state: 'Processed',
              },
            }),
          ])
        }

        // Notifier via SSE uniquement si de nouvelles validations ont été effectuées
        if (result.count > 0) {
          try {
            const { broadcastToEditionSSE } = await import('#server/utils/sse-manager')
            for (const participantId of body.participantIds) {
              broadcastToEditionSSE(editionId, {
                type: 'entry-validated',
                editionId,
                participantType: 'ticket',
                participantId,
              })
            }
            // Notifier aussi que les stats ont changé
            broadcastToEditionSSE(editionId, {
              type: 'stats-updated',
              editionId,
            })
          } catch (sseError) {
            console.error('[SSE] Failed to notify SSE clients:', sseError)
          }
        } // fin if (result.count > 0)

        const constat = await departagerLesEntrees({
          lignes: await prisma.ticketingOrderItem.findMany({
            where: porteeTicket,
            select: {
              id: true,
              entryValidated: true,
              entryValidatedAt: true,
              entryValidatedBy: true,
            },
          }),
          horodatage,
          actorId: user.id,
        })

        await journaliserMouvementDEntree({
          editionId,
          type: 'ticket',
          participantIds: constat.validees,
          mouvement: 'VALIDATED',
          actorId: user.id,
        })

        return createSuccessResponse({
          validated: result.count,
          type: 'ticket',
          alreadyValidated: constat.dejaValidees,
        })
      }
    } catch (error: unknown) {
      /*
       * Un refus DÉJÀ ÉCRIT reste lisible — constat D6. Sans ce relais, ce `catch` réécrit en
       * 500 générique les 4xx levés dans le `try`, y compris par les fonctions qu'il appelle :
       * au comptoir, « Erreur lors de la validation » remplace « Ce billet a été remboursé », et
       * la différence est entre comprendre et appeler quelqu'un.
       */
      if (isHttpError(error)) throw error
      console.error('Database validate entry error:', error)
      throw createError({
        status: 500,
        message: 'Erreur lors de la validation des entrées',
      })
    }
  },
  { operationName: 'POST ticketing validate-entry' }
)
