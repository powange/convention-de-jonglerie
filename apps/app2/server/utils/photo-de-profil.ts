/**
 * Photo de profil de Flowvent : même circuit qu'app1 (apps/app1/server/api/profile/update.put.ts).
 *
 * 1. L'image est déposée dans `temp/profiles/<id>/` (POST /api/files/profile), et l'interface
 *    n'en garde que l'URL temporaire.
 * 2. À l'enregistrement du profil, elle passe dans `profiles/<id>/` ; la base ne garde que le NOM
 *    du fichier, et l'ancienne photo est effacée une fois la base écrite, jamais avant
 *    (image-deposee.ts).
 *
 * Une photo reprise de Google ou Facebook est une URL absolue : elle n'est pas sur notre disque et
 * ne s'efface pas.
 */
import { effacerImage, imageInchangee, rangerDepot } from './image-deposee'

import type { ImagePreparee } from './image-deposee'

export const dossierTemporaire = (userId: number) => `temp/profiles/${userId}`
export const dossierDefinitif = (userId: number) => `profiles/${userId}`

/** Un nom de fichier de NOTRE stockage : ni URL, ni remontée de dossier. */
function estUnFichierDeNotreStockage(valeur: string | null | undefined): valeur is string {
  return !!valeur && !valeur.includes('://') && !valeur.includes('..') && !valeur.includes('/')
}

/**
 * Prépare ce que l'enregistrement du profil doit écrire dans `profilePicture`.
 *
 * - `undefined` : pas de changement demandé ;
 * - `null` : retrait ;
 * - une URL temporaire : nouvelle photo, rangée dans son dossier définitif ;
 * - la valeur déjà en base (nom de fichier ou URL Google/Facebook) : inchangée.
 *
 * Toute autre valeur est refusée : on n'enregistre pas une URL arbitraire comme photo. Rien n'est
 * effacé ici : l'ancienne photo part avec `conclure`, après l'écriture en base.
 */
export async function photoAEnregistrer(
  demandee: string | null | undefined,
  actuelle: string | null,
  userId: number
): Promise<ImagePreparee> {
  if (demandee === undefined || demandee === actuelle) return imageInchangee(demandee)

  const definitif = dossierDefinitif(userId)
  const effacerActuelle = () =>
    effacerImage(estUnFichierDeNotreStockage(actuelle) ? actuelle : null, definitif)
  if (demandee === null) return { ...imageInchangee(null), conclure: effacerActuelle }
  if (!demandee.startsWith('/uploads/temp/')) {
    throw createError({ status: 400, message: 'Photo de profil invalide' })
  }

  const temporaire = dossierTemporaire(userId)
  const prefixe = `/uploads/${temporaire}/`
  const depot = demandee.startsWith(prefixe) ? demandee.slice(prefixe.length) : ''
  if (!estUnFichierDeNotreStockage(depot)) {
    throw createError({ status: 400, message: 'Photo déposée invalide' })
  }
  const nom = await rangerDepot(depot, temporaire, definitif)
  if (!nom) {
    throw createError({ status: 400, message: 'Photo déposée introuvable, déposez-la à nouveau' })
  }
  return {
    valeur: nom,
    conclure: async () => {
      await effacerImage(depot, temporaire)
      await effacerActuelle()
    },
    annuler: () => effacerImage(nom, definitif),
  }
}
