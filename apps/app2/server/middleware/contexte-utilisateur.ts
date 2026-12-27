import { fermerSessionPerimee, porteUneSession } from '../utils/session-helpers'

import { versionDeSessionDuCompte } from '#auth/server/utils/cache-session'

/**
 * Place l'utilisateur de la session dans `event.context.user`, si elle est encore recevable.
 *
 * C'est le contrat de `requireAuth` / `optionalAuth` (layers/core) : les layers les appellent de
 * façon synchrone et lisent ce contexte, comme dans app1. Sans ce middleware, toutes leurs routes
 * répondraient 401.
 *
 * La session est un cookie scellé, sans trace en base. Ce qui permet d'en fermer une à distance est
 * la GÉNÉRATION du compte (`User.sessionVersion`), que chaque session emporte à l'ouverture :
 * changer ou réinitialiser son mot de passe l'incrémente, et les sessions restées à l'ancienne ne
 * passent plus. Une session d'avant ce contrôle ne porte pas de numéro ; elle vaut zéro, la
 * génération d'un compte dont le mot de passe n'a jamais changé.
 *
 * Une session refusée rend la requête ANONYME au lieu d'échouer : les pages publiques s'affichent,
 * et les routes protégées répondent 401 d'elles-mêmes.
 */
export default defineEventHandler(async (event) => {
  event.context.user = null
  // Lire une session absente en créerait une, et poserait un cookie à un simple visiteur.
  if (!porteUneSession(event)) return

  const session = await getUserSession(event)
  const utilisateur = session.user as { id: number } | undefined
  if (!utilisateur) return

  const version = await versionDeSessionDuCompte(utilisateur.id)
  const portee = Number((session as { sessionVersion?: unknown }).sessionVersion ?? 0)
  if (version === null || version !== portee) {
    await fermerSessionPerimee(event)
    return
  }
  event.context.user = session.user ?? null
})
