import type { H3Event } from 'h3'

export function getAuthSession(event: H3Event) {
  return getUserSession(event)
}

export function clearAuthSession(event: H3Event) {
  return clearUserSession(event)
}

export function setAuthSession(
  event: H3Event,
  data: Parameters<typeof setUserSession>[1],
  config?: Parameters<typeof setUserSession>[2]
) {
  return setUserSession(event, data, config)
}

/** Le nom du cookie, tel que nuxt-auth-utils le pose par défaut (nuxt.config n'en change pas). */
const COOKIE = 'nuxt-session'
/** L'en-tête par lequel h3 accepte AUSSI une session scellée, à la place du cookie. */
const EN_TETE = 'x-nuxt-session-session'

const estLeCookie = (morceau: string) => morceau.trim().startsWith(`${COOKIE}=`)

/** La requête porte-t-elle une session, par l'une de ses deux voies ? */
export function porteUneSession(event: H3Event): boolean {
  const { headers } = event.node.req
  return !!headers[EN_TETE] || (headers.cookie ?? '').split(';').some(estLeCookie)
}

/**
 * Ferme une session dont le compte a changé de génération, ou n'existe plus.
 *
 * ⚠️ EFFACER NE SUFFIT PAS. `clearUserSession` demande au navigateur d'oublier le cookie, mais
 * celui de la requête EN COURS est toujours là : le prochain `requireUserSession` le relirait et
 * rouvrirait la session qu'on vient de fermer. On le retire donc aussi de la requête, ce qui vaut
 * pour les appels internes du rendu serveur, qui en recopient les en-têtes.
 */
export async function fermerSessionPerimee(event: H3Event): Promise<void> {
  await clearUserSession(event)
  const { headers } = event.node.req
  headers.cookie = (headers.cookie ?? '')
    .split(';')
    .filter((morceau) => !estLeCookie(morceau))
    .join(';')
  Reflect.deleteProperty(headers, EN_TETE)
}

/**
 * Ouvre la session après une authentification réussie — même signature que dans app1, parce que le
 * layer d'auth partagé (`layers/auth`) l'appelle sous ce nom (Google, Facebook, vérification
 * d'adresse, invitation, définition du mot de passe).
 *
 * Elle emporte la génération du compte, que le middleware compare à chaque requête
 * (`server/middleware/contexte-utilisateur.ts`). Pas de session glissante en revanche, contrairement
 * à app1 : la durée est celle de `runtimeConfig.session.maxAge`, et `seSouvenirDeMoi` est sans effet.
 */
export function ouvrirSession(
  event: H3Event,
  data: Parameters<typeof setUserSession>[1],
  options: { seSouvenirDeMoi?: boolean; sessionVersion?: number } = {}
) {
  return setUserSession(event, { ...data, sessionVersion: options.sessionVersion ?? 0 } as never)
}
