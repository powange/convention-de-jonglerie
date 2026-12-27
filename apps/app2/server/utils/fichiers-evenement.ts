/**
 * Les fichiers d'un événement supprimé : la base efface ses lignes en cascade, le disque non.
 *
 * L'effacement est DÉFINITIF. Les chemins ne sont donc construits qu'à partir d'identifiants
 * numériques, jamais d'une URL lue en base, et chaque dossier est nommé en entier.
 */
import { rm, rmdir } from 'node:fs/promises'
import { join } from 'node:path'

import { dossierAffiche } from './affiche-evenement'

/**
 * Supprime l'affiche et l'icône, les visuels des spectacles, les justificatifs des artistes et de
 * la trésorerie. Les dépôts de `temp/` partent d'eux-mêmes (tâche `cleanup-temp-uploads`).
 *
 * À appeler APRÈS la suppression en base. Ne lève jamais : l'événement n'existe déjà plus.
 */
export async function supprimerFichiersDeLEvenement(eventId: number, spectacles: number[]) {
  // Un identifiant absent ferait viser le dossier parent, donc tous les événements.
  if (![eventId, ...spectacles].every((id) => Number.isSafeInteger(id) && id > 0)) {
    console.error('[fichiers] identifiant invalide, rien n’est effacé', eventId, spectacles)
    return
  }
  const racine = process.env.NUXT_FILE_STORAGE_MOUNT || '/uploads'
  // L'événement tient lieu de convention dans le chemin des justificatifs.
  const convention = join(racine, 'conventions', String(eventId))
  const dossiers = [
    join(racine, dossierAffiche(eventId)),
    join(convention, 'editions', String(eventId)),
    ...spectacles.map((id) => join(racine, 'shows', String(id))),
  ]
  for (const dossier of dossiers) {
    await rm(dossier, { recursive: true, force: true }).catch((erreur) =>
      console.warn('[fichiers] dossier non effacé', dossier, erreur)
    )
  }
  // Les deux parents, seulement s'ils sont vides : `rmdir` refuse les autres.
  await rmdir(join(convention, 'editions')).catch(() => {})
  await rmdir(convention).catch(() => {})
}
