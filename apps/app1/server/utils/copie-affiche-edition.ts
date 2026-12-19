import { readFile } from 'fs/promises'

/** Le type à déclarer pour le fichier recopié, d'après son extension. */
function typeDuFichier(nom: string): string {
  const extension = nom.split('.').pop()?.toLowerCase()
  switch (extension) {
    case 'jpg':
    case 'jpeg':
      return 'image/jpeg'
    case 'webp':
      return 'image/webp'
    case 'gif':
      return 'image/gif'
    case 'svg':
      return 'image/svg+xml'
    default:
      return 'image/png'
  }
}

/**
 * Recopie le FICHIER de l'affiche d'une édition dans le dossier d'une autre, et rend le nom du
 * nouveau fichier — ou `null` si la copie a échoué.
 *
 * ⚠️ Recopier seulement le nom ferait pointer les deux éditions vers le même fichier, rangé sous
 * `editions/<source>` : remplacer ou supprimer l'affiche de l'une effacerait celle de l'autre, et
 * supprimer l'édition source la ferait disparaître de la copie.
 *
 * Même chemin que `moveTemporaryFile` (lecture locale puis `storeFileLocally`), pour que le
 * fichier atterrisse au même endroit qu'une affiche déposée à la main.
 */
export async function copierAfficheEdition(
  imageUrl: string,
  sourceId: number,
  copieId: number
): Promise<string | null> {
  try {
    const nom = imageUrl.split('/').pop()
    if (!nom) return null

    // L'affiche est stockée par son seul nom de fichier, sous `editions/<id>`. Une URL complète
    // (`/uploads/editions/<id>/<nom>`) désigne le même endroit.
    const dossier = imageUrl.includes('/')
      ? imageUrl
          .replace(/^\/uploads\//, '')
          .split('/')
          .slice(0, -1)
          .join('/')
      : `editions/${sourceId}`

    const chemin = getFileLocally(nom, dossier)
    if (!chemin) return null

    const contenu = await readFile(chemin)
    if (!contenu.length) return null

    const type = typeDuFichier(nom)
    const dataUrl = `data:${type};base64,${contenu.toString('base64')}`

    return await storeFileLocally(
      {
        name: nom,
        content: dataUrl,
        size: dataUrl.length.toString(),
        type,
        lastModified: Date.now().toString(),
      },
      8,
      `editions/${copieId}`
    )
  } catch (error) {
    console.warn(`Affiche de l'édition ${sourceId} non recopiée vers ${copieId} :`, error)
    return null
  }
}
