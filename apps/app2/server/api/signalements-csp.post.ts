import { getRequestHeader } from 'h3'

import { createRateLimiter } from '../utils/rate-limiter'
import { signalementDe } from '../utils/signalement-csp'

/** Au-delà, une page signale en boucle : ses premiers envois ont déjà tout dit. */
const limite = createRateLimiter({ windowMs: 60 * 1000, max: 60 })

const TAILLE_MAX = 16 * 1024
/** Distinctes et non traitées. La route est ouverte à tous : elle ne doit pas remplir la base. */
const LIGNES_OUVERTES_MAX = 100
const TYPE = 'PolitiqueDeContenu'

/**
 * Reçoit ce que la politique de contenu aurait bloqué, et le range dans le journal d'erreurs
 * (Administration → Erreurs). Une seule ligne par blocage distinct, tant qu'elle n'est pas traitée.
 *
 * Appelée par le navigateur lui-même, sans session ni moyen de lui ajouter un en-tête : à exempter de
 * tout contrôle CSRF. Aucune notification : un signalement n'est pas une panne.
 */
export default defineEventHandler(async (event) => {
  await limite(event)
  const taille = Number(getRequestHeader(event, 'content-length'))
  if (!taille || taille > TAILLE_MAX) throw createError({ status: 413, message: 'Trop long' })

  const signalement = signalementDe(await readBody(event).catch(() => null))
  setResponseStatus(event, 204)
  if (!signalement) return null

  const { message, page } = signalement
  const ouvertes = { errorType: TYPE, resolved: false }
  if (await prisma.apiErrorLog.findFirst({ where: { ...ouvertes, message }, select: { id: true } }))
    return null
  if ((await prisma.apiErrorLog.count({ where: ouvertes })) >= LIGNES_OUVERTES_MAX) return null

  await prisma.apiErrorLog.create({
    data: {
      message,
      // Pas une réponse HTTP : l'écran affiche un tiret.
      statusCode: 0,
      errorType: TYPE,
      method: 'CSP',
      url: page,
      path: page.slice(0, 191),
      userAgent: getRequestHeader(event, 'user-agent')?.slice(0, 500) ?? null,
    },
  })
  return null
})
