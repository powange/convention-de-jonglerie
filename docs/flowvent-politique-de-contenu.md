# Flowvent : la politique de contenu

Chaque page de Flowvent déclare d'où elle peut charger scripts, styles, images et cadres (CSP). Un
script glissé dans une page par une faille d'affichage n'y figurerait pas.

**Elle est aujourd'hui en signalement seulement** : le navigateur ne bloque rien, il rapporte ce qu'il
aurait bloqué.

| Rôle                               | Fichier                                            |
| ---------------------------------- | -------------------------------------------------- |
| Les origines autorisées            | `apps/app2/server/utils/politique-de-contenu.ts`   |
| La pose sur les pages, et le jeton | `apps/app2/server/plugins/politique-de-contenu.ts` |
| La réception des signalements      | `apps/app2/server/api/signalements-csp.post.ts`    |

## Lire les signalements

Administration → Erreurs, « Politique de contenu : … bloquerait … ». Une ligne par blocage distinct tant
qu'elle n'est pas marquée traitée, sans notification. Les paramètres et les jetons des adresses ne
sont pas enregistrés ; les extensions du navigateur sont ignorées.

La route est ouverte à tous, le navigateur l'appelant sans session : un signalement isolé et étrange
peut être inventé. Au-delà de cent lignes ouvertes, elle n'écrit plus.

## Ajouter une origine

Quand un écran charge quelque chose d'un autre site, l'ajouter à la bonne directive. Pour un script,
donner l'adresse exacte du fichier et jamais tout un CDN.

Le parcours complet (`docs/flowvent-parcours-complet.md`) échoue au moindre signalement sur les pages
qu'il traverse. La politique n'est pas posée en développement, où Vite injecte ses propres scripts.

## L'appliquer

Après quelques semaines sans signalement légitime, changer `EN_TETE_POLITIQUE` en
`Content-Security-Policy`. À vérifier alors à la main : la connexion Google, la vidéo d'une candidature
d'artiste, la carte Google My Maps et le scan d'un billet.
