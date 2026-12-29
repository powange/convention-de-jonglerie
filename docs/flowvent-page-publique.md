# Flowvent — page publique d'un événement

Le pendant, dans Flowvent (app2), de la page d'une édition d'app1 (`/editions/:id`) : ce que
l'organisateur choisit de montrer au public.

## Ce qui existe (27/11/2026)

- **`/events/<publicId>`** se lit **sans connexion** quand l'organisateur a rendu la page publique.
  Elle montre l'affiche, le nom, les dates, le nom du lieu et l'adresse (avec un lien « Voir sur la
  carte » vers OpenStreetMap), la description, les liens (site officiel, billetterie, Facebook,
  Instagram), et une section « Participer » : devenir bénévole (si la page bénévoles est publique
  ou les candidatures ouvertes), les appels à spectacles publics ou clos, la billetterie en ligne.
- L'équipe d'organisation y voit en plus « Gérer l'événement », et un **aperçu** marqué « visible
  de l'équipe seulement » tant que la page n'est pas publique.
- Un événement **annulé** (statut `CANCELLED`) l'annonce en tête de page.
- API : `GET /api/events/:id/public`, règle d'accès de `resoudreEvenement`
  (`server/utils/evenement-public.ts`) : `pagePublique` ouvre l'événement à tous, comme une page
  bénévoles publique ou un appel à spectacles en ligne. Sinon 404, l'existence ne se devine pas.

### Moteurs de recherche et aperçus de partage

Tout est écrit dans `apps/app2/shared/referencement.ts`.

- **Production seulement** : ailleurs (`NUXT_ENV: 'release'`, développement), chaque réponse porte
  `X-Robots-Tag: noindex, nofollow` et `/sitemap.xml` répond 404.
- **`/sitemap.xml`** ne liste que l'accueil, les tarifs et la politique de confidentialité.
- **Un événement, même publié, ne se trouve que par son lien** (décision du 29/12/2026) :
  `/events/**` et `/shows-call/**` portent `X-Robots-Tag: noindex, nofollow`. Son organisateur peut
  **autoriser les moteurs de recherche** (`Event.indexationAutorisee`, éteint par défaut, proposé une
  fois la page publique) : la page et ses sous-pages publiques deviennent indexables, sans entrer
  dans le plan du site. Un moteur ne les découvre donc que si leur lien est publié ailleurs.
- Les aperçus de partage s'affichent dans tous les cas. Un appel à spectacles « Public » reste listé
  dans Flowvent même (`/shows-call/open`), au choix de l'organisateur.
- **Adresse canonique** sur une liste fermée de pages publiques, sans paramètres d'adresse.
- **Image d'aperçu** : l'affiche de l'événement, sinon `public/partage.png` (1200 × 630 ;
  incrémenter `?v=` si elle change).

## Côté gestion (« Informations de l'événement »)

- **Lieu** : nom du lieu, adresse, complément, code postal, ville, pays.
- **Page publique** : l'interrupteur (fermée par défaut, pour qu'aucun événement en préparation ne
  s'expose seul), l'affiche, et les quatre liens (validés : `http://` ou `https://`).
- L'affiche suit le circuit de la photo de profil (`server/utils/affiche-evenement.ts`) : dépôt
  temporaire (`POST /api/files/edition`, réservé à qui peut modifier l'événement), rangée dans
  `events/<id>/` à l'enregistrement, ancienne effacée. Le domaine `events/` est public dans la route
  `/uploads`.

## Ajouté depuis

- **Contact public** (27/11) : e-mail de contact affiché sur la page.
- **Coordonnées GPS** (27/11) : calculées depuis l'adresse (Nominatim), corrigeables, et une carte
  du lieu sur la page publique.
- **FAQ** (27/11) : le layer `faq` branché ; une carte « Questions fréquentes » mène à
  `/events/<id>/faq` quand la FAQ est active, publique et a au moins une question publiée.

- **Programme** (27/11) : le programme d'app1 sorti dans `layers/program` ; une carte
  « Programme » mène à `/events/<id>/program` quand il est publié.

- **Carte du site publique** (27/11) : la page publique de la carte d'app1 et son export KML
  rejoignent `layers/map` ; une carte « Carte du site » mène à `/events/<id>/map` quand la carte
  est publique.

## Ce qui manque encore côté gestion

Par ordre d'intérêt pour la page publique.

| Manque                                    | Ce que fait app1                                                     | Dans Flowvent                                                                                              |
| ----------------------------------------- | -------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| **Tarifs de la billetterie**              | billetterie intégrée                                                 | le layer billetterie a un endpoint public des tarifs (`tiers/public`) : il pourrait s'afficher sur la page |
| **Services et équipements**               | ~25 cases (accessibilité PMR, camping, restauration, toilettes, CB…) | rien                                                                                                       |
| **Statut de l'événement**                 | publié, hors ligne, annulé                                           | la colonne existe, la page sait afficher « annulé », mais rien ne permet de le choisir (audit, constat G1) |
| **Organisateurs affichés**                | liste des organisateurs sur la page                                  | rien (choix à faire : montrer l'équipe ou non)                                                             |
| **Covoiturage, ateliers, objets trouvés** | onglets dédiés (layers `carpool`, `workshops`, `lost-found`)         | layers présents dans le dépôt, non branchés                                                                |

Dès que deux de ces sections existent (programme, carte), la page gagnera des **onglets**, comme
celle d'une édition d'app1.

**Défaut connu** : supprimer un événement ne supprime pas son affiche du disque (fichier orphelin).

## Onglets

Depuis le 27/11 : Informations, Programme, Carte du site, FAQ, Bénévoles — chacun seulement s'il
est publié (`EvenementOnglets`, sur la page de l'événement et dans `EditionHeader`).
