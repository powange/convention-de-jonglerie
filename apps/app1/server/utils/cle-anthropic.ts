import { decrypt, encrypt } from '#server/utils/encryption'

/**
 * La clé Anthropic est chiffrée en base, comme les clés Stripe et HelloAsso.
 *
 * Une valeur encore en clair reste lisible : c'est le cas d'une base restaurée depuis une sauvegarde
 * antérieure. Le plugin `chiffrer-cle-anthropic` la convertit au démarrage suivant.
 */

/** Une valeur chiffrée compte trois parties séparées par « : », absent des clés Anthropic. */
export function estChiffree(valeur: string): boolean {
  return valeur.split(':').length === 3
}

export function lireCleAnthropic(valeur: string | null | undefined): string | null {
  if (!valeur) return null
  if (!estChiffree(valeur)) return valeur
  try {
    return decrypt(valeur)
  } catch {
    // Base venue d'un environnement au secret différent. Les autres fournisseurs doivent continuer
    // de fonctionner : on se comporte comme sans clé.
    console.error(
      '[IA] Clé Anthropic illisible avec ce secret de chiffrement : la saisir à nouveau dans /admin/ai-config'
    )
    return null
  }
}

/** Chiffre la clé restée en clair, s'il y en a une. Rend vrai si une conversion a eu lieu. */
export async function chiffrerCleAnthropicEnBase(): Promise<boolean> {
  const config = await prisma.aiConfig.findUnique({
    where: { id: 'default' },
    select: { anthropicApiKey: true },
  })
  const cle = config?.anthropicApiKey
  if (!cle || estChiffree(cle)) return false

  // La valeur lue est reprise dans le filtre : une clé saisie entre-temps n'est pas écrasée.
  const { count } = await prisma.aiConfig.updateMany({
    where: { id: 'default', anthropicApiKey: cle },
    data: { anthropicApiKey: encrypt(cle) },
  })
  return count > 0
}
