import { z } from 'zod'

import { wrapApiHandler } from '#server/utils/api-helpers'
import { requireAuth } from '#server/utils/auth-utils'
import { invalidateEditionCache } from '#server/utils/cache-helpers'
import { copierAfficheEdition } from '#server/utils/copie-affiche-edition'
import { copierSectionsEdition } from '#server/utils/copie-des-sections-d-edition'
import { getConventionForEditionCreation } from '#server/utils/permissions/convention-permissions'
import { editionWithFavoritesInclude } from '#server/utils/prisma-select-helpers'
import { validateEditionId } from '#server/utils/validation-helpers'
import {
  CHOIX_DUPLICATION_HERITE,
  SECTIONS_DUPLICATION,
  decalerDate,
  joursDeDecalage,
  type ChoixDuplication,
} from '~~/shared/utils/duplication-edition'

/**
 * Le corps est FACULTATIF : sans lui, la duplication fait exactement ce qu'elle faisait avant
 * qu'on puisse choisir (carte et réglages du bénévolat, dates inchangées). Un onglet resté ouvert
 * sur l'ancienne page continue donc de fonctionner.
 */
const corpsSchema = z
  .object({
    /** Le début de la copie, `AAAA-MM-JJ` : tout ce qui est daté est décalé d'autant. */
    startDate: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      // Une date qui n'existe pas (« 2027-02-30 ») passe la forme : sans ce contrôle, elle
      // ferait lever le calcul du décalage, et la requête répondrait 500 au lieu de 400.
      .refine((d) => !Number.isNaN(Date.parse(d)) && new Date(d).toISOString().startsWith(d))
      .optional(),
    sections: z
      .object(Object.fromEntries(SECTIONS_DUPLICATION.map((s) => [s, z.boolean()])))
      .partial()
      .optional(),
  })
  .optional()

export default wrapApiHandler(
  async (event) => {
    const user = requireAuth(event)
    const editionId = validateEditionId(event)
    const corps = corpsSchema.parse((await readBody(event)) ?? undefined)
    const choix: ChoixDuplication = corps?.sections
      ? { ...CHOIX_DUPLICATION_HERITE, ...(corps.sections as Partial<ChoixDuplication>) }
      : CHOIX_DUPLICATION_HERITE

    // Récupérer les champs structurels de l'édition source
    const sourceEdition = await prisma.edition.findUnique({
      where: { id: editionId },
      select: {
        conventionId: true,
        name: true,
        description: true,
        startDate: true,
        endDate: true,
        timezone: true,
        // La devise commande TOUS les montants de la trésorerie et de la billetterie : sans elle,
        // la copie repartait en EUR et les tarifs recopiés changeaient de sens.
        currency: true,
        artistInfo: true,
        // Adresse + géolocalisation
        addressLine1: true,
        addressLine2: true,
        city: true,
        region: true,
        country: true,
        postalCode: true,
        latitude: true,
        longitude: true,
        // Liens
        facebookUrl: true,
        instagramUrl: true,
        ticketingUrl: true,
        officialWebsiteUrl: true,
        jugglingEdgeUrl: true,
        programUrl: true,
        // Services
        hasFoodTrucks: true,
        hasKidsZone: true,
        acceptsPets: true,
        hasTentCamping: true,
        hasTruckCamping: true,
        hasFamilyCamping: true,
        hasSleepingRoom: true,
        hasGym: true,
        hasFireSpace: true,
        hasGala: true,
        hasOpenStage: true,
        hasConcert: true,
        hasCantine: true,
        hasAerialSpace: true,
        hasSlacklineSpace: true,
        hasToilets: true,
        hasShowers: true,
        hasPrmAccess: true,
        hasSignLanguage: true,
        hasWorkshops: true,
        hasCashPayment: true,
        hasCreditCardPayment: true,
        hasAfjTokenPayment: true,
        hasATM: true,
        hasLongShow: true,
        hasUnicycleSpace: true,
        // Config billetterie
        ticketingAllowOnsiteRegistration: true,
        ticketingAllowAnonymousOrders: true,
        ticketingPaymentCash: true,
        ticketingPaymentCard: true,
        ticketingPaymentCheck: true,
        ticketingSumupEnabled: true,
        ticketingHandoutItemsEnabled: true,
        // Config repas
        mealsEnabled: true,
        // Config artistes
        artistsEnabled: true,
        // Config billetterie
        ticketingEnabled: true,
        // Config workshops
        workshopsEnabled: true,
        workshopLocationsFreeInput: true,
        /*
         * Les autres modules, qui manquaient tous.
         *
         * ⚠️ LE CAS LE PLUS VISIBLE ÉTAIT `siteMapEnabled` : les zones et les marqueurs sont
         * recopiés plus bas, mais le module restait ÉTEINT. La copie avait donc une carte
         * complète, invisible, et pas même d'onglet pour la trouver. Idem pour la trésorerie, dont
         * la devise conditionne tous les montants.
         */
        siteMapEnabled: true,
        programEnabled: true,
        tasksEnabled: true,
        stockEnabled: true,
        faqEnabled: true,
        treasuryEnabled: true,
        /*
         * Carte : les zones, les marqueurs et la carte externe sont recopiés — sinon une édition
         * dupliquée perdrait sa carte en gardant tout le reste.
         *
         * ⚠️⚠️ MAIS `mapPublic` N'EST PLUS COPIÉ, et ce n'est pas une préférence : c'est une
         * brèche que l'ajout de `siteMapEnabled` ci-dessus ouvrirait. Depuis #644, les points
         * d'API publics des zones et des marqueurs laissent passer un ANONYME dès que
         * `siteMapEnabled && mapPublic` — et ils ne regardent pas le statut de l'édition. Copier
         * les deux drapeaux livrerait donc la carte d'une copie fraîche, `OFFLINE`, à qui connaît
         * son numéro. La copie naît non publiée : elle ne doit rien publier.
         *
         * `faqPagePublic` et `programPagePublic` ne sont pas copiés non plus, pour la même
         * raison — ils ne figuraient déjà pas dans ce `select`.
         */
        externalMapProvider: true,
        externalMapRef: true,
        // Config bénévole (étape 0bis) : portée par Event/EventVolunteerSettings
        event: { select: { volunteerSettings: true } },
        // L'affiche n'est PAS un champ structurel : elle ne part que si on la coche, et c'est son
        // FICHIER qu'il faut recopier — deux éditions qui partageraient le même perdraient toutes
        // deux leur affiche le jour où l'une la remplace.
        imageUrl: true,
      },
    })

    if (!sourceEdition) {
      throw createError({ statusCode: 404, statusMessage: 'Edition not found' })
    }

    // Vérifier les permissions de création d'édition sur cette convention
    await getConventionForEditionCreation(sourceEdition.conventionId, user)

    // Créer la nouvelle édition avec les champs structurels
    const {
      conventionId,
      event: sourceEvent,
      imageUrl: sourceImageUrl,
      ...structuralFields
    } = sourceEdition
    const sourceSettings = sourceEvent?.volunteerSettings

    /*
     * Le décalage des dates, en jours calendaires dans le fuseau de l'édition : la copie et tout
     * ce qu'elle a de daté (créneaux, repas, validité des tarifs, programme) glissent ensemble.
     * Sans date choisie, rien ne bouge — comme avant.
     */
    const fuseau = sourceEdition.timezone || 'Europe/Paris'
    const jours = corps?.startDate
      ? joursDeDecalage(sourceEdition.startDate, corps.startDate, fuseau)
      : 0
    const decaler = <T extends Date | null>(d: T) => decalerDate(d, jours, fuseau) as T

    // Transaction pour garantir l'atomicité de la duplication. Le délai par défaut (5 s) ne
    // suffit pas à une billetterie et des centaines de créneaux recopiés ligne à ligne.
    const copieId = await prisma.$transaction(
      async (tx) => {
        // Ancre Event (l'édition partage son id : invariant Edition.id == eventId)
        const eventAnchor = await tx.event.create({ data: {} })
        const created = await tx.edition.create({
          data: {
            id: eventAnchor.id,
            eventId: eventAnchor.id,
            ...structuralFields,
            startDate: decaler(sourceEdition.startDate),
            endDate: decaler(sourceEdition.endDate),
            conventionId,
            name: sourceEdition.name ? `${sourceEdition.name} (copie)` : null,
            status: 'OFFLINE',
            creatorId: user.id,
            imageUrl: null,
          },
        })

        /*
         * La config bénévole suit, mais pas son état : les candidatures repartent fermées. Les
         * dates de montage et de démontage glissent avec l'édition quand on a choisi une date de
         * début ; sans elle, elles sont effacées comme avant, puisqu'elles désigneraient l'édition
         * passée.
         */
        if (choix.reglagesBenevoles && sourceSettings) {
          const {
            eventId: _srcEventId,
            open: _srcOpen,
            updatedAt: _srcUpdatedAt,
            ...settingsCopy
          } = sourceSettings
          await tx.eventVolunteerSettings.create({
            data: {
              ...settingsCopy,
              autoAssignConstraints: settingsCopy.autoAssignConstraints ?? undefined,
              eventId: eventAnchor.id,
              open: false,
              setupStartDate: jours ? decaler(sourceSettings.setupStartDate) : null,
              teardownEndDate: jours ? decaler(sourceSettings.teardownEndDate) : null,
            },
          })
        }

        await copierSectionsEdition({
          tx,
          sourceId: editionId,
          copieId: created.id,
          jours,
          fuseau,
          choix,
        })

        return created.id
      },
      { timeout: 60_000, maxWait: 10_000 }
    )

    // Hors transaction : un fichier ne s'annule pas avec elle. Une affiche qui n'a pas pu être
    // recopiée laisse la copie sans affiche, plutôt que de faire échouer toute la duplication.
    if (choix.affiche && sourceImageUrl) {
      const affiche = await copierAfficheEdition(sourceImageUrl, editionId, copieId)
      if (affiche) {
        await prisma.edition.update({ where: { id: copieId }, data: { imageUrl: affiche } })
      }
    }

    const copie = await prisma.edition.findUniqueOrThrow({
      where: { id: copieId },
      include: editionWithFavoritesInclude,
    })

    await invalidateEditionCache(copie.id)

    return createSuccessResponse(copie)
  },
  { operationName: 'DuplicateEdition' }
)
