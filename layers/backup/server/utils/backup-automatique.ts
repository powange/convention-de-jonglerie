/**
 * Les règles des sauvegardes automatiques : leur nom, combien on en garde, et quand le disque ne
 * permet plus d'en faire. Sans accès au disque, pour s'éprouver seules.
 */

/** Combien de sauvegardes automatiques garder, faute de `SAUVEGARDES_AUTO_CONSERVEES`. */
export const CONSERVEES_PAR_DEFAUT = 7

/** Ce qui doit rester libre APRÈS une sauvegarde : MySQL s'arrête sur un disque plein. */
export const MARGE_DISQUE_OCTETS = 500 * 1024 * 1024

/**
 * Le nom d'une archive automatique, ancré aux deux bouts. C'est lui SEUL qui autorise la purge :
 * une sauvegarde manuelle (`…-backup-…`), importée (`uploaded-…`) ou renommée n'y répond pas, et
 * n'est donc jamais effacée.
 */
const NOM_AUTOMATIQUE =
  /^(?!uploaded-)[A-Za-z0-9_-]+-auto-(\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z)\.tar\.gz$/

export const estAutomatique = (fichier: string): boolean => NOM_AUTOMATIQUE.test(fichier)

export function nomArchive(p: {
  prefixe: string
  environnement: string
  automatique: boolean
  date: Date
}): string {
  const horodatage = p.date.toISOString().replace(/[:.]/g, '-')
  return `${p.prefixe}-${p.environnement}-${p.automatique ? 'auto' : 'backup'}-${horodatage}.tar.gz`
}

/**
 * `0` éteint la sauvegarde automatique. Une valeur illisible rend le défaut : une faute de frappe
 * ne doit ni l'éteindre ni vider la liste.
 */
export function nombreAConserver(valeur: string | undefined): number {
  const texte = valeur?.trim()
  return texte && /^\d+$/.test(texte) ? Number(texte) : CONSERVEES_PAR_DEFAUT
}

/** Les archives automatiques au-delà des `conservees` plus récentes, d'après la date du NOM. */
export function aPurger(fichiers: string[], conservees: number): string[] {
  if (conservees < 1) return []
  const date = (fichier: string) => NOM_AUTOMATIQUE.exec(fichier)![1]!
  return fichiers
    .filter(estAutomatique)
    .sort((a, b) => date(b).localeCompare(date(a)))
    .slice(conservees)
}

/**
 * Ce qu'une sauvegarde occupe au plus fort : le dump à plat, puis l'archive à côté de lui. On
 * compte l'archive comme si rien ne se compressait, ce qui est presque vrai des photos.
 */
export const octetsNecessaires = (p: { base: number; fichiers: number }): number =>
  2 * p.base + p.fichiers + MARGE_DISQUE_OCTETS
