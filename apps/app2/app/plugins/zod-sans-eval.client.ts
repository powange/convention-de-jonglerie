import { z } from 'zod'

/**
 * Interdit à zod de compiler ses validations avec `new Function`, que la politique de contenu refuse
 * (server/utils/politique-de-contenu.ts). Il s'en passerait de lui-même, mais son essai suffit à
 * produire un signalement sur chaque page qui valide un formulaire. Les règles sont inchangées.
 */
export default defineNuxtPlugin({
  name: 'zod-sans-eval',
  enforce: 'pre',
  setup() {
    z.config({ jitless: true })
  },
})
