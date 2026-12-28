import type { H3Event } from 'h3'

const LECTURES = new Set(['GET', 'HEAD', 'OPTIONS'])

/** L'hôte d'une adresse (`flowvent.org`, `localhost:3000`), ou `null`. */
function hoteDe(adresse: string | undefined): string | null {
  try {
    return adresse ? new URL(adresse).host : null
  } catch {
    return null
  }
}

/**
 * L'écriture demandée vient-elle d'un AUTRE site que Flowvent (CSRF) ? Le navigateur y joindrait la
 * session de la personne sans qu'elle ait rien demandé.
 *
 * La réponse vient du navigateur, et une page ne peut pas la falsifier :
 * - `Sec-Fetch-Site`, quand il est là. `same-site` est refusé aussi : un sous-domaine voisin (un
 *   environnement d'essai, par exemple) n'est pas Flowvent. `none` : la personne elle-même ;
 * - sinon `Origin` (navigateurs d'avant 2023), comparé à l'hôte demandé ou à celui du site. Le second
 *   sert derrière un proxy qui changerait l'hôte ;
 * - ni l'un ni l'autre : pas un navigateur, donc pas de session jointe à l'insu de quelqu'un.
 *
 * Préféré au jeton d'app1 : rien à envoyer depuis les pages, donc rien à casser dans une page restée
 * ouverte pendant un déploiement, ni à refaire quand Nuxt change son `$fetch`.
 */
export function vientDAilleurs(event: H3Event, adresseDuSite: string): boolean {
  if (LECTURES.has(event.method)) return false
  const { headers } = event.node.req

  const site = headers['sec-fetch-site']
  if (typeof site === 'string') return site !== 'same-origin' && site !== 'none'

  const { origin } = headers
  if (!origin) return false
  const hote = hoteDe(origin)
  return !hote || (hote !== headers.host && hote !== hoteDe(adresseDuSite))
}
