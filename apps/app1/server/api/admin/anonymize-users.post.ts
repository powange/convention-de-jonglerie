import bcrypt from 'bcryptjs'

import { anonymiserReponses, textesDe } from '#server/utils/anonymisation-billetterie'
import { wrapApiHandler, createSuccessResponse } from '#server/utils/api-helpers'
import { getEmailHash } from '#server/utils/email-hash'
import { Prisma } from '#server/utils/prisma'

export default wrapApiHandler(
  async (event) => {
    // Protection : bloqué en production réelle (NUXT_ENV absent)
    // Autorisé en dev (pas de NUXT_ENV) et release/staging (NUXT_ENV='release'/'staging')
    const nuxtEnv = process.env.NUXT_ENV
    if (process.env.NODE_ENV === 'production' && !nuxtEnv) {
      throw createError({
        status: 403,
        message: "L'anonymisation n'est pas disponible en production",
      })
    }

    // Vérifier les permissions super admin
    const adminUser = await requireGlobalAdminWithDbCheck(event)

    // Préparer le hash bcrypt commun une seule fois
    const commonPasswordHash = await bcrypt.hash('password123', 10)

    // Transaction atomique
    const result = await prisma.$transaction(
      async (tx) => {
        // 1. Récupérer tous les utilisateurs NON super-admin
        const usersToAnonymize = await tx.user.findMany({
          where: { isGlobalAdmin: false },
          select: { id: true },
        })
        const userIds = usersToAnonymize.map((u) => u.id)

        // 2. Anonymiser les utilisateurs (boucle nécessaire : contraintes @unique sur email/pseudo)
        for (let i = 0; i < userIds.length; i++) {
          const idx = i + 1
          const fakeEmail = `user_${idx}@example.com`

          await tx.user.update({
            where: { id: userIds[i] },
            data: {
              email: fakeEmail,
              emailHash: getEmailHash(fakeEmail),
              pseudo: `Utilisateur_${idx}`,
              nom: `Nom_${idx}`,
              prenom: `Prenom_${idx}`,
              password: commonPasswordHash,
              phone: null,
              pendingEmail: null,
              profilePicture: null,
              // Informations personnelles portées par le profil depuis leur ajout. Les omettre
              // aurait laissé des allergies et un contact d'urgence en clair sur un compte
              // par ailleurs anonymisé.
              allergies: null,
              allergySeverity: null,
              emergencyContactName: null,
              emergencyContactPhone: null,
            },
          })
        }

        // 3. Anonymiser les candidatures bénévoles (updateMany : pas de contrainte unique)
        const volunteerResult = await tx.editionVolunteerApplication.updateMany({
          where: { userId: { in: userIds } },
          data: {
            userSnapshotPhone: null,
            motivation: 'Motivation anonymisée',
            petsDetails: null,
            minorsDetails: null,
            vehicleDetails: null,
            companionName: null,
            avoidList: null,
            skills: null,
            experienceDetails: null,
            // Régime, allergies et contact d'urgence ne vivent plus sur la candidature : ils
            // sont effacés sur le profil, plus haut.
          },
        })

        // 4. Anonymiser les candidatures artistes (boucle pour artistName distinct)
        const showApplications = await tx.showApplication.findMany({
          where: { userId: { in: userIds } },
          select: { id: true },
        })

        for (const [i, candidature] of showApplications.entries()) {
          await tx.showApplication.update({
            where: { id: candidature.id },
            data: {
              artistName: `Artiste_${i + 1}`,
              artistBio: null,
              portfolioUrl: null,
              videoUrl: null,
              socialLinks: null,
              showDescription: 'Description anonymisée',
              technicalNeeds: null,
              stageSetup: null,
              accommodationNotes: null,
              departureCity: null,
            },
          })
        }

        // Nullifier le champ JSON additionalPerformers via raw SQL
        if (showApplications.length > 0) {
          const ids = showApplications.map((s) => s.id)
          await tx.$executeRaw`UPDATE ShowApplication SET additionalPerformers = NULL WHERE id IN (${Prisma.join(ids)})`
        }

        // 5. Acheteurs et participants : leurs noms ne dépendent d'aucun compte. Les valeurs sont
        // numérotées, pour que deux commandes ne se confondent pas.
        const ticketingOrdersAnonymized = await tx.$executeRaw`
          UPDATE TicketingOrder SET
            payerFirstName = CONCAT('Prenom_', id),
            payerLastName = CONCAT('Acheteur_', id),
            payerEmail = CONCAT('acheteur_', id, '@example.com'),
            checkNumber = NULL`
        const ticketingItemsAnonymized = await tx.$executeRaw`
          UPDATE TicketingOrderItem SET
            firstName = IF(firstName IS NULL, NULL, CONCAT('Prenom_', id)),
            lastName = IF(lastName IS NULL, NULL, CONCAT('Participant_', id)),
            email = IF(email IS NULL, NULL, CONCAT('participant_', id, '@example.com'))`

        // Leurs réponses libres peuvent contenir un nom, un téléphone, une allergie.
        const champs = await tx.ticketingTierCustomField.findMany({
          select: { editionId: true, values: true },
        })
        const choixParEdition = new Map<number, Set<string>>()
        for (const { editionId, values } of champs) {
          const choix = choixParEdition.get(editionId) ?? new Set<string>()
          for (const texte of textesDe(values)) choix.add(texte)
          choixParEdition.set(editionId, choix)
        }
        const billets = await tx.ticketingOrderItem.findMany({
          where: { customFields: { not: Prisma.DbNull } },
          select: { id: true, customFields: true, order: { select: { editionId: true } } },
        })
        for (const { id, customFields, order } of billets) {
          const reponses = anonymiserReponses(
            customFields,
            choixParEdition.get(order.editionId) ?? new Set()
          )
          await tx.ticketingOrderItem.update({
            where: { id },
            data: {
              customFields: reponses ? (reponses as Prisma.InputJsonValue) : Prisma.DbNull,
            },
          })
        }

        // 6. Les coordonnées laissées hors du compte
        await tx.coffeeDonation.updateMany({ data: { email: null, customerName: null } })
        await tx.feedback.updateMany({ data: { email: null, name: null } })
        await tx.carpoolOffer.updateMany({ data: { phoneNumber: null } })
        await tx.carpoolRequest.updateMany({ data: { phoneNumber: null } })
        await tx.$executeRaw`
          UPDATE TreasuryPayee SET
            label = CONCAT('Beneficiaire_', id), iban = NULL, bic = NULL, notes = NULL`

        return {
          usersAnonymized: userIds.length,
          volunteerApplicationsAnonymized: volunteerResult.count,
          showApplicationsAnonymized: showApplications.length,
          ticketingOrdersAnonymized,
          ticketingItemsAnonymized,
        }
      },
      { timeout: 120_000 }
    )

    console.log(
      `[ADMIN] Anonymisation exécutée par ${adminUser.pseudo} (${adminUser.email}): ` +
        `${result.usersAnonymized} users, ${result.volunteerApplicationsAnonymized} volunteer apps, ` +
        `${result.showApplicationsAnonymized} show apps, ` +
        `${result.ticketingOrdersAnonymized} orders, ${result.ticketingItemsAnonymized} order items`
    )

    return createSuccessResponse(result, 'Anonymisation terminée avec succès')
  },
  { operationName: 'AnonymizeUsers' }
)
