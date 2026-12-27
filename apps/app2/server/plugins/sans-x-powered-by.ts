/** Retire l'en-tête `x-powered-by: Nuxt`, que le rendu des pages ajoute de lui-même. */
export default defineNitroPlugin((nitroApp) => {
  nitroApp.hooks.hook('render:response', (reponse) => {
    if (reponse.headers) delete reponse.headers['x-powered-by']
  })
})
