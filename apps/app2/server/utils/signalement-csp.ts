import { cheminSansJeton } from './journal-erreurs'

/** Ce qu'une extension du navigateur ajoute à la page : rien de Flowvent n'est en cause. */
const EXTENSION = /^[a-z-]*extension\b|^(?:about|webkit-masked-url)\b/i

/**
 * Une adresse sans rien de personnel : ni paramètres, ni jeton dans le chemin. Le navigateur envoie
 * aussi des mots seuls (`inline`, `eval`) ou un simple schéma (`data`, `blob`).
 */
function sansSecret(adresse: string): string {
  if (!/^https?:\/\//i.test(adresse))
    return adresse
      .split(':')[0]!
      .replace(/[^\w-]/g, '')
      .slice(0, 30)
  try {
    return new URL(adresse).origin + cheminSansJeton(adresse)
  } catch {
    return 'adresse illisible'
  }
}

/**
 * Lit un signalement du navigateur (`report-uri`, `{ "csp-report": {…} }`). Rend `null` s'il est
 * illisible ou s'il vient d'une extension.
 */
export function signalementDe(corps: unknown): { message: string; page: string } | null {
  const r = (corps as Record<string, unknown> | null)?.['csp-report'] as
    | Record<string, unknown>
    | undefined
  if (!r || typeof r !== 'object') return null
  const texte = (cle: string) => (typeof r[cle] === 'string' ? (r[cle] as string) : '')

  const directive = /^[a-z-]{3,40}/.exec(
    texte('effective-directive') || texte('violated-directive')
  )
  if (!directive) return null
  if (EXTENSION.test(texte('blocked-uri')) || EXTENSION.test(texte('source-file'))) return null

  const bloque = sansSecret(texte('blocked-uri')) || 'inconnu'
  return {
    message: `Politique de contenu : ${directive[0]} bloquerait ${bloque}`.slice(0, 500),
    page: cheminSansJeton(texte('document-uri')),
  }
}
