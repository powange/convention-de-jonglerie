import { setResponseHeader } from 'h3'

import {
  avecNonce,
  EN_TETE_POLITIQUE,
  nouveauNonce,
  politiqueDeContenu,
} from '../utils/politique-de-contenu'

/**
 * Pose la politique de contenu sur chaque page rendue (cf. server/utils/politique-de-contenu.ts).
 *
 * ⚠️ Le jeton n'est PAS posé dans `html.body`, qui porte le rendu des composants, donc du contenu
 * saisi : un script qui s'y glisserait recevrait l'autorisation qu'on veut lui refuser.
 *
 * Rien en développement : Vite injecte ses propres scripts.
 */
export default defineNitroPlugin((nitroApp) => {
  if (import.meta.dev) return
  nitroApp.hooks.hook('render:html', (html, { event }) => {
    const nonce = nouveauNonce()
    html.head = avecNonce(html.head, nonce)
    html.bodyPrepend = avecNonce(html.bodyPrepend, nonce)
    html.bodyAppend = avecNonce(html.bodyAppend, nonce)
    setResponseHeader(event, EN_TETE_POLITIQUE, politiqueDeContenu(nonce))
  })
})
