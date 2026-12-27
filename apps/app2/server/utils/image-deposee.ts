/**
 * Remplacer une image déposée (affiche, icône, photo de profil) sans jamais perdre celle qui est
 * affichée : la nouvelle est rangée, la base est écrite, PUIS l'ancienne est effacée.
 *
 * L'ordre inverse laissait un lien mort dès que l'écriture en base échouait : l'ancienne image
 * n'existait plus, et la base la désignait encore.
 */
import { readFile } from 'node:fs/promises'

export interface ImagePreparee {
  /** Ce qu'il faut écrire en base ; `undefined` : ne rien changer. */
  valeur: string | null | undefined
  /** La base est écrite : l'ancienne image et le dépôt temporaire peuvent partir. */
  conclure: () => Promise<void>
  /** La base n'a pas été écrite : la nouvelle image part, le dépôt reste, on peut réessayer. */
  annuler: () => Promise<void>
}

const rien = async () => {}

/** Rien à ranger ni à effacer. */
export const imageInchangee = (valeur: string | null | undefined): ImagePreparee => ({
  valeur,
  conclure: rien,
  annuler: rien,
})

/** N'échoue jamais : un fichier orphelin vaut mieux qu'un enregistrement refusé. */
export async function effacerImage(nom: string | null, dossier: string) {
  if (!nom) return
  try {
    await deleteFile(nom, dossier)
  } catch (erreur) {
    console.warn(`[image] fichier non effacé (${dossier}/${nom}) :`, erreur)
  }
}

/** Copie un dépôt temporaire dans son dossier définitif et rend son nouveau nom, ou `null`. */
export async function rangerDepot(
  nom: string,
  temporaire: string,
  definitif: string
): Promise<string | null> {
  const contenu = await readFile(getFileLocally(nom, temporaire)).catch(() => null)
  if (!contenu) return null
  return storeFileLocally(
    {
      name: nom,
      // L'extension vient du nom : le type MIME de l'URL de données n'est pas relu.
      content: `data:application/octet-stream;base64,${contenu.toString('base64')}`,
      size: String(contenu.length),
      type: 'application/octet-stream',
      lastModified: String(Date.now()),
    },
    8,
    definitif
  )
}

/**
 * Prépare les images dans l'ordre, écrit la base avec leurs valeurs, puis efface ce qu'elles
 * remplacent. Au premier échec, tout ce qui a été rangé repart et l'erreur est rendue telle quelle.
 */
export async function enregistrerAvecImages<T>(
  preparations: (() => Promise<ImagePreparee>)[],
  ecrire: (valeurs: ImagePreparee['valeur'][]) => Promise<T>
): Promise<T> {
  const images: ImagePreparee[] = []
  let ecrit: T
  try {
    for (const preparer of preparations) images.push(await preparer())
    ecrit = await ecrire(images.map((image) => image.valeur))
  } catch (erreur) {
    for (const image of images) await image.annuler()
    throw erreur
  }
  for (const image of images) await image.conclure()
  return ecrit
}
