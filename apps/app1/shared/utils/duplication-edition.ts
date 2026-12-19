import { DateTime } from 'luxon'

/**
 * Ce que la duplication d'une édition sait recopier, au choix de l'organisateur.
 *
 * Les informations générales (nom, description, adresse, liens, services, devise, activation des
 * modules, réglages de billetterie) partent TOUJOURS : sans elles, il n'y a pas d'édition à
 * dupliquer. Chaque clé ci-dessous est une case de la fenêtre de duplication.
 *
 * L'ordre est celui de l'affichage.
 */
export const SECTIONS_DUPLICATION = [
  'affiche',
  'carte',
  'programme',
  'organisateurs',
  'reglagesBenevoles',
  'equipesBenevoles',
  'repas',
  'billetterie',
  'faq',
  'ateliers',
  'stock',
  'taches',
  'tresorerie',
] as const

export type SectionDuplication = (typeof SECTIONS_DUPLICATION)[number]

export type ChoixDuplication = Record<SectionDuplication, boolean>

/**
 * Ce que recopiait la duplication avant qu'on puisse choisir : la carte et les réglages du
 * bénévolat, rien d'autre. Un appel sans corps — un onglet resté ouvert sur l'ancienne version de
 * la page — garde exactement ce comportement.
 */
export const CHOIX_DUPLICATION_HERITE: ChoixDuplication = {
  affiche: false,
  carte: true,
  programme: false,
  organisateurs: false,
  reglagesBenevoles: true,
  equipesBenevoles: false,
  repas: false,
  billetterie: false,
  faq: false,
  ateliers: false,
  stock: false,
  taches: false,
  tresorerie: false,
}

/**
 * Des éléments qui n'ont de sens qu'avec un autre : un lien vers une équipe ou un repas qu'on ne
 * recopie pas resterait orphelin. La fenêtre s'en sert pour le dire ; le serveur, lui, ne recopie
 * que les liens dont les DEUX bouts existent dans la copie.
 */
export const DEPENDANCES_DUPLICATION: Partial<Record<SectionDuplication, SectionDuplication[]>> = {
  ateliers: ['carte'],
  programme: ['carte'],
  repas: ['billetterie'],
  equipesBenevoles: ['billetterie'],
  organisateurs: ['billetterie'],
}

/**
 * Le nombre de jours entre le début de l'édition source et la date de début choisie pour la
 * copie, compté en jours CALENDAIRES dans le fuseau de l'édition.
 *
 * Compter en jours plutôt qu'en millisecondes, c'est ce qui garde les heures murales : un créneau
 * de 9 h reste à 9 h même si un changement d'heure sépare les deux éditions — un décalage brut de
 * 365 × 24 h le ferait glisser à 8 h ou 10 h.
 *
 * `debutCible` est une date `AAAA-MM-JJ`, celle que la fenêtre propose.
 */
export function joursDeDecalage(debutSource: Date, debutCible: string, fuseau: string): number {
  const source = DateTime.fromJSDate(debutSource, { zone: fuseau }).startOf('day')
  const cible = DateTime.fromISO(debutCible, { zone: fuseau }).startOf('day')
  if (!source.isValid || !cible.isValid) {
    throw new Error(`Dates de duplication invalides : ${debutSource.toISOString()} → ${debutCible}`)
  }
  return Math.round(cible.diff(source, 'days').days)
}

/**
 * Décale un instant de `jours` jours calendaires, à heure murale constante dans `fuseau`.
 *
 * Pour une colonne `@db.Date` (un repas), passer `'UTC'` : la date y est stockée à minuit UTC, et
 * c'est ce minuit-là qu'il faut garder.
 */
export function decalerDate(date: Date, jours: number, fuseau: string): Date
export function decalerDate(date: Date | null, jours: number, fuseau: string): Date | null
export function decalerDate(date: Date | null, jours: number, fuseau: string): Date | null {
  if (!date || jours === 0) return date
  return DateTime.fromJSDate(date, { zone: fuseau }).plus({ days: jours }).toJSDate()
}
