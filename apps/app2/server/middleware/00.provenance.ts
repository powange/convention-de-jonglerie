import { getSiteUrl } from '../utils/emailService'
import { cheminSansJeton } from '../utils/journal-erreurs'
import { ADRESSE_SIGNALEMENTS } from '../utils/politique-de-contenu'
import { vientDAilleurs } from '../utils/provenance'
import { consignerSignalement } from '../utils/signalements'

/**
 * Refuse toute écriture demandée depuis un autre site (cf. server/utils/provenance.ts).
 *
 * `00.` : avant la lecture de la session, qu'une requête refusée n'a pas à ouvrir.
 *
 * ⚠️ Un service qui appellera Flowvent de lui-même (webhook de paiement…) n'est pas concerné : il
 * n'envoie ni `Sec-Fetch-Site` ni `Origin`. Ne pas l'exempter ici, vérifier sa signature.
 */
export default defineEventHandler((event) => {
  if (!vientDAilleurs(event, getSiteUrl())) return
  const chemin = (event.path ?? '/').split('?')[0]!
  // Envoyé par le navigateur pour son propre compte, et sans effet sur un compte.
  if (chemin === ADRESSE_SIGNALEMENTS) return

  // Laisse une trace : un refus à tort doit se voir. Sans attendre, et sans faire échouer le refus.
  const { origin, 'user-agent': userAgent } = event.node.req.headers
  const page = cheminSansJeton(chemin)
  consignerSignalement({
    type: 'EcritureRefusee',
    message: `Écriture refusée : ${event.method} ${page}, demandée depuis ${String(origin ?? 'un autre site').slice(0, 200)}`,
    method: event.method,
    statusCode: 403,
    page,
    userAgent,
  }).catch((e) => console.error('[provenance] signalement non enregistré :', e))

  throw createError({
    status: 403,
    message: 'Cette action a été demandée depuis un autre site. Ouvrez Flowvent et recommencez.',
  })
})
