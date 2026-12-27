import { consignerErreur } from '../utils/journal-erreurs'

/**
 * Consigne les pannes que Nitro voit passer : routes, rendu des pages, promesses rejetées hors d'une
 * requête. Le tri et les précautions sont dans `server/utils/journal-erreurs.ts`.
 */
export default defineNitroPlugin((nitroApp) => {
  nitroApp.hooks.hook('error', (erreur, { event }) => {
    // Le visiteur a fermé la page pendant l'envoi : rien n'est en panne.
    const { code, message } = erreur as { code?: string; message?: string }
    if (code === 'ECONNRESET' && message === 'aborted') return
    return consignerErreur(erreur, { event })
  })
})
