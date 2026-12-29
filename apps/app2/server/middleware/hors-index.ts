import { estIndexable, evenementIndexable, montreUnEvenement } from '../../shared/referencement'

/**
 * Ce qui ne s'indexe pas : un événement, qui ne se trouve que par son lien tant que son organisateur
 * n'autorise pas les moteurs de recherche ; et, hors production, toute réponse, car le site de test
 * est accessible à tous.
 */
export default defineEventHandler(async (event) => {
  if (
    !estIndexable(process.env) ||
    (montreUnEvenement(event.path) && !(await autoriseParLOrganisateur(event.path)))
  ) {
    setResponseHeader(event, 'X-Robots-Tag', 'noindex, nofollow')
  }
})

async function autoriseParLOrganisateur(chemin: string): Promise<boolean> {
  const publicId = evenementIndexable(chemin)
  if (!publicId) return false
  // Une panne ici ne doit ni empêcher la page de s'afficher, ni l'ouvrir aux moteurs.
  const evenement = await prisma.event
    .findUnique({ where: { publicId }, select: { pagePublique: true, indexationAutorisee: true } })
    .catch(() => null)
  return !!evenement?.pagePublique && evenement.indexationAutorisee
}
