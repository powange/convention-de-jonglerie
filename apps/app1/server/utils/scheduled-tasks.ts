/**
 * Catalogue des tâches planifiées.
 *
 * **Source unique.** Trois listes se maintenaient à la main — les fichiers de `server/tasks/`, la
 * liste affichée dans l'administration, et la liste blanche d'exécution manuelle — et elles ont
 * divergé : `cleanup-empty-conversations` s'affichait sans pouvoir être lancée (400 « Tâche
 * invalide » relevé en production), et `task-deadlines-reminders` n'apparaissait nulle part alors
 * qu'elle tournait. Les deux points d'API lisent désormais ce tableau.
 *
 * Ce qu'il reste à tenir à jour en ajoutant une tâche : ce catalogue, et l'appel à `planifier`
 * dans `server/plugins/scheduler.ts`. Un test compare les deux, dans les deux sens, expressions
 * cron comprises.
 */

/**
 * Le fuseau dans lequel les heures de ce catalogue sont exprimées.
 *
 * ## ⚠️ POURQUOI IL EST ÉCRIT QUELQUE PART (constat A6)
 *
 * Ce catalogue annonçait « Quotidien à 10h » et les `CronJob` ne recevaient **aucun** `timeZone` ;
 * ni l'image Docker ni les piles ne posent `TZ`. Les tâches partaient donc à l'heure **UTC du
 * conteneur** : « 9h » s'exécutait à 11 h en été française, « 2h du matin » à 4 h. L'écran
 * d'administration affichait des heures que personne ne pouvait vérifier.
 *
 * Une seule valeur ici, lue par le planificateur ET par les rappels d'échéance : c'est elle qui
 * fait que l'heure annoncée est l'heure réelle.
 */
export const FUSEAU_DES_TACHES = 'Europe/Paris'
export interface TachePlanifiee {
  /** Nom passé à `runTask`, identique au fichier de `server/tasks/`. */
  name: string
  description: string
  schedule: string
  cronExpression: string
  category: 'Notifications' | 'Maintenance'
}

export const TACHES_PLANIFIEES: TachePlanifiee[] = [
  {
    name: 'volunteer-reminders',
    description: 'Envoie des rappels aux bénévoles 30 minutes avant leurs créneaux',
    schedule: 'Chaque minute (vérifie les créneaux dans 30 min)',
    cronExpression: '* * * * *',
    category: 'Notifications',
  },
  {
    name: 'convention-favorites-reminders',
    /*
     * ⚠️ LA DESCRIPTION ANNONÇAIT CE QUE LA TÂCHE NE FAISAIT PAS — constat B4 : son corps était un
     * TODO qui n'envoyait rien. Et maintenant qu'elle envoie, elle couvre DEUX paliers et DEUX
     * populations, parce qu'elle appelle la règle que le point d'API d'administration portait déjà.
     * Une description qui reste en arrière du comportement est la moitié du défaut d'origine.
     */
    description:
      'Rappelle leur édition aux personnes qui l’ont mise en favori et aux bénévoles acceptés, 3 et 7 jours avant le début',
    schedule: 'Quotidien à 10h (heure de Paris)',
    cronExpression: '0 10 * * *',
    category: 'Notifications',
  },
  {
    name: 'task-deadlines-reminders',
    description:
      "Rappelle aux assignés les tâches dont l'échéance approche (J-7, J-3, J-1 et le jour même)",
    schedule: 'Quotidien à 9h (heure de Paris)',
    cronExpression: '0 9 * * *',
    category: 'Notifications',
  },
  {
    name: 'cleanup-expired-tokens',
    description: 'Nettoie les tokens de réinitialisation de mot de passe expirés',
    schedule: 'Quotidien à 2h (heure de Paris)',
    cronExpression: '0 2 * * *',
    category: 'Maintenance',
  },
  {
    name: 'cleanup-expired-swaps',
    description:
      "Ferme les demandes d'échange de créneau dont l'un des deux créneaux est déjà passé",
    schedule: 'Toutes les heures (à la 30e minute)',
    cronExpression: '30 * * * *',
    category: 'Maintenance',
  },
  {
    name: 'cleanup-temp-uploads',
    description: "Supprime les images abandonnées dans le dossier temporaire (plus d'une heure)",
    schedule: 'Toutes les heures (à la 15e minute)',
    cronExpression: '15 * * * *',
    category: 'Maintenance',
  },
  {
    name: 'purge-journal-erreurs',
    // Annoncée « mensuelle » jusqu'ici, alors que l'ordonnanceur la lance toutes les nuits — et
    // décrite comme ne supprimant que les erreurs résolues, alors qu'elle emporte aussi les
    // autres. Les deux mensonges portaient sur une suppression définitive.
    description: "Purge le journal d'erreurs : résolues après 30 jours, non résolues après 90",
    schedule: 'Quotidien à 3h (heure de Paris)',
    cronExpression: '0 3 * * *',
    category: 'Maintenance',
  },
  {
    name: 'sauvegarde-automatique',
    description:
      'Sauvegarde la base et les fichiers déposés, puis efface les plus anciennes sauvegardes automatiques',
    schedule: 'Quotidien à 3h45 (heure de Paris)',
    cronExpression: '45 3 * * *',
    category: 'Maintenance',
  },
  {
    name: 'cleanup-inactive-subscriptions',
    description: 'Nettoie les subscriptions push inactives',
    schedule: 'Quotidien à 4h (heure de Paris)',
    cronExpression: '0 4 * * *',
    category: 'Maintenance',
  },
  {
    name: 'cleanup-empty-conversations',
    description: 'Supprime les conversations sans messages créées il y a plus de 7 jours',
    schedule: 'Quotidien à 5h (heure de Paris)',
    cronExpression: '0 5 * * *',
    category: 'Maintenance',
  },
]
