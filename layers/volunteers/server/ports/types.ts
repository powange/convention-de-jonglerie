// Ports du module bénévole (étape 1 de la modularisation).
// Le module bénévole consomme ces interfaces ; l'app les câble sur ses implémentations
// concrètes (notifications, email, messenger). Voir docs/etape-1-ports-decouplage.md.
import type {
  CateringMeal,
  EditionMealRecord,
  MealToggle,
  MealUpdateInput,
  VolunteerMealView,
} from '#server/meals/meals-types'
import type { PrismaTransaction } from '#server/types/prisma-helpers'
import type { AuthenticatedUser } from '#server/utils/auth-utils'

/** Notification in-app (englobe déjà le « safe » : ne lève pas). */
export interface NotifyInput {
  userId: number
  type: string
  actionUrl?: string
  notificationType?: string
  category?: string
  entityType?: string
  entityId?: string
  // système de traduction
  titleKey?: string
  messageKey?: string
  translationParams?: Record<string, unknown>
  actionTextKey?: string
  // OU texte libre
  titleText?: string
  messageText?: string
  actionText?: string
}

export interface NotificationPort {
  notify(input: NotifyInput): Promise<void>
}

export interface SendEmailInput {
  to: string
  subject: string
  // `html` est requis, comme l'exige l'envoi lui-même. Le rendre facultatif ici laissait passer
  // un courriel sans corps — l'unique appelant en fournit toujours un, la souplesse ne servait
  // qu'à masquer l'écart entre les deux contrats.
  html: string
  text?: string
}

export interface EmailPort {
  send(input: SendEmailInput): Promise<boolean>
}

export interface MessengerPort {
  /** Assure les conversations équipe ⇄ bénévole (ex-ensureVolunteerConversations). */
  ensureTeamConversation(input: {
    eventId: number
    teamId: string
    userId: number
    tx?: PrismaTransaction
  }): Promise<void>
  /** Retire un bénévole des conversations d'une équipe. */
  removeFromTeamConversations(input: {
    eventId: number
    teamId: string
    userId: number
    tx?: PrismaTransaction
  }): Promise<void>
  /**
   * Retire un bénévole de son fil avec les organisateurs de l'événement.
   *
   * Distinct des conversations d'équipe : celui-ci existe dès la candidature, indépendamment de
   * toute affectation. Le refuser sans le fermer laissait la personne lire — et écrire — dans le
   * fil où se discute la candidature qu'on vient de refuser.
   */
  removeFromOrganizersConversation(input: {
    eventId: number
    userId: number
    tx?: PrismaTransaction
  }): Promise<void>
}

/**
 * Résolution des droits organisateur sur les bénévoles d'un event.
 * Chaque app implémente ces contrôles contre son modèle d'organisateurs/permissions.
 * (Le param `event` est le H3Event de la requête, transmis tel quel.)
 */
export interface OrganizerDirectoryPort {
  requireManagementAccess(event: any, eventId: number): Promise<AuthenticatedUser>
  requireReadAccess(event: any, eventId: number): Promise<AuthenticatedUser>
  canManage(eventId: number, userId: number, event?: any): Promise<boolean>
}

/**
 * Regroupement d'événements propre au domaine. Permet au module bénévole d'afficher des données
 * « transverses » (ex. commentaires laissés sur un bénévole dans les autres événements liés) sans
 * connaître la notion de « convention ».
 * Jonglerie : les autres éditions de la même convention. Domaine générique : l'événement seul.
 */
export interface EventScopePort {
  /** Ids des événements « liés » à un événement (inclut l'événement lui-même). */
  getRelatedEventIds(eventId: number): Promise<number[]>
  /**
   * Données d'affichage propres au domaine pour une liste d'événements (ex. ville, image, entité
   * parente). Le module bénévole les transmet au front sans les interpréter. Jonglerie : champs de
   * l'`Edition` + `Convention`. Clé = eventId.
   *
   * Contrat :
   * - Devrait renvoyer une entrée pour chaque eventId demandé ; un eventId absent du résultat est
   *   toléré (l'appelant retombe sur un objet vide) mais prive le front de ses données d'affichage.
   * - Ne doit pas renvoyer les clés réservées `id`, `name`, `startDate`, `endDate` ni `volunteers*` :
   *   le module les fournit (métadonnées génériques d'`Event` + config bénévole) et elles priment.
   */
  getEventDisplayData(eventIds: number[]): Promise<Record<number, Record<string, unknown>>>
  /**
   * Fuseau IANA de l'événement (« Europe/Paris »), qui ancre les heures murales des créneaux et des
   * notifications. `null` : inconnu — l'appelant retombe sur son défaut. Jonglerie : `Edition.timezone`.
   */
  getTimezone(eventId: number): Promise<string | null>
  /**
   * Nom à afficher pour l'événement (notifications d'échanges notamment). `null` : événement
   * introuvable. Jonglerie : nom de l'édition, sinon celui de sa convention.
   */
  getDisplayName(eventId: number): Promise<string | null>
}

/**
 * Identité d'un participant ayant droit à un repas via la billetterie.
 *
 * ⚠️ LES TROIS DERNIERS CHAMPS SONT ARRIVÉS AVEC LE CONSTAT B5, et leur absence n'était pas
 * anodine : la fiche de restauration PDF — celle qu'on imprime pour la cuisine — comptait TOUS
 * les billets comme « sans régime », et sa section Allergies omettait celles déclarées à la
 * commande. Or cette section existe, dixit l'en-tête de `restauration-pdf.ts`, pour éviter
 * d'envoyer quelqu'un à l'hôpital.
 *
 * 📍 Le port du layer `meals` les lisait DÉJÀ : la liste à l'écran les affichait et les comptait,
 * la fiche imprimée non. Deux ports répondaient à la même question, et le plus silencieux était
 * celui qu'on emporte en cuisine.
 */
export interface TicketMealParticipant {
  nom: string
  prenom: string
  email: string
  dietaryPreference: string | null
  allergies: string | null
  allergySeverity: string | null
}

/** Article à remettre (catalogue billetterie) résolu pour l'affichage. */
export interface HandoutItemInfo {
  id: number
  name: string
}

/**
 * Accès au module billetterie depuis le module bénévole (repas / catering). Le module bénévole ne
 * connaît ni les commandes, ni les tarifs, ni le catalogue d'articles : il délègue au port.
 * Jonglerie : participants issus des tarifs/options « avec repas » + table `TicketingHandoutItem`.
 * Domaine sans billetterie : implémentations renvoyant `{}`.
 */
export interface TicketingPort {
  /**
   * Participants ayant droit à chaque repas via la billetterie (tarifs + options « avec repas »,
   * commandes à l'état traité), **dédupliqués par repas**. Clé = mealId ; un repas sans participant
   * billetterie est absent ou associé à un tableau vide.
   */
  getMealTicketParticipants(mealIds: number[]): Promise<Record<number, TicketMealParticipant[]>>
  /**
   * Détails du catalogue d'articles à remettre pour une liste d'ids. Le module bénévole stocke la
   * liaison repas↔article (`VolunteerMealHandoutItem`) mais pas le catalogue. Clé = handoutItemId ;
   * un id introuvable est simplement absent du résultat.
   */
  getHandoutItems(handoutItemIds: number[]): Promise<Record<number, HandoutItemInfo>>
}

/** Participant artiste d'un repas (pour l'affichage catering). */
export interface ArtistMealParticipant {
  nom: string | null
  prenom: string | null
  email: string | null
  phone: string | null
  dietaryPreference: string | null
  allergies: string | null
  allergySeverity: string | null
  afterShow: boolean
}

/**
 * Un spectacle et ses représentations, réduits à ce qu'il faut pour savoir si un bénévole
 * pourra le voir. La durée appartient à l'œuvre : une représentation en hérite.
 */
export interface ShowScheduleEntry {
  id: number
  title: string
  /** Durée en minutes, si elle a été renseignée. Sans elle, une représentation est un instant. */
  durationMinutes: number | null
  performances: { startDateTime: string }[]
}

/**
 * Accès au module artistes depuis le module bénévole (repas / catering, programmation des
 * spectacles). Le module bénévole ne connaît pas la notion d'« artiste » : il délègue la
 * synchronisation et la lecture des repas artistes, ainsi que les horaires des spectacles.
 * Jonglerie : modèles `EditionArtist`, `ArtistMealSelection` et `Show`. Domaine sans artistes :
 * `addEligibleMealSelections`/`removeMealSelections` no-op, `getMealArtistParticipants` → `{}`
 * et `getShowSchedule` → `[]`.
 */
export interface ArtistsPort {
  /** Crée (upsert) les sélections de repas des artistes éligibles quand un repas est activé. */
  addEligibleMealSelections(input: {
    editionId: number
    mealId: number
    date: Date
    mealType: string
  }): Promise<void>
  /** Supprime toutes les sélections de repas des artistes pour un repas désactivé. */
  removeMealSelections(mealId: number): Promise<void>
  /**
   * Participants artistes ayant accepté chaque repas (pour le catering). Clé = mealId ; un repas
   * sans artiste est absent ou associé à un tableau vide.
   */
  getMealArtistParticipants(mealIds: number[]): Promise<Record<number, ArtistMealParticipant[]>>
  /**
   * Programmation des spectacles d'une édition, pour confronter les créneaux des bénévoles aux
   * horaires des représentations. Un spectacle sans représentation est omis : il n'y a rien à
   * manquer. Domaine sans artistes : tableau vide.
   */
  getShowSchedule(editionId: number): Promise<ShowScheduleEntry[]>
}

/**
 * Accès au module « repas » (schéma meals.prisma) depuis le module bénévole. Le layer ne touche plus
 * les modèles VolunteerMeal* : il délègue toute la logique repas (planning, sélections, catering,
 * cycle de vie) au port. Jonglerie : câblé sur le service cœur `server/meals/meals-service.ts`.
 * Domaine sans repas : implémentations vides (listes/objets vides, no-op).
 */
export interface MealsPort {
  /**
   * L'app hôte gère-t-elle les repas ? Sans module repas (Flowvent), les requêtes du layer ne
   * doivent pas inclure les sélections de repas : la relation n'existe pas dans son schéma, et
   * Prisma rejetterait la requête ENTIÈRE (la liste des candidatures en 500).
   */
  readonly disponible: boolean
  /** Réconcilie et renvoie le planning des repas d'une édition (avec liaisons d'articles). */
  getEditionMealSchedule(editionId: number): Promise<EditionMealRecord[]>
  /**
   * Met à jour la config des repas + sélections bénévoles + liaisons d'articles. Renvoie les repas à
   * jour et les bascules d'activation (pour piloter les sélections artistes via `ArtistsPort`).
   */
  updateEditionMealsConfig(
    editionId: number,
    meals: MealUpdateInput[]
  ): Promise<{ meals: EditionMealRecord[]; toggles: MealToggle[] }>
  /** Repas éligibles d'un bénévole pour lui-même (auto-création des sélections manquantes). */
  getVolunteerSelfMeals(editionId: number, userId: number): Promise<VolunteerMealView[]>
  /** Met à jour les acceptations de repas d'un bénévole pour lui-même. */
  setVolunteerSelfMealAcceptances(
    editionId: number,
    userId: number,
    selections: Array<{ selectionId: number; accepted?: boolean }>
  ): Promise<VolunteerMealView[]>
  /** Repas d'un bénévole donné (vue organisateur) avec sélections + éligibilité. */
  getVolunteerMeals(editionId: number, volunteerId: number): Promise<VolunteerMealView[]>
  /** Crée/met à jour les sélections de repas d'un bénévole (vue organisateur). */
  setVolunteerMeals(
    editionId: number,
    volunteerId: number,
    selections: Array<{
      selectionId?: number
      mealId?: number
      accepted: boolean
      afterShow?: boolean
    }>
  ): Promise<VolunteerMealView[]>
  /** Repas (activés) d'une date avec leurs participants bénévoles acceptés (catering). */
  getCateringMealsForDate(editionId: number, targetDate: string): Promise<CateringMeal[]>
  /** Crée automatiquement les sélections de repas d'un bénévole accepté. */
  createVolunteerMealSelections(volunteerId: number, editionId: number): Promise<void>
  /**
   * Supprime toutes les sélections de repas d'un bénévole. `tx` : à fournir quand la suppression
   * fait partie d'un tout (un refus), sans quoi elle survivrait à son annulation.
   */
  deleteVolunteerMealSelections(volunteerId: number, tx?: PrismaTransaction): Promise<void>
}

/**
 * Plafonds de l'hôte. Flowvent limite les bénévoles acceptés par événement selon la formule du
 * propriétaire ; app1 n'a pas de plafond et ne fournit pas ce port.
 */
export interface QuotasPort {
  /** Lève une erreur (402) si accepter un bénévole de plus dépasse le plafond toléré. */
  verifierAjoutBenevole(eventId: number, userId: number): Promise<void>
  /**
   * À appeler une fois le bénévole accepté : l'hôte prévient s'il approche du plafond. Ne lève
   * jamais et ne s'attend pas.
   */
  signalerAjoutBenevole(eventId: number, userId: number): void
}

export interface VolunteerPorts {
  /** Facultatif : sans lui, aucun plafond. */
  quotas?: QuotasPort
  notifications: NotificationPort
  email: EmailPort
  messenger: MessengerPort
  organizers: OrganizerDirectoryPort
  eventScope: EventScopePort
  ticketing: TicketingPort
  artists: ArtistsPort
  meals: MealsPort
}
