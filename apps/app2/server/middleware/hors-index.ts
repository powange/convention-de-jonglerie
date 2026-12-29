import { estIndexable } from '../../shared/referencement'

/** Hors production, aucune réponse ne s'indexe : le site de test est accessible à tous. */
export default defineEventHandler((event) => {
  if (!estIndexable(process.env)) {
    setResponseHeader(event, 'X-Robots-Tag', 'noindex, nofollow')
  }
})
