# Système de Sauvegarde de Base de Données

Le système de sauvegarde permet aux super administrateurs de créer, gérer et restaurer des sauvegardes complètes de la base de données MySQL.

## Vue d'ensemble

Le système de sauvegarde utilise les outils natifs MySQL (`mysqldump` et `mysql`) intégrés dans le conteneur Docker de l'application pour assurer une compatibilité et une fiabilité maximales.

## Fonctionnalités

### 1. Création de sauvegarde

- **Format** : Fichiers SQL générés avec `mysqldump`
- **Contenu** : Sauvegarde complète incluant structure et données
- **Options** : `--single-transaction`, `--routines`, `--triggers`, `--events`
- **Nommage** : `backup-YYYY-MM-DDTHH-mm-ss-sssZ.sql`

### 2. Liste des sauvegardes

- Affichage de toutes les sauvegardes disponibles
- Informations : nom, date de création, taille
- Tri par date (plus récent en premier)

### 3. Restauration

- **Depuis fichier existant** : Sélection d'une sauvegarde stockée
- **Upload de fichier** : Import d'un fichier SQL externe
- **Validation** : Vérification du format .sql
- **Sécurité** : Utilisation de fichiers temporaires

### 4. Téléchargement

- Export local des fichiers de sauvegarde
- Headers HTTP appropriés pour le téléchargement

### 5. Suppression

- Suppression sécurisée des sauvegardes obsolètes
- Confirmation utilisateur requise

## Sauvegarde automatique

Chaque nuit, la tâche `sauvegarde-automatique` (`layers/backup/server/tasks/`) fait la même archive
que le bouton : la base et les fichiers déposés. Elle tourne sur app1 à 3 h 45 et sur Flowvent à
4 h 05, heure de Paris.

- **Copies gardées** : `SAUVEGARDES_AUTO_CONSERVEES`, 7 en production et 2 en release. `0` éteint la
  tâche.
- **Purge** : après une réussite seulement, et sur les seuls fichiers nommés
  `<site>-<environnement>-auto-<date>.tar.gz`. Une sauvegarde manuelle ou importée n'est jamais
  effacée.
- **Disque** : la sauvegarde est refusée s'il ne doit pas rester 500 Mo libres après elle. Cela vaut
  aussi pour le bouton.
- **Échec** : chaque administrateur reçoit une notification ; le détail est dans les journaux
  (`[CRON sauvegarde-automatique]`).
- **Restauration en cours** : aucune sauvegarde n'est faite, la base étant à moitié écrite.

⚠️ Les archives restent sur le même serveur que la base. Elles protègent d'une erreur ou d'une
migration ratée, pas de la perte du serveur : téléchargez-en une régulièrement.

## Architecture technique

### APIs disponibles

#### `POST /api/admin/backup/create`

Crée une nouvelle sauvegarde de la base de données.

**Réponse :**

```json
{
  "success": true,
  "filename": "backup-2025-01-15T10-30-00-000Z.sql",
  "path": "/app/backup/backup-2025-01-15T10-30-00-000Z.sql",
  "size": 1024000
}
```

#### `GET /api/admin/backup/list`

Retourne la liste des sauvegardes disponibles.

**Réponse :**

```json
[
  {
    "filename": "backup-2025-01-15T10-30-00-000Z.sql",
    "createdAt": "2025-01-15T10:30:00.000Z",
    "size": 1024000
  }
]
```

#### `POST /api/admin/backup/restore`

Restaure la base de données depuis une sauvegarde.

**Corps de la requête (fichier existant) :**

```json
{
  "filename": "backup-2025-01-15T10-30-00-000Z.sql"
}
```

**Corps de la requête (upload):** `multipart/form-data` avec fichier .sql

#### `GET /api/admin/backup/download?filename=xxx.sql`

Télécharge un fichier de sauvegarde.

#### `DELETE /api/admin/backup/delete`

Supprime un fichier de sauvegarde.

**Corps de la requête :**

```json
{
  "filename": "backup-2025-01-15T10-30-00-000Z.sql"
}
```

### Permissions

- **Accès** : Super administrateurs uniquement (`isGlobalAdmin = true`)
- **Vérification** : `requireGlobalAdminWithDbCheck()`
- **Middleware** : `['auth-protected', 'super-admin']`

### Stockage

- **Répertoire** : `/app/backup/` dans le conteneur
- **Volume Docker** : Persistance via volumes Docker
- **Format** : Fichiers .sql standard MySQL

## Configuration Docker

Le système nécessite l'installation de `default-mysql-client` dans le conteneur :

```dockerfile
RUN apt-get update && apt-get install -y curl openssl default-mysql-client && rm -rf /var/lib/apt/lists/*
```

Cette modification est appliquée aux stages `base` et `runtime` du Dockerfile.

## Interface utilisateur

### Page d'administration

- **URL** : `/admin/backup`
- **Accès** : Lien depuis `/admin`
- **Fonctionnalités** :
  - Bouton "Créer une sauvegarde"
  - Bouton "Importer une sauvegarde"
  - Liste des sauvegardes avec actions (Restaurer, Télécharger, Supprimer)
  - Modal de confirmation pour les restaurations

### Gestion des erreurs

- Validation des formats de fichiers
- Messages d'erreur explicites
- Gestion des timeouts et des erreurs de connexion
- Logs détaillés pour le debugging

## Sécurité

### Mesures de protection

- **Authentification** : Vérification super admin obligatoire
- **Validation** : Contrôle strict des formats de fichiers
- **Isolation** : Utilisation de fichiers temporaires
- **Nettoyage** : Suppression automatique des fichiers temporaires
- **Logs** : Traçabilité de toutes les opérations

### Bonnes pratiques

- Les mots de passe ne sont jamais exposés dans les logs
- Les fichiers temporaires sont supprimés après usage
- Les opérations sont atomiques via les outils MySQL natifs
- Gestion appropriée des erreurs et des timeouts

## Limitations

### Taille des sauvegardes

- **Création** : écrite sur le disque en flux, sans plafond autre que la place libre
- **Restauration depuis un fichier envoyé** : 100 Mo

### Concurrence

- Une seule sauvegarde à la fois : une seconde demande reçoit le résultat de la première
- Aucune sauvegarde pendant une restauration
- Les opérations de lecture (liste, téléchargement) peuvent être simultanées

## Maintenance

### Nettoyage périodique

Les sauvegardes automatiques se purgent seules. Les autres sont à supprimer à la main quand elles ne servent plus.

### Monitoring

- Surveillance de l'espace disque disponible
- Vérification de l'intégrité des sauvegardes créées
- Logs des opérations de sauvegarde/restauration

## Dépannage

### Erreurs communes

#### "mysqldump: not found"

- **Cause** : Outils MySQL non installés dans le conteneur
- **Solution** : Reconstruire l'image Docker avec les modifications

#### "Access denied for user"

- **Cause** : Configuration de connexion incorrecte
- **Solution** : Vérifier la variable `DATABASE_URL`

#### « Espace disque insuffisant »

- **Cause** : pas assez de place pour le dump, l'archive et la marge de 500 Mo
- **Solution** : supprimer d'anciennes sauvegardes, ou libérer de la place sur l'hôte

### Debugging

- Vérifier les logs du conteneur : `npm run app1:docker:dev:logs`
- Vérifier les permissions des fichiers dans `/app/backup/`
