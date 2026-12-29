/**
 * L'icône de l'application d'un événement, fabriquée une fois puis gardée en mémoire.
 *
 * Elle est publique et demandée sans session, par chaque téléphone qui installe l'application : la
 * retailler à chaque appel occupait le serveur pour rendre toujours la même image.
 */
import { stat } from 'node:fs/promises'

import sharp from 'sharp'

/** Quatre variantes par événement ; au-delà, la plus anciennement servie est oubliée. */
const ICONES_GARDEES = 64
const icones = new Map<string, Promise<Buffer>>()

async function fabriquer(chemin: string, taille: number, masquable: boolean): Promise<Buffer> {
  // Zone sûre des lanceurs Android, qui découpent l'icône en cercle ou en goutte : 80 %.
  const interieur = masquable ? Math.round(taille * 0.8) : taille
  let image = sharp(chemin).rotate().resize(interieur, interieur, { fit: 'cover' })
  if (masquable) {
    const marge = Math.floor((taille - interieur) / 2)
    image = image.extend({
      top: marge,
      bottom: taille - interieur - marge,
      left: marge,
      right: taille - interieur - marge,
      background: '#ffffff',
    })
  }
  return image.png().toBuffer()
}

/**
 * Le PNG à la taille demandée. Lève si l'image est absente ou illisible.
 *
 * La date et le poids du fichier font partie de la clé : une image remplacée est refaite aussitôt,
 * même si elle garde son nom.
 */
export async function iconeDeLEvenement(
  chemin: string,
  taille: number,
  masquable: boolean
): Promise<Buffer> {
  const { mtimeMs, size } = await stat(chemin)
  const cle = [chemin, mtimeMs, size, taille, masquable].join('|')

  // La promesse est gardée, et non son résultat : des demandes simultanées partagent un calcul.
  const icone = icones.get(cle) ?? fabriquer(chemin, taille, masquable)
  icones.delete(cle)
  icones.set(cle, icone)
  if (icones.size > ICONES_GARDEES) icones.delete(icones.keys().next().value!)

  try {
    return await icone
  } catch (erreur) {
    // Un échec ne se garde pas : la demande suivante réessaie.
    icones.delete(cle)
    throw erreur
  }
}
