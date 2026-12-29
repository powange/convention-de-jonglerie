/**
 * Ce que Flowvent dit aux moteurs de recherche et aux aperçus de partage.
 *
 * ⚠️ Un événement, même publié, ne se trouve que par son lien, sauf si son organisateur autorise
 * les moteurs de recherche (décision de l'utilisateur, 29/12/2026). Autorisé, il n'est pas pour
 * autant dans le plan du site : un moteur ne le découvre que si son lien est publié quelque part.
 */

/** L'image d'aperçu par défaut (1200 × 630). `?v=` : à incrémenter si elle change (cache du CDN). */
export const IMAGE_DE_PARTAGE = '/partage.png?v=1'

/** Les pages du plan du site : celles qui présentent Flowvent. */
export const PAGES_DU_PLAN = ['/', '/pricing', '/privacy-policy'] as const

/** Les espaces qui demandent une session : un moteur n'y trouverait qu'une page de connexion. */
const ESPACES_PRIVES = ['/admin', '/dashboard', '/profile']

/** La page d'un événement et ses sous-pages publiques, désigné par son identifiant public. */
const PAGE_PUBLIQUE_D_EVENEMENT =
  /^\/events\/(?!new(?:\/|$)|\d+(?:\/|$))([^/]+)(?:\/(?:program|faq|map|volunteers|shows-call(?:\/\d+)?))?$/

/**
 * Les pages qui ont une adresse canonique. Liste fermée : les autres sont privées, ou portent dans
 * leur adresse un jeton personnel qui n'a pas à être recopié dans une balise.
 */
const PAGES_CANONIQUES = [
  /^\/$/,
  /^\/(pricing|privacy-policy|login|register|shows-call\/open)$/,
  PAGE_PUBLIQUE_D_EVENEMENT,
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
 * Les pages qui montrent un événement, et la liste des appels à spectacles, qui y mène. À refuser
 * par l'en-tête `X-Robots-Tag` et non dans `robots.txt` : un moteur doit pouvoir lire la page pour
 * voir le refus. Les aperçus de partage n'en tiennent pas compte et continuent de s'afficher.
 */
export function montreUnEvenement(chemin: string): boolean {
  return /^\/(events|shows-call)(\/|$)/.test(chemin.split('?')[0]!)
}

/** L'événement dont ce chemin est une page publique : la seule que son organisateur peut ouvrir. */
export function evenementIndexable(chemin: string): string | null {
  const net = sansBarreFinale(chemin.split('?')[0]!)
  return PAGE_PUBLIQUE_D_EVENEMENT.exec(net)?.[1] ?? null
}

/** Hors production, rien n'est interdit ici, pour la même raison : l'en-tête s'en charge. */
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
