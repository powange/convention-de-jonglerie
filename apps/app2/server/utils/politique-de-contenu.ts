/**
 * La politique de contenu de Flowvent (CSP) : d'où une page peut charger scripts, styles, cadres…
 *
 * ⚠️ EN SIGNALEMENT SEULEMENT : le navigateur ne bloque rien, il rapporte ce qu'il AURAIT bloqué à
 * `/api/signalements-csp`, lisible dans Administration → Erreurs. Une fois ces signalements traités,
 * l'appliquer revient à envoyer la même valeur sous le nom `Content-Security-Policy`.
 *
 * Un module qui charge quelque chose d'un autre site ajoute son origine ici. La liste est
 * volontairement étroite : pour un script, l'adresse exacte du fichier, jamais tout un CDN — unpkg
 * sert n'importe quel paquet, l'autoriser en entier reviendrait à n'exclure personne.
 */
import { randomBytes } from 'node:crypto'

export const EN_TETE_POLITIQUE = 'Content-Security-Policy-Report-Only'
export const ADRESSE_SIGNALEMENTS = '/api/signalements-csp'

export function politiqueDeContenu(nonce: string): string {
  const directives: Record<string, string[]> = {
    'default-src': ["'self'"],
    'script-src': [
      "'self'",
      `'nonce-${nonce}'`,
      // La carte (CarteDuLieu.vue, useLeafletEditable.ts).
      'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js',
      'https://unpkg.com/leaflet-editable@1.2.0/src/Leaflet.Editable.js',
    ],
    'script-src-attr': ["'none'"],
    // Vue et Nuxt UI posent des styles en ligne.
    'style-src': ["'self'", "'unsafe-inline'", 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css'],
    // Fonds de carte, avatars, photos de profil Google : l'origine varie. `blob:` : aperçu d'un dépôt.
    'img-src': ["'self'", 'data:', 'blob:', 'https:'],
    'font-src': ["'self'", 'data:'],
    // Iconify : le secours de Nuxt Icon quand le serveur n'a pas l'icône.
    'connect-src': ["'self'", 'https://api.iconify.design'],
    // Vidéo d'une candidature d'artiste, et carte Google My Maps d'un événement.
    'frame-src': [
      'https://www.youtube.com',
      'https://player.vimeo.com',
      'https://www.google.com/maps/d/',
    ],
    'worker-src': ["'self'"],
    'manifest-src': ["'self'"],
    'form-action': ["'self'"],
    'frame-ancestors': ["'self'"],
    'base-uri': ["'none'"],
    'object-src': ["'none'"],
    'report-uri': [ADRESSE_SIGNALEMENTS],
  }
  return Object.entries(directives)
    .map(([nom, valeurs]) => `${nom} ${valeurs.join(' ')}`)
    .join('; ')
}

/** Un jeton neuf par page : lui seul autorise un script écrit dans la page. */
export const nouveauNonce = () => randomBytes(16).toString('base64')

/** Pose le jeton sur les balises `<script>` de fragments écrits par Nuxt. */
export const avecNonce = (fragments: string[], nonce: string) =>
  fragments.map((f) => f.replace(/<script(?=[\s>])/g, `<script nonce="${nonce}"`))
