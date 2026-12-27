# Flowvent : la gestion des bénévoles d'app1

Flowvent (app2) doit offrir la gestion des bénévoles d'app1 : configuration, page publique,
formulaire de candidature, candidatures, équipes, répartition, planning, échanges de créneaux et
notifications. Il doit le faire **en réutilisant `layers/volunteers`**, pas en le réécrivant
(environ 36 000 lignes, 160 fichiers, 13 pages).

## Point de départ (25/11/2026)

- **Serveur du layer** : domaine-agnostique depuis l'étape 0bis
  ([etape-0bis-event-promotion.md](./etape-0bis-event-promotion.md)). Il ne lit plus `Edition` ni
  `Convention` : ce qui est propre au domaine passe par les ports (`setVolunteerPorts()`,
  [ports-module-benevole.md](./ports-module-benevole.md)).
- **Mais il importe encore une cinquantaine de modules de l'app hôte** (`#server/…`, `~/…`,
  `~~/shared/…`) qu'app2 n'a pas.
- **Interface du layer** : couplée à app1. Pages sous `/editions/[id]/…`, layout
  `edition-dashboard`, `useEditionStore` (22 appels), `useAuthStore` (20).
- **Base d'app2** : `Event` minimal, aucun des 14 modèles bénévoles, pas d'organisateurs au-delà du
  propriétaire de l'événement.

## Décisions

- Flowvent sert la gestion sous **`/events/[id]/…`**. Le préfixe des pages du layer est réécrit au
  montage dans app2 ; les URL d'app1 ne changent pas.
- Les options sans objet pour Flowvent disparaissent de son interface, à commencer par le **mode de
  gestion externe** : Flowvent n'utilise que ses outils internes.

## Les 50 dépendances, triées

Trois familles, selon qui s'en sert et à qui elles appartiennent :

1. **Propres aux bénévoles, mais rangées dans app1** → **déplacées dans le layer** (lot 1, fait).
   Services des candidatures et des équipes (`editions/volunteers/*`), planificateur
   (`volunteer-scheduler`), permissions bénévoles et de contrôle d'accès, `empreinte-affectations`,
   `volunteer-application-diff`, statistiques (`volunteer-stats`, `besoin-benevoles`,
   `effectif-par-periode`), `spectacles-manques`, `erreurs-validation`, et les utilitaires
   partagés `bornes-retard-creneau`, `brouillon-candidature`, `creneaux-recurrents`,
   `disponibilite-volants`. Ils s'importent désormais par l'alias **`#volunteers`**.
2. **Génériques** (sans métier) → à rendre disponibles à toute app hôte : `logger`,
   `token-generator`, `csv`, `date`, `markdown`, `adresse-email`, `url-externe`, `semaine`,
   `telechargement`, `default-palette`, `export-pdf-tableau`, `apres-la-reponse`,
   `allergy-severity`, `infos-personnelles`, `fuseau-edition`, `presence-edition`…
3. **Liées au domaine d'app1** → **derrière un port**, ou réimplémentées par app2 :
   `edition-permissions`, `organizer-management`, `prisma-select-helpers`, `auth-utils`,
   `invitation`, `stores/editions`, `editionName`, et le lien avec les spectacles (artistes).

## Le contrat d'hôte

Après les lots 1 à 3, `layers/volunteers` n'emprunte plus à son app hôte qu'une liste courte et
explicite de modules : **toute app qui étend le layer doit les fournir**, avec ses propres règles.
L'interface des ports, elle, est fournie par le layer (`#volunteers/server/ports/types`), pour que
chaque app implémente exactement la même.

| Module attendu                                                                                 | Ce que le layer en utilise                                                                                                                         |
| ---------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `#server/utils/auth-utils`                                                                     | `requireAuth`, `optionalAuth`, `requireResourceOwner`, type `AuthenticatedUser`                                                                    |
| `#server/utils/api-helpers`                                                                    | `wrapApiHandler`, `createSuccessResponse`, `createPaginatedResponse`                                                                               |
| `#server/utils/validation-helpers`                                                             | `validateEditionId`, `validateResourceId`, `validateStringId`, `validateStringResourceId`, `validatePagination`, `sanitizeEmail`, `sanitizeString` |
| `#server/volunteers/ports/registry`                                                            | `useVolunteerPorts()` — le câblage des ports propre à l'app                                                                                        |
| `#server/utils/prisma-select-helpers`                                                          | `userBasicSelect`, `userWithNameSelect`, `userWithProfileAndGravatarSelect`, `volunteerUserDetailedSelect`, `volunteerAssignmentDetailedInclude`   |
| `#server/utils/organizer-management`                                                           | `canManageEditionVolunteers`                                                                                                                       |
| `#server/utils/permissions/edition-permissions`                                                | `canManageMealsById`                                                                                                                               |
| `#server/utils/permissions/team-slot-helpers`                                                  | (contrôle d'accès)                                                                                                                                 |
| `#server/utils/notification-service`                                                           | `NotificationService`, `NotificationHelpers`, `safeNotify`                                                                                         |
| `#server/utils/invitation`                                                                     | `createPendingUserAndInvite`                                                                                                                       |
| `#server/utils/prisma-helpers`                                                                 | `fetchResourceOrFail`, `buildUpdateData`                                                                                                           |
| `#server/utils/prisma`, `#server/types/prisma`, `#server/types/prisma-helpers`                 | client et types Prisma (`Prisma`, `PrismaTransaction`…)                                                                                            |
| `#server/utils/emailService`, `#server/utils/rate-limiter`, `#server/utils/validation-schemas` | un usage chacun                                                                                                                                    |
| `#server/meals/meals-types`                                                                    | types du port repas                                                                                                                                |
| `~/stores/auth`                                                                                | `useAuthStore`                                                                                                                                     |
| `~/stores/editions`, `~/utils/editionName`, `~/types`, `~/types/volunteer`                     | **interface** : à découpler au lot 6                                                                                                               |

S'y ajoute une route, `GET /api/users/search?emailExact=…`, que les écrans d'ajout du layer (et ceux
des artistes, de la billetterie et du stock) appellent pour retrouver une personne qui a déjà un
compte. Dans Flowvent, elle est réservée à qui gère un événement.

### Organisateurs et notifications : par le schéma, pas par un port

Le layer interroge `prisma.editionOrganizer` et `prisma.notification`, et inclut
`organizerAssignments` / `assignedOrganizers` dans ses requêtes de planning (28 fichiers). Prisma
s'adresse aux tables par **nom de modèle** et suit les relations par **nom de champ** : il suffit que
Flowvent déclare un `EditionOrganizer` (`editionId`, `organizer` → son propre modèle d'organisateur
avec `userId`/`user`) et un `Notification` de même forme. Ce sera aussi la base des co-organisateurs
de Flowvent.

### À ne pas oublier

- **Dépendances npm** : un layer apporte ses imports de paquets (FullCalendar, jsPDF, unified…),
  que l'app qui l'étend doit déclarer. Flowvent les déclare aux versions effectivement installées
  par app1. Sans eux, TOUT Flowvent répondait 500 (`Cannot find package 'libphonenumber-js'`).
- **`layers/volunteers` dépend de `layers/ui`** (son plugin enregistre les pastilles du menu) :
  toute app qui l'étend doit aussi étendre `ui`.
- **Liens en dur vers `/editions/<id>/…`** dans le layer (boutons, `actionUrl` des notifications) :
  Flowvent les redirige vers `/events/**` deux fois — `routeRules` pour un chargement complet, un
  middleware global pour une navigation dans l'application, qui ne passe pas par le serveur.
- **Contrat d'hôte côté interface** — ce que chaque app fournit aux pages du layer :
  - `~/utils/locales` avec `toIntlLocale` (importé par `useDateFormat`, dans `core`) ;
  - le store `useEditionStore` (`fetchEditionById`, `getEditionById`, `loading`,
    `canManageVolunteers`, `canEditEdition`, `isTeamLeader`). Une page ne doit JAMAIS appeler
    `/api/editions/:id` elle-même : la configuration le faisait, et restait « introuvable » dans
    Flowvent ;
  - les composants `EditionHeader` (pages du bénévole) et `EditionBandeauSurPlace` (Flowvent : vide) ;
  - le layout `edition-dashboard`, attribué à `…/gestion/**` par `routeRules`, pas par les pages.
- **Identifiant de l'événement dans les adresses** : app1 y met le numéro (`/editions/12/…`) ;
  Flowvent un identifiant public aléatoire (`Event.publicId`, `/events/58e143cb3f/…`), pour que ni
  le nombre d'événements ni les pages publiques des autres ne se devinent en comptant. Les pages du
  layer lisent l'id numérique par `useEditionId()` / `useEditionIdRef()`, JAMAIS par
  `Number(route.params.id)` (`NaN` dans Flowvent). Flowvent le résout dans son middleware global
  (`adresses-du-layer-benevoles.global.ts`), qui réécrit aussi toute adresse numérique — liens du
  layer, `actionUrl` des notifications — en adresse publique. Règle d'accès
  (`server/utils/evenement-public.ts`) : par identifiant public, un événement public se trouve ; par
  numéro, seulement pour qui le gère ou y a candidaté.
- **Réglages d'interface** : `layers/volunteers/app/app.config.ts`, tous vrais par défaut (app1),
  tous éteints par Flowvent — `benevoles.modeExterne` (choix du mode), `billetterie` (colonne et
  filtre du billet des candidatures), `organisateurs` (organisateurs rattachés aux équipes).
- **Libellés de Flowvent** : sa locale agrège les fichiers du layer, `benevoles.json` puis
  `fr.json` (`apps/app2/nuxt.config.ts`). `benevoles.json` copie les clés que le layer emprunte
  aux fichiers communs d'app1, et reformule pour Flowvent (« événement ») celles qui parlent
  d'édition ou de convention. Une clé nouvelle du layer prise dans un fichier commun d'app1 doit
  y être ajoutée : `test/unit/outillage/flowvent-libelles-benevoles.test.ts` la nomme sinon.
- **Rendu serveur** : le store de Flowvent passe par `useRequestFetch`, sinon l'appel part sans
  cookie et l'organisateur reçoit un 404 sur la page non publique de ses propres bénévoles.
- **Tâches planifiées** (rappels de créneau, nettoyage des échanges) : programmées dans Flowvent au
  lot 10, en production seulement. Un nom de tâche erroné ne fait rien échouer — les rappels ne
  partiraient pas, en silence : `flowvent-taches-planifiees.test.ts` vérifie le catalogue.

- **Politique de confidentialité de Flowvent** : mise à jour au lot 7b — candidature, engagement,
  qui y a accès (organisateurs, responsables d'équipe, pseudo et photo pour les échanges), Gravatar.
  À reprendre si le formulaire demande un champ nouveau.
- **« Mes candidatures de bénévole »** (`/profile/mes-candidatures-benevole`) vit dans le layer
  depuis le lot 9 : les deux apps la servent. Lieu : « ville, pays » si le port `eventScope` les
  fournit (app1), sinon `location` (Flowvent). Réglage `benevoles.messagerie` : sans messagerie,
  pas de bouton « Contacter » (ni ici, ni sur la page bénévole).
- **Statut des événements** : Flowvent n'a pas de notion de publication ; ses événements sont créés
  `PUBLISHED`. À revoir s'il en gagne une.

## Les lots

| Lot   | Contenu                                                                                                                                                                                                                                                     | Touche app1 ?                                                         |
| ----- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| 1 ✅  | Famille 1 déplacée dans le layer, alias `#volunteers` (#927)                                                                                                                                                                                                | oui, imports seulement                                                |
| 2 ✅  | Famille 2 dans le nouveau layer `layers/core`, alias `#core` (#928)                                                                                                                                                                                         | oui, imports seulement                                                |
| 3 ✅  | Derniers utilitaires bénévoles et interface des ports dans le layer ; contrat d'hôte écrit                                                                                                                                                                  | oui, imports seulement                                                |
| 4a ✅ | Helpers serveur génériques dans `layers/core/server/socle`, réexportés par app1 (#930)                                                                                                                                                                      | oui, réexports                                                        |
| 4b ✅ | App2 étend `layers/core` ; ses copies réduites deviennent des réexports                                                                                                                                                                                     | non                                                                   |
| 3b ✅ | Lectures d'`Edition` revenues dans le layer depuis l'étape 0bis : fuseau et nom via `eventScope`, droits via `organizers`                                                                                                                                   | oui                                                                   |
| 3c ✅ | Fuseau promu sur `Event` (migrations app1 non destructives) ; repas optionnels (`MealsPort.disponible`)                                                                                                                                                     | oui                                                                   |
| 4c ✅ | Schéma de Flowvent : 14 modèles bénévoles, `Notification`, `Organizer` + `EditionOrganizer`, `Event` (fin, statut, fuseau), champs personnels de `User` — migration non destructive                                                                         | non                                                                   |
| 5a ✅ | `auth-utils` dans `layers/core`, réexporté par app1 (#935)                                                                                                                                                                                                  | oui, réexport                                                         |
| 5b ✅ | Flowvent implémente le contrat d'hôte, câble les 8 ports, étend `ui` + `volunteers` (pages écartées), dépendances npm du layer                                                                                                                              | non (déplacement de `team-slot-helpers`)                              |
| 6a ✅ | Composants `Ui*` du layer bénévoles dans `layers/ui` (#938)                                                                                                                                                                                                 | oui, déplacement                                                      |
| 6c ✅ | `useNotificateur`, `useParticipantTypes` → `ui` ; `useDateFormat`, table des emoji → `core` (#939)                                                                                                                                                          | oui, déplacement                                                      |
| 7a ✅ | En-tête de gestion et registre des modules, `MarkdownEditor`, `useImageUrl`, tri et colonnes dans l'URL, `useFermetureProtegee`, `useModeClairTemporaire` → `ui` ; `filtres-url` → `core` ; `useContactResponsablesBenevoles` → `volunteers` (#940)         | oui, déplacement                                                      |
| 7b ✅ | Écran de gestion de Flowvent : pages sous `/events/[id]`, barre latérale, `EditionHeader` propre, mode externe retiré, `nuxt-qrcode`, politique de confidentialité                                                                                          | oui : `config.vue` passe par le store, `CarteRepliable` (hydratation) |
| 8 ✅  | Libellés de Flowvent (fichiers du layer + `benevoles.json`), billetterie et organisateurs masqués (#942)                                                                                                                                                    | non                                                                   |
| 9 ✅  | « Mes candidatures de bénévole » dans le layer (servie par les deux apps), réglage `messagerie`, fin d'événement absente = jour du début                                                                                                                    | oui : page déplacée, API (repli de la date de fin)                    |
| 10    | Tâches planifiées du layer (rappels de créneau, échanges expirés) programmées dans Flowvent : `server/plugins/planificateur.ts`, catalogue `server/utils/taches-planifiees.ts`, `nitro.experimental.tasks`, en production seulement (ou `ENABLE_CRON=true`) | non                                                                   |

Chaque lot touchant app1 est un **déplacement sans changement de comportement**, prouvé par ses
suites de tests (unitaires et Nuxt) et par le serveur de dev.
