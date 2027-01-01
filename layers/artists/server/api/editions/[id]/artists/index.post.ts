import { z } from 'zod'

import { coordonneesBancairesRecues } from '#artists/server/utils/coordonnees-bancaires-recues'
import { exigerResponsablesDesignes } from '#artists/server/utils/responsables-designes'
import { exigerCompteDesigne } from '#core/server/utils/compte-tiers'
import { misesAJourDuProfil } from '#core/server/utils/infos-personnelles'
import { generateVolunteerQrCodeToken } from '#core/server/utils/token-generator'
import { schemaAdresseEmail } from '#core/shared/utils/adresse-email'
import { toCents } from '#core/shared/utils/money'
import { useArtistsPorts } from '#server/artists/ports/registry'
import { wrapApiHandler } from '#server/utils/api-helpers'
import { requireAuth } from '#server/utils/auth-utils'
import { createPendingUserAndInvite } from '#server/utils/invitation'
import {
  getEditionWithPermissions,
  canManageArtists,
} from '#server/utils/permissions/edition-permissions'
import { validateEditionId } from '#server/utils/validation-helpers'

// Un montant réel supérieur à son plafond rendrait l'artiste inéditable : le PUT
// rejette cet état sur toute mise à jour, même sans rapport avec les montants.
const maxCoversActual = (max: number | null | undefined, actual: number | null | undefined) =>
  actual == null || max == null || actual <= max

const artistSchema = z
  .object({
    userId: z.number().int().positive().optional(),
    email: schemaAdresseEmail.optional(),
    prenom: z.string().min(1).optional(),
    nom: z.string().min(1).optional(),
    /**
     * Un INSTANT, en ISO. Le client l'ancre au fuseau de l'édition avant de l'envoyer : une heure
     * de convention est une heure de LIEU, et la chaîne « 15:00 » ne dit pas laquelle.
     *
     * `z.coerce.date()` et non `z.string()` : la colonne est un `DateTime` depuis la migration qui
     * l'a convertie, et Prisma refuserait une chaîne.
     */
    arrivalDateTime: z.coerce.date().optional().nullable(),
    departureDateTime: z.coerce.date().optional().nullable(),
    dietaryPreference: z.enum(['NONE', 'VEGETARIAN', 'VEGAN']).default('NONE'),
    allergies: z.string().optional().nullable(),
    allergySeverity: z.enum(['LIGHT', 'MODERATE', 'SEVERE', 'CRITICAL']).optional().nullable(),
    payment: z.number().nonnegative().max(100000).optional().nullable(),
    paymentPaid: z.boolean().optional(),
    reimbursementMax: z.number().nonnegative().max(100000).optional().nullable(),
    reimbursementActual: z.number().nonnegative().max(100000).optional().nullable(),
    reimbursementActualPaid: z.boolean().optional(),
    consumablesMax: z.number().nonnegative().max(100000).optional().nullable(),
    consumablesActual: z.number().nonnegative().max(100000).optional().nullable(),
    consumablesActualPaid: z.boolean().optional(),
    accommodationAutonomous: z.boolean().optional(),
    accommodationType: z.enum(['TENT', 'VEHICLE', 'HOSTED', 'OTHER']).optional().nullable(),
    accommodationTypeOther: z.string().max(500).optional().nullable(),
    accommodationProposal: z.string().optional().nullable(),
    invoiceRequested: z.boolean().optional(),
    invoiceProvided: z.boolean().optional(),
    feeRequested: z.boolean().optional(),
    feeProvided: z.boolean().optional(),
    // Normalisées par `coordonneesBancairesRecues` : le plafond porte sur la saisie BRUTE,
    // espaces de recopie compris.
    iban: z.string().max(60).optional().nullable(),
    bic: z.string().max(60).optional().nullable(),
    pickupRequired: z.boolean().optional(),
    pickupLocation: z.string().optional().nullable(),
    pickupResponsibleId: z.number().int().positive().optional().nullable(),
    dropoffRequired: z.boolean().optional(),
    dropoffLocation: z.string().optional().nullable(),
    dropoffResponsibleId: z.number().int().positive().optional().nullable(),
    // Leur adresse exacte, quand la personne vient d'être cherchée par elle.
    pickupResponsibleEmail: z.string().trim().max(191).optional().nullable(),
    dropoffResponsibleEmail: z.string().trim().max(191).optional().nullable(),
  })
  .refine((data) => maxCoversActual(data.reimbursementMax, data.reimbursementActual), {
    message: 'Le remboursement réel ne peut pas dépasser le maximum autorisé',
  })
  .refine((data) => maxCoversActual(data.consumablesMax, data.consumablesActual), {
    message: 'Le remboursement réel des consommables ne peut pas dépasser le maximum autorisé',
  })

export default wrapApiHandler(
  async (event) => {
    const user = requireAuth(event)
    const editionId = validateEditionId(event)

    // Vérifier les permissions
    const edition = await getEditionWithPermissions(editionId, {
      userId: user.id,
    })

    if (!edition) {
      throw createError({
        status: 404,
        message: 'Édition non trouvée',
      })
    }

    if (!canManageArtists(edition, user)) {
      throw createError({
        status: 403,
        message: "Vous n'êtes pas autorisé à gérer les artistes de cette édition",
      })
    }

    // Le plafond d'artistes de l'hôte, s'il en a un (Flowvent : la formule du propriétaire). Avant
    // toute création, pour ne pas laisser de compte invité orphelin.
    await useArtistsPorts().quotas?.verifierAjoutArtiste(editionId, user.id)

    const body = await readBody(event)
    const validatedData = artistSchema.parse(body)

    let targetUserId = validatedData.userId

    if (targetUserId) {
      await exigerCompteDesigne({
        editionId,
        auteurId: user.id,
        userId: targetUserId,
        adresse: validatedData.email,
      })
    }
    await exigerResponsablesDesignes({ editionId, auteurId: user.id, recu: validatedData })

    // Si pas d'userId fourni, créer un nouvel utilisateur
    if (!targetUserId) {
      const missing: string[] = []
      if (!validatedData.email) missing.push('email')
      if (!validatedData.prenom) missing.push('prénom')
      if (!validatedData.nom) missing.push('nom')
      if (missing.length > 0) {
        throw createError({
          status: 400,
          message: `Champs requis manquants pour créer un nouvel utilisateur : ${missing.join(', ')}`,
        })
      }

      // Vérifier si l'utilisateur existe déjà
      const existingUser = await prisma.user.findUnique({
        where: { email: validatedData.email },
      })

      if (existingUser) {
        targetUserId = existingUser.id
      } else {
        // Créer un compte « en attente » + envoyer l'email d'invitation (lien
        // d'activation où l'artiste choisit son mot de passe).
        const eventRecord = await prisma.event.findUnique({
          where: { id: editionId },
          select: { name: true },
        })
        const { user: newUser } = await createPendingUserAndInvite({
          email: validatedData.email!,
          prenom: validatedData.prenom!,
          nom: validatedData.nom!,
          role: 'artist',
          eventName: eventRecord?.name || '',
          event,
        })
        targetUserId = newUser.id
      }
    }

    // Vérifier si l'artiste n'est pas déjà dans l'édition
    const existingArtist = await prisma.editionArtist.findUnique({
      where: {
        editionId_userId: {
          editionId,
          userId: targetUserId,
        },
      },
    })

    if (existingArtist) {
      throw createError({
        status: 400,
        message: 'Cet utilisateur est déjà artiste pour cette édition',
      })
    }

    // Générer un token unique
    let qrCodeToken = generateVolunteerQrCodeToken()
    let isUnique = false
    let attempts = 0
    const maxAttempts = 10

    while (!isUnique && attempts < maxAttempts) {
      const existingToken = await prisma.editionArtist.findUnique({
        where: { qrCodeToken },
      })

      if (!existingToken) {
        isUnique = true
      } else {
        qrCodeToken = generateVolunteerQrCodeToken()
        attempts++
      }
    }

    if (!isUnique) {
      throw createError({
        status: 500,
        message: 'Impossible de générer un token unique',
      })
    }

    // Régime et allergies vont au profil, qui fait foi. C'est un organisateur qui remplit :
    // il complète ce qui manque et ne réécrit pas le profil de l'artiste.
    const profilArtiste = await prisma.user.findUnique({
      where: { id: targetUserId },
      select: { dietaryPreference: true, allergies: true, allergySeverity: true },
    })
    const majProfil = misesAJourDuProfil(profilArtiste as never, validatedData as never, {
      estLInteresse: false,
    })
    if (Object.keys(majProfil).length) {
      await prisma.user.update({ where: { id: targetUserId }, data: majProfil as never })
    }

    // Créer l'artiste
    const artist = await prisma.editionArtist.create({
      data: {
        editionId,
        userId: targetUserId,
        qrCodeToken,
        arrivalDateTime: validatedData.arrivalDateTime,
        departureDateTime: validatedData.departureDateTime,
        // Régime et allergies ne sont plus écrits sur la fiche : ils vivent sur le profil.
        // L'API parle en unité courante, la base en centimes entiers : la frontière est ici.
        payment: toCents(validatedData.payment),
        paymentPaid: validatedData.paymentPaid ?? false,
        reimbursementMax: toCents(validatedData.reimbursementMax),
        reimbursementActual: toCents(validatedData.reimbursementActual),
        reimbursementActualPaid: validatedData.reimbursementActualPaid ?? false,
        consumablesMax: toCents(validatedData.consumablesMax),
        consumablesActual: toCents(validatedData.consumablesActual),
        consumablesActualPaid: validatedData.consumablesActualPaid ?? false,
        accommodationAutonomous: validatedData.accommodationAutonomous ?? false,
        accommodationType: validatedData.accommodationType,
        accommodationTypeOther: validatedData.accommodationTypeOther,
        accommodationProposal: validatedData.accommodationProposal,
        invoiceRequested: validatedData.invoiceRequested ?? false,
        invoiceProvided: validatedData.invoiceProvided ?? false,
        feeRequested: validatedData.feeRequested ?? false,
        feeProvided: validatedData.feeProvided ?? false,
        pickupRequired: validatedData.pickupRequired ?? false,
        pickupLocation: validatedData.pickupLocation,
        pickupResponsibleId: validatedData.pickupResponsibleId,
        dropoffRequired: validatedData.dropoffRequired ?? false,
        dropoffLocation: validatedData.dropoffLocation,
        dropoffResponsibleId: validatedData.dropoffResponsibleId,
        // Les coordonnées bancaires, normalisées. À la création, un champ absent vaut l'absence
        // de coordonnées — il n'y a rien à préserver.
        ...coordonneesBancairesRecues(validatedData),
      },
      include: {
        user: {
          select: {
            id: true,
            email: true,
            prenom: true,
            nom: true,
            phone: true,
          },
        },
        shows: true,
      },
    })
    useArtistsPorts().quotas?.signalerAjoutArtiste(editionId, user.id)

    return createSuccessResponse({ artist })
  },
  { operationName: 'CreateArtist' }
)
