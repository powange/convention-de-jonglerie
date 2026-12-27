/**
 * Affiche d'un événement Flowvent : même circuit que la photo de profil (photo-de-profil.ts).
 *
 * 1. L'image est déposée dans `temp/events/<id>/` (POST /api/files/edition), et le formulaire n'en
 *    garde que l'URL temporaire.
 * 2. À l'enregistrement des informations de l'événement, elle passe dans `events/<id>/` ; la base
 *    garde le chemin PUBLIC (`/uploads/events/<id>/<fichier>`), que la page publique affiche tel
 *    quel. L'ancienne affiche est effacée une fois la base écrite, jamais avant (image-deposee.ts).
 *
 * Un dépôt abandonné est effacé au bout d'une heure par la tâche `cleanup-temp-uploads`.
 */
import { effacerImage, imageInchangee, rangerDepot } from './image-deposee'

import type { ImagePreparee } from './image-deposee'

export const dossierTemporaireAffiche = (eventId: number) => `temp/events/${eventId}`
export const dossierAffiche = (eventId: number) => `events/${eventId}`

/** Un nom de fichier de NOTRE stockage : ni URL, ni remontée de dossier. */
function nomSur(valeur: string): boolean {
  return !!valeur && !valeur.includes('://') && !valeur.includes('..') && !valeur.includes('/')
}

/** Le nom de fichier d'une URL `/uploads/<dossier>/<nom>`, ou `null` si elle n'en vient pas. */
function nomDans(url: string | null | undefined, dossier: string): string | null {
  const prefixe = `/uploads/${dossier}/`
  if (!url?.startsWith(prefixe)) return null
  const nom = url.slice(prefixe.length)
  return nomSur(nom) ? nom : null
}

/**
 * Prépare ce que l'enregistrement doit écrire dans `imageUrl` :
 * - `undefined` : pas de changement demandé ;
 * - `null` : retrait ;
 * - la valeur déjà en base : inchangée ;
 * - une URL temporaire de CET événement : rangée dans son dossier définitif.
 * Toute autre valeur est refusée : on n'enregistre pas une URL arbitraire comme affiche.
 *
 * Rien n'est effacé ici : l'ancienne affiche part avec `conclure`, après l'écriture en base.
 */
export async function afficheAEnregistrer(
  demandee: string | null | undefined,
  actuelle: string | null,
  eventId: number
): Promise<ImagePreparee> {
  if (demandee === undefined || demandee === actuelle) return imageInchangee(demandee)

  const definitif = dossierAffiche(eventId)
  const effacerActuelle = () => effacerImage(nomDans(actuelle, definitif), definitif)
  if (demandee === null || demandee === '') {
    return { ...imageInchangee(null), conclure: effacerActuelle }
  }

  const temporaire = dossierTemporaireAffiche(eventId)
  const depot = nomDans(demandee, temporaire)
  if (!depot) throw createError({ status: 400, message: 'Affiche déposée invalide' })
  const nom = await rangerDepot(depot, temporaire, definitif)
  if (!nom) {
    throw createError({ status: 400, message: 'Affiche déposée introuvable, déposez-la à nouveau' })
  }
  return {
    valeur: `/uploads/${definitif}/${nom}`,
    conclure: async () => {
      await effacerImage(depot, temporaire)
      await effacerActuelle()
    },
    annuler: () => effacerImage(nom, definitif),
  }
}

/**
 * Le chemin sur le disque d'une image définitive de l'événement (affiche, icône de l'application),
 * ou `null` si l'URL ne désigne pas un fichier de son dossier.
 */
export function fichierDeLEvenement(
  url: string | null | undefined,
  eventId: number
): string | null {
  const nom = nomDans(url, dossierAffiche(eventId))
  return nom ? getFileLocally(nom, dossierAffiche(eventId)) : null
}
