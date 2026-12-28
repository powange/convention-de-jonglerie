import { getRequestHeader } from 'h3'

import { createRateLimiter } from '../utils/rate-limiter'
import { signalementDe } from '../utils/signalement-csp'
import { consignerSignalement } from '../utils/signalements'

/** Au-delà, une page signale en boucle : ses premiers envois ont déjà tout dit. */
const limite = createRateLimiter({ windowMs: 60 * 1000, max: 60 })

const TAILLE_MAX = 16 * 1024

/**
 * Reçoit ce que la politique de contenu aurait bloqué, et le range dans le journal d'erreurs
 * (Administration → Erreurs). Une seule ligne par blocage distinct, tant qu'elle n'est pas traitée.
 *
 * Appelée par le navigateur lui-même, sans session ni moyen de lui ajouter un en-tête : exemptée du
 * contrôle de provenance (server/middleware/00.provenance.ts). Aucune notification : un signalement n'est pas une panne.
 */
export default defineEventHandler(async (event) => {
  await limite(event)
  const taille = Number(getRequestHeader(event, 'content-length'))
  if (!taille || taille > TAILLE_MAX) throw createError({ status: 413, message: 'Trop long' })

  const signalement = signalementDe(await readBody(event).catch(() => null))
  setResponseStatus(event, 204)
  if (!signalement) return null

  await consignerSignalement({
    ...signalement,
    type: 'PolitiqueDeContenu',
    method: 'CSP',
    // Pas une réponse HTTP : l'écran affiche un tiret.
    statusCode: 0,
    userAgent: getRequestHeader(event, 'user-agent'),
  })
  return null
})
