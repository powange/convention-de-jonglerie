# Flowvent : les écritures venues d'un autre site

Flowvent refuse (403) toute écriture qu'une page d'un autre site demanderait au nom d'une personne
connectée (CSRF). Les lectures passent : un lien vient souvent d'ailleurs.

- La règle : `apps/app2/server/utils/provenance.ts`
- Son application à toutes les routes : `apps/app2/server/middleware/00.provenance.ts`

## Pourquoi pas le jeton d'app1

App1 fait renvoyer un jeton par chaque page. Flowvent lit ce que le navigateur déclare lui-même
(`Sec-Fetch-Site`, sinon `Origin`). Les pages n'ont rien à envoyer : une page restée ouverte pendant un
déploiement continue d'enregistrer, et une montée de Nuxt n'y change rien.

Un sous-domaine voisin (`test.flowvent.org` vers `flowvent.org`) compte comme un autre site.

## Un refus à tort ?

Chaque refus laisse une ligne « Écriture refusée : … demandée depuis … » dans Administration → Erreurs.
Si l'origine affichée est bien celle du site, c'est que le proxy change l'hôte de la requête : vérifier
`NUXT_PUBLIC_SITE_URL`.

Un service extérieur qui appelle Flowvent (webhook) n'envoie pas ces en-têtes et passe : sa route doit
vérifier sa signature.
