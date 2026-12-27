# Flowvent : le parcours complet

Un test joue dans un navigateur ce qu'un organisateur fait en arrivant sur Flowvent, contre l'image de
production démarrée sur une base vide :

1. inscription, avec le code reçu par courriel ;
2. création d'un événement ;
3. refus d'un deuxième événement en formule gratuite, à l'écran et par le serveur ;
4. page introuvable pour un visiteur tant que l'événement n'est pas publié ;
5. invitation d'une organisatrice, activation de son compte, refus de ce qui dépasse ses droits ;
6. publication, puis visite sans compte ;
7. connexion avec le mot de passe choisi à l'invitation.

Il échoue aussi sur toute erreur JavaScript ou réponse 5xx rencontrée en chemin. Les migrations et le
démarrage de l'image sont donc éprouvés au passage.

## Le lancer

Depuis la racine du dépôt :

```bash
docker build -f apps/app2/Dockerfile --target runtime -t flowvent-parcours .
apps/app1/scripts/flowvent-jetable.sh demarrer flowvent-parcours
(cd apps/app1 && npm run test:flowvent)
apps/app1/scripts/flowvent-jetable.sh arreter
```

Les conteneurs, le réseau et la base lui sont propres : rien n'est partagé avec le développement.
Aucun courriel ne part, ils s'écrivent dans le journal du conteneur, où le test lit le code et le lien.

En CI, le job `image-flowvent` le joue sur toute PR qui touche Flowvent, un layer qu'il étend ou le
parcours lui-même.

## Ce qu'il ne couvre pas

Le paiement, la connexion Google, l'envoi réel des courriels, et le contenu des modules (bénévoles,
billetterie, repas, artistes, stock, trésorerie).

## Quand il échoue

Il fige l'existant : un échec dit que le comportement a changé, pas forcément qu'il est faux. Si le
changement est voulu, corriger le test dans la même PR.
