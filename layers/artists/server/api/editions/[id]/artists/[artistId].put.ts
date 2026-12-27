import { z } from 'zod'

import type { Identite } from '#core/server/utils/compte-tiers'

import { coordonneesBancairesRecues } from '#artists/server/utils/coordonnees-bancaires-recues'
import { remiseDeLaFacture } from '#artists/server/utils/remise-de-la-facture'
import { exigerResponsablesDesignes } from '#artists/server/utils/responsables-designes'
import { oublierSessionDuCompte } from '#auth/server/utils/cache-session'
import {
  comptesCorrigeables,
  exigerCompteDesigne,
  identiteAEcrire,
  selectionTitulaire,
} from '#core/server/utils/compte-tiers'
import { misesAJourDuProfil } from '#core/server/utils/infos-personnelles'
import { schemaAdresseEmail } from '#core/shared/utils/adresse-email'
import { toCents } from '#core/shared/utils/money'
import { wrapApiHandler } from '#server/utils/api-helpers'
import { requireAuth } from '#server/utils/auth-utils'
import {
  getEditionWithPermissions,
  canManageArtists,
} from '#server/utils/permissions/edition-permissions'
import { buildUpdateData } from '#server/utils/prisma-helpers'
import { deplacerJustificatif, supprimerJustificatif } from '#server/utils/treasury-receipt-files'
import { validateEditionId, validateResourceId } from '#server/utils/validation-helpers'

const updateArtistSchema = z.object({
  /**
   * Un INSTANT, en ISO. Le client l'ancre au fuseau de l'édition avant de l'envoyer : une heure
   * de convention est une heure de LIEU, et la chaîne « 15:00 » ne dit pas laquelle.
   *
   * `z.coerce.date()` et non `z.string()` : la colonne est un `DateTime` depuis la migration qui
   * l'a convertie, et Prisma refuserait une chaîne.
   */
  arrivalDateTime: z.coerce.date().optional().nullable(),
  departureDateTime: z.coerce.date().optional().nullable(),
  dietaryPreference: z.enum(['NONE', 'VEGETARIAN', 'VEGAN']).optional(),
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
  /**
   * Les justificatifs : billet de train, facture d'essence, ticket de courses.
   *
   * ⚠️ EXCLUS DE `buildUpdateData` PLUS BAS, et écrits à la main après déplacement. Recopiés tels
   * quels, ils garderaient l'URL TEMPORAIRE en base — le fichier serait purgé et le justificatif
   * perdu — et surtout ils contourneraient la garde qui vérifie que l'URL désigne bien le dossier
   * de cette édition, et le domaine « artists » et non celui de la trésorerie.
   */
  reimbursementReceiptUrl: z.string().max(500).optional().nullable(),
  consumablesReceiptUrl: z.string().max(500).optional().nullable(),
  invoiceUrl: z.string().max(500).optional().nullable(),
  /**
   * Les coordonnées bancaires, pour virer le cachet et les défraiements.
   *
   * ⚠️ EXCLUES DE `buildUpdateData` COMME LES JUSTIFICATIFS, et pour une raison du même ordre :
   * recopiées telles quelles, elles arriveraient en base avec les espaces de recopie, et deux
   * saisies du même compte ne se compareraient plus. `coordonneesBancairesRecues` les normalise.
   *
   * 📍 Le plafond est généreux (60) parce qu'il porte sur la saisie BRUTE, espaces compris ; c'est
   * après normalisation que la longueur de la colonne est vérifiée.
   */
  iban: z.string().max(60).optional().nullable(),
  bic: z.string().max(60).optional().nullable(),
  accommodationAutonomous: z.boolean().optional(),
  accommodationType: z.enum(['TENT', 'VEHICLE', 'HOSTED', 'OTHER']).optional().nullable(),
  accommodationTypeOther: z.string().max(500).optional().nullable(),
  accommodationProposal: z.string().optional().nullable(),
  invoiceRequested: z.boolean().optional(),
  invoiceProvided: z.boolean().optional(),
  feeRequested: z.boolean().optional(),
  feeProvided: z.boolean().optional(),
  pickupRequired: z.boolean().optional(),
  pickupLocation: z.string().optional().nullable(),
  pickupResponsibleId: z.number().int().positive().optional().nullable(),
  dropoffRequired: z.boolean().optional(),
  dropoffLocation: z.string().optional().nullable(),
  dropoffResponsibleId: z.number().int().positive().optional().nullable(),
  // Leur adresse exacte, quand la personne vient d'être cherchée par elle.
  pickupResponsibleEmail: z.string().trim().max(191).optional().nullable(),
  dropoffResponsibleEmail: z.string().trim().max(191).optional().nullable(),
  // Champs utilisateur (modifiables uniquement si authProvider = MANUAL)
  userEmail: schemaAdresseEmail.optional(),
  userPrenom: z.string().min(1).optional(),
  userNom: z.string().min(1).optional(),
  userPhone: z.string().optional().nullable(),
  // Relier l'artiste à un utilisateur existant (remplace l'utilisateur MANUAL)
  switchToUserId: z.number().int().positive().optional(),
  /** L'adresse exacte par laquelle cet utilisateur a été trouvé. */
  switchToUserEmail: z.string().trim().max(191).optional(),
})

// Vérification croisée d'un couple max/réel en fusionnant le payload et la valeur en base.
// Couvre aussi le cas où les deux montants sont fournis, d'où l'absence de .refine() zod :
// une seule violation métier, un seul format d'erreur.
// undefined = non fourni (garder la valeur existante), null = effacement explicite
function assertMaxCoversActual(
  payload: { max: number | null | undefined; actual: number | null | undefined },
  existing: { max: unknown; actual: unknown },
  messages: { exceeds: string; maxRemoved: string }
) {
  // Les deux côtés sont désormais en centimes entiers : la conversion a lieu avant l'appel.
  const toNumber = (value: unknown) => (value == null ? null : Number(value))
  const effectiveMax = payload.max !== undefined ? payload.max : toNumber(existing.max)
  const effectiveActual = payload.actual !== undefined ? payload.actual : toNumber(existing.actual)

  if (effectiveActual != null && effectiveMax != null && effectiveActual > effectiveMax) {
    throw createError({ status: 400, message: messages.exceeds })
  }
  if (effectiveMax == null && effectiveActual != null) {
    throw createError({ status: 400, message: messages.maxRemoved })
  }
}

export default wrapApiHandler(
  async (event) => {
    const user = requireAuth(event)
    const editionId = validateEditionId(event)
    const artistId = validateResourceId(event, 'artistId', 'artiste')

    // Vérifier les permissions
    const edition = await getEditionWithPermissions(editionId, { userId: user.id })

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

    // Vérifier que l'artiste existe et appartient à cette édition
    const existingArtist = await prisma.editionArtist.findFirst({
      where: {
        id: artistId,
        editionId,
      },
      include: {
        user: {
          select: {
            id: true,
            authProvider: true,
          },
        },
      },
    })

    if (!existingArtist) {
      throw createError({
        status: 404,
        message: 'Artiste non trouvé',
      })
    }

    const body = await readBody(event)
    const validatedData = updateArtistSchema.parse(body)

    // Passage en centimes dès la validation : la comparaison ci-dessous confronte la saisie aux
    // valeurs en base, déjà en centimes. Convertir plus tard reviendrait à comparer des euros à
    // des centimes, sans qu'aucune erreur ne le signale.
    //
    // `undefined` doit rester `undefined` : ici il veut dire « champ non fourni », là où `null`
    // veut dire « effacer ». Les confondre effacerait un montant qu'on ne cherchait pas à toucher.
    for (const field of [
      'payment',
      'reimbursementMax',
      'reimbursementActual',
      'consumablesMax',
      'consumablesActual',
    ] as const) {
      if (validatedData[field] !== undefined) {
        validatedData[field] = toCents(validatedData[field])
      }
    }

    assertMaxCoversActual(
      { max: validatedData.reimbursementMax, actual: validatedData.reimbursementActual },
      { max: existingArtist.reimbursementMax, actual: existingArtist.reimbursementActual },
      {
        exceeds: 'Le remboursement réel ne peut pas dépasser le maximum autorisé',
        maxRemoved:
          "Le remboursement maximum ne peut pas être supprimé tant qu'un remboursement réel est enregistré",
      }
    )

    assertMaxCoversActual(
      { max: validatedData.consumablesMax, actual: validatedData.consumablesActual },
      { max: existingArtist.consumablesMax, actual: existingArtist.consumablesActual },
      {
        exceeds: 'Le remboursement réel des consommables ne peut pas dépasser le maximum autorisé',
        maxRemoved:
          "Le remboursement maximum des consommables ne peut pas être supprimé tant qu'un remboursement réel est enregistré",
      }
    )

    await exigerResponsablesDesignes({
      editionId,
      auteurId: user.id,
      recu: validatedData,
      enPlace: existingArtist,
    })

    // Relier l'artiste à un utilisateur existant (remplace l'utilisateur MANUAL)
    if (validatedData.switchToUserId) {
      if (existingArtist.user.authProvider !== 'MANUAL') {
        throw createError({
          status: 403,
          message:
            "Le changement d'utilisateur n'est possible que pour les artistes créés manuellement",
        })
      }

      await exigerCompteDesigne({
        editionId,
        auteurId: user.id,
        userId: validatedData.switchToUserId,
        adresse: validatedData.switchToUserEmail,
      })

      // Vérifier que l'utilisateur cible existe
      const targetUser = await prisma.user.findUnique({
        where: { id: validatedData.switchToUserId },
        select: { id: true },
      })
      if (!targetUser) {
        throw createError({
          status: 404,
          message: 'Utilisateur cible non trouvé',
        })
      }

      // Vérifier que l'utilisateur cible n'est pas déjà artiste sur cette édition
      const existingArtistForUser = await prisma.editionArtist.findFirst({
        where: {
          editionId,
          userId: validatedData.switchToUserId,
          id: { not: artistId },
        },
      })
      if (existingArtistForUser) {
        throw createError({
          status: 409,
          message: 'Cet utilisateur est déjà enregistré comme artiste sur cette édition',
        })
      }

      const oldUserId = existingArtist.user.id

      // Changer le userId de l'artiste
      await prisma.editionArtist.update({
        where: { id: artistId },
        data: { userId: validatedData.switchToUserId },
      })

      // Supprimer l'ancien utilisateur MANUAL s'il n'est lié à rien d'autre
      const oldUserUsages = await prisma.editionArtist.count({
        where: { userId: oldUserId },
      })
      if (oldUserUsages === 0) {
        // Oublié AVANT la tentative : la suppression peut échouer sur une contrainte et être
        // ignorée, auquel cas le cache aura simplement été relu pour rien. L'inverse — oublier
        // seulement en cas de succès — laisserait une entrée fausse si la suppression réussit et
        // qu'une exception survient ensuite.
        oublierSessionDuCompte(oldUserId)

        await prisma.user.delete({ where: { id: oldUserId } }).catch(() => {
          // Ignorer si la suppression échoue (contraintes FK)
        })
      }
    }

    // Vérifier si des modifications d'utilisateur sont demandées
    const hasUserUpdates =
      validatedData.userEmail ||
      validatedData.userPrenom ||
      validatedData.userNom ||
      validatedData.userPhone !== undefined

    // Si des modifications d'utilisateur sont demandées, vérifier que authProvider = MANUAL
    if (hasUserUpdates && existingArtist.user.authProvider !== 'MANUAL') {
      throw createError({
        status: 403,
        message:
          "Les informations de l'utilisateur ne peuvent être modifiées que pour les utilisateurs créés manuellement",
      })
    }

    // Mettre à jour l'utilisateur si authProvider = MANUAL et que des modifications sont demandées
    // (ignoré si switchToUserId est utilisé car on a changé d'utilisateur)
    if (
      hasUserUpdates &&
      !validatedData.switchToUserId &&
      existingArtist.user.authProvider === 'MANUAL'
    ) {
      const compte = await prisma.user.findUniqueOrThrow({
        where: { id: existingArtist.user.id },
        select: { ...selectionTitulaire, email: true, prenom: true, nom: true, phone: true },
      })
      const corrigeable = (await comptesCorrigeables(editionId, [compte])).has(compte.id)
      const userUpdateData: Identite & { email?: string } = identiteAEcrire(
        compte,
        {
          prenom: validatedData.userPrenom,
          nom: validatedData.userNom,
          phone: validatedData.userPhone,
        },
        corrigeable
      )

      // La modale renvoie l'adresse à chaque enregistrement : seule une adresse DIFFÉRENTE en est
      // une nouvelle.
      if (
        validatedData.userEmail &&
        validatedData.userEmail.toLowerCase() !== compte.email.toLowerCase()
      ) {
        if (!corrigeable) {
          throw createError({
            status: 403,
            message:
              "L'adresse de ce compte ne peut plus être modifiée ici. La personne peut la changer depuis son profil.",
          })
        }
        userUpdateData.email = validatedData.userEmail
      }

      if (Object.keys(userUpdateData).length) {
        await prisma.user.update({ where: { id: compte.id }, data: userUpdateData })
      }
    }

    // Régime et allergies vont au profil, qui fait foi. C'est un organisateur qui remplit :
    // il complète ce qui manque et ne réécrit pas le profil de l'artiste.
    const profilArtiste = await prisma.user.findUnique({
      where: { id: existingArtist.user.id },
      select: { dietaryPreference: true, allergies: true, allergySeverity: true },
    })
    const majProfil = misesAJourDuProfil(profilArtiste as never, validatedData as never, {
      estLInteresse: false,
    })
    if (Object.keys(majProfil).length) {
      await prisma.user.update({ where: { id: existingArtist.user.id }, data: majProfil as never })
    }

    /*
     * Les JUSTIFICATIFS, déplacés du dossier temporaire vers celui de l'édition.
     *
     * ⚠️ APRÈS le contrôle des droits et AVANT l'écriture : `deplacerJustificatif` porte les gardes
     * — l'URL doit être temporaire, ou désigner exactement le dossier `artists` de CETTE édition.
     * Sans elle, un client pourrait enregistrer l'URL d'une pièce comptable de la trésorerie, que
     * la page des artistes afficherait ensuite à des gens qui n'ont pas le droit de la voir.
     *
     * 📍 `undefined` quand le champ n'est pas envoyé : on ne touche pas à un justificatif que la
     * modale n'a pas montré. `null` l'efface, ce qui est le geste « retirer le justificatif ».
     */
    // 📍 `edition` est déjà chargée plus haut, avec son `conventionId` : une seconde requête ne
    // ferait que la relire, et le compilateur refusait d'ailleurs le doublon de nom.
    const justificatifs: Record<string, string | null> = {}
    const justificatifsASupprimer: string[] = []
    for (const champ of [
      'reimbursementReceiptUrl',
      'consumablesReceiptUrl',
      'invoiceUrl',
    ] as const) {
      if (!(champ in validatedData)) continue
      const recue = validatedData[champ] as string | null | undefined
      const deplacee = await deplacerJustificatif(recue, edition, 'artists')

      /*
       * ⚠️ UN DÉPLACEMENT RATÉ NE DOIT PAS EFFACER CE QUI ÉTAIT LÀ. `deplacerJustificatif` rend
       * `null` quand le fichier temporaire a disparu — purge, redémarrage, double enregistrement.
       * Ce compromis se défend pour une ligne comptable qu'on CRÉE ; ici l'écriture ÉCRASE une
       * valeur existante, et le défaut devient muet et destructeur : l'ancien justificatif part,
       * le nouveau n'arrive pas, et la modale annonce que c'est enregistré.
       */
      if (recue && deplacee === null) {
        throw createError({
          status: 409,
          message: 'Le fichier envoyé n’est plus disponible, merci de le redéposer',
        })
      }

      // Le fichier remplacé ou retiré n'est plus référencé : sans cette suppression il resterait
      // sur le disque indéfiniment, et lisible par qui a vu son URL une fois.
      const ancienne = (existingArtist as Record<string, unknown>)[champ] as string | null
      if (ancienne && ancienne !== deplacee) justificatifsASupprimer.push(ancienne)

      justificatifs[champ] = deplacee
    }

    // Mettre à jour l'artiste
    const updatedArtist = await prisma.editionArtist.update({
      where: { id: artistId },
      // `buildUpdateData` recopie tout ce qui n'est pas exclu : sans les trois exclusions
      // ci-dessous, il continuerait d'alimenter les colonnes que l'on gèle. Écriture invisible
      // au balayage, parce que dynamique — c'est elle qui a failli passer entre les mailles.
      data: {
        ...buildUpdateData(validatedData, {
          exclude: [
            'userEmail',
            'userPrenom',
            'userNom',
            'userPhone',
            'switchToUserId',
            'switchToUserEmail',
            'pickupResponsibleEmail',
            'dropoffResponsibleEmail',
            'dietaryPreference',
            'allergies',
            'allergySeverity',
            // Écrits à la main juste en dessous, APRÈS déplacement depuis le dossier temporaire.
            'reimbursementReceiptUrl',
            'consumablesReceiptUrl',
            'invoiceUrl',
            // Écrites à la main juste en dessous, APRÈS normalisation.
            'iban',
            'bic',
          ],
        }),
        // Les justificatifs déplacés, écrits à la main : voir le bloc ci-dessus.
        ...justificatifs,
        /*
         * Déposer la facture vaut remise. Placé APRÈS `buildUpdateData` à dessein : un appel qui
         * envoie à la fois le fichier et `invoiceProvided: false` serait contradictoire, et c'est
         * le fichier qui tranche. La règle est partagée avec le point de l'artiste.
         */
        ...remiseDeLaFacture(justificatifs),
        // Les coordonnées bancaires normalisées. Seules les clés PRÉSENTES dans le corps sont
        // rendues : enregistrer un autre champ de la fiche ne doit pas effacer l'IBAN.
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
            authProvider: true,
          },
        },
        // distinct : un artiste jouant dans plusieurs numéros d'un cabaret a autant de
        // liens ShowArtist pour le même spectacle, qui apparaîtrait sinon en double
        shows: {
          distinct: ['showId'],
          include: {
            show: {
              select: {
                id: true,
                title: true,
                // Le quand et le où appartiennent aux représentations : un spectacle peut être
                // joué plusieurs fois, à des endroits différents.
                performances: {
                  select: { id: true, startDateTime: true, location: true },
                  orderBy: { startDateTime: 'asc' },
                },
              },
            },
          },
        },
      },
    })

    // APRÈS l'écriture, et sans la faire échouer : la trace en base est ce qui compte, et un
    // fichier qui survit à sa référence est un désagrément, pas une perte.
    for (const ancienne of justificatifsASupprimer) {
      await supprimerJustificatif(ancienne, edition, 'artists')
    }

    return createSuccessResponse({ artist: updatedArtist })
  },
  { operationName: 'UpdateArtist' }
)
