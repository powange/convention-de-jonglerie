/**
 * Ce que Flowvent dit aux moteurs de recherche et aux aperçus de partage.
 *
 * ⚠️ Aucun événement dans le plan du site, même publié : l'écran qui publie une page promet de la
 * montrer à « toute personne qui a le lien ». Les énumérer ici irait plus loin que cette promesse.
 */

/** L'image d'aperçu par défaut (1200 × 630). `?v=` : à incrémenter si elle change (cache du CDN). */
export const IMAGE_DE_PARTAGE = '/partage.png?v=1'

/** Les pages du plan du site : celles qui présentent Flowvent. */
export const PAGES_DU_PLAN = ['/', '/pricing', '/privacy-policy'] as const

/** Les espaces qui demandent une session : un moteur n'y trouverait qu'une page de connexion. */
const ESPACES_PRIVES = ['/admin', '/dashboard', '/profile', '/events/*/gestion']

/**
 * Les pages qui ont une adresse canonique. Liste fermée : les autres sont privées, ou portent dans
 * leur adresse un jeton personnel qui n'a pas à être recopié dans une balise.
 */
const PAGES_CANONIQUES = [
  /^\/$/,
  /^\/(pricing|privacy-policy|login|register|shows-call\/open)$/,
  /^\/events\/(?!new(\/|$)|\d+(\/|$))[^/]+(\/(program|faq|map|volunteers|shows-call(\/\d+)?))?$/,
]

const sansBarreFinale = (adresse: string) => adresse.replace(/\/+$/, '')

/** L'adresse canonique de ce chemin (sans paramètres ni barre finale), ou `null` s'il n'en a pas. */
export function adresseCanonique(siteUrl: string, chemin: string): string | null {
  const net = sansBarreFinale(chemin) || '/'
  if (!siteUrl || !PAGES_CANONIQUES.some((p) => p.test(net))) return null
  return `${sansBarreFinale(siteUrl)}${net}`
}

/** Une adresse complète : les aperçus de partage ignorent une image à l'adresse relative. */
export function adresseComplete(siteUrl: string, adresse: string): string {
  return adresse.startsWith('/') ? `${sansBarreFinale(siteUrl)}${adresse}` : adresse
}

/** Seule la production s'indexe : ni le serveur de développement, ni l'environnement de test. */
export function estIndexable(env: { NODE_ENV?: string; NUXT_ENV?: string }): boolean {
  return env.NODE_ENV === 'production' && !['release', 'staging'].includes(env.NUXT_ENV ?? '')
}

/**
 * Hors production, rien n'est interdit ici : c'est l'en-tête `X-Robots-Tag` qui refuse
 * l'indexation, et un moteur doit pouvoir lire la page pour le voir.
 */
export function robotsTxt(siteUrl: string, indexable: boolean): string {
  const lignes = ['User-agent: *']
  if (indexable) {
    lignes.push(...ESPACES_PRIVES.map((e) => `Disallow: ${e}`))
    lignes.push('', `Sitemap: ${sansBarreFinale(siteUrl)}/sitemap.xml`)
  } else lignes.push('Allow: /')
  return `${lignes.join('\n')}\n`
}

export function planDuSite(siteUrl: string): string {
  const pages = PAGES_DU_PLAN.map(
    (page) => `  <url><loc>${sansBarreFinale(siteUrl)}${page}</loc></url>`
  )
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...pages,
    '</urlset>',
    '',
  ].join('\n')
}
