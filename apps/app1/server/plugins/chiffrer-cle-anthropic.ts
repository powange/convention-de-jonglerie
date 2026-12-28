import { chiffrerCleAnthropicEnBase } from '#server/utils/cle-anthropic'

/**
 * Chiffre au démarrage une clé Anthropic restée en clair en base.
 *
 * Une migration SQL ne peut pas le faire : elle ne connaît pas le secret de chiffrement. Un échec ne
 * retient pas le démarrage, la clé en clair restant lisible.
 */
export default defineNitroPlugin(() => {
  chiffrerCleAnthropicEnBase()
    .then((convertie) => {
      if (convertie) console.log('[IA] Clé Anthropic chiffrée en base')
    })
    .catch((error) => {
      const raison = error instanceof Error ? error.message : String(error)
      console.error('[IA] La clé Anthropic n’a pas pu être chiffrée :', raison)
    })
})
