/**
 * Les formules d'abonnement de Flowvent — la grille écrite UNE fois, lue par l'API (quotas,
 * paiement) comme par les écrans (page tarifs, gestion, profil).
 *
 * Décisions de l'utilisateur (rapport « Tarifs de Flowvent », version 2, 26/11/2026) :
 * - le prix suit la TAILLE de l'organisation, plus les modules : tous les modules sont inclus dans
 *   toutes les formules ;
 * - quatre formules : Découverte (gratuite, celle de tout compte sans abonnement payant),
 *   Association, Festival, Grand festival ; au-delà, sur devis ;
 * - quatre compteurs : les événements EN COURS (non archivés) du propriétaire, et par événement les
 *   bénévoles acceptés, les artistes et les co-organisateurs ;
 * - plafonds relevés le 27/12/2026 (artistes, co-organisateurs, 2 événements en Association) : les
 *   conventions réelles d'app1 comptent jusqu'à 35 artistes et 21 organisateurs, et préparer une
 *   édition ne doit pas obliger à archiver la précédente ;
 * - à la limite : alerte à 80 %, tolérance de 10 % au-delà, puis les AJOUTS sont refusés. Rien de
 *   ce qui existe n'est jamais retiré ;
 * - une formule trop petite pour ses événements en cours ne se choisit pas ; et si l'abonnement
 *   s'arrête, un événement qui dépasse passe en lecture seule, sauf pendant qu'il a lieu (27/12/2026).
 *
 * ⚠️ Ce fichier se suffit à lui-même (aucun import de valeur) : un test d'app1 le transpile et
 * l'exécute tel quel (cf. apps/app1/test/unit/utils/flowvent-formules.test.ts).
 */

export type CleFormule = 'decouverte' | 'association' | 'festival' | 'grand'
/** Les formules que l'on SOUSCRIT (payantes) : celles du paiement et des codes promo. */
export type CleFormulePayante = Exclude<CleFormule, 'decouverte'>
export type Periode = 'monthly' | 'annual'

export const FORMULE_GRATUITE = 'decouverte' as const
export const CLES_FORMULES = ['association', 'festival', 'grand'] as const
export const PERIODES = ['monthly', 'annual'] as const

/** Ce que l'on compte. */
export type Compteur = 'evenements' | 'benevoles' | 'artistes' | 'organisateurs'
export const COMPTEURS: readonly {
  cle: Compteur
  libelle: string
  /** Libellé d'un plafond : « 75 bénévoles par événement ». */
  unite: (n: number) => string
  parEvenement: boolean
}[] = [
  {
    cle: 'evenements',
    libelle: 'Événements en cours',
    unite: (n) => `${n} événement${n > 1 ? 's' : ''} en cours`,
    parEvenement: false,
  },
  {
    cle: 'benevoles',
    libelle: 'Bénévoles acceptés',
    unite: (n) => `${n} bénévole${n > 1 ? 's' : ''} par événement`,
    parEvenement: true,
  },
  {
    cle: 'artistes',
    libelle: 'Artistes',
    unite: (n) => `${n} artiste${n > 1 ? 's' : ''} par événement`,
    parEvenement: true,
  },
  {
    cle: 'organisateurs',
    libelle: 'Co-organisateurs',
    unite: (n) => `${n} co-organisateur${n > 1 ? 's' : ''} par événement`,
    parEvenement: true,
  },
]

/** `null` : illimité. */
export type Plafonds = Record<Compteur, number | null>

export interface DefinitionFormule {
  cle: CleFormule
  libelle: string
  /** Prix TTC en centimes, par période facturée (un mois, ou un an). 0 : gratuite. */
  prix: Record<Periode, number>
  plafonds: Plafonds
  accroche: string
}

export const FORMULES: readonly DefinitionFormule[] = [
  {
    cle: 'decouverte',
    libelle: 'Découverte',
    prix: { monthly: 0, annual: 0 },
    plafonds: { evenements: 1, benevoles: 15, artistes: 5, organisateurs: 2 },
    accroche: 'Pour essayer Flowvent sur un petit événement, sans carte bancaire.',
  },
  {
    cle: 'association',
    libelle: 'Association',
    prix: { monthly: 900, annual: 8400 },
    plafonds: { evenements: 2, benevoles: 75, artistes: 40, organisateurs: 10 },
    accroche: 'Une convention, une rencontre, un premier festival.',
  },
  {
    cle: 'festival',
    libelle: 'Festival',
    prix: { monthly: 1900, annual: 18000 },
    plafonds: { evenements: 5, benevoles: 250, artistes: 100, organisateurs: 25 },
    accroche: 'Un festival qui tourne, ou plusieurs événements dans l’année.',
  },
  {
    cle: 'grand',
    libelle: 'Grand festival',
    prix: { monthly: 3900, annual: 37200 },
    plafonds: { evenements: 15, benevoles: 1000, artistes: 200, organisateurs: null },
    accroche: 'Des centaines de bénévoles et une grosse programmation.',
  },
]

/** Les formules que l'on souscrit, dans l'ordre de la grille. */
export const FORMULES_PAYANTES = FORMULES.filter(
  (f): f is DefinitionFormule & { cle: CleFormulePayante } => estFormulePayante(f.cle)
)

/** Seuil d'alerte, et marge tolérée au-delà du plafond (en part du plafond). */
export const SEUIL_ALERTE = 0.8
export const TOLERANCE = 0.1

export function formule(cle: unknown): DefinitionFormule | null {
  return FORMULES.find((f) => f.cle === cle) ?? null
}

export function estFormulePayante(cle: unknown): cle is CleFormulePayante {
  return typeof cle === 'string' && (CLES_FORMULES as readonly string[]).includes(cle)
}

/**
 * Le plafond réellement appliqué : le plafond, plus la tolérance arrondie à l'inférieur (75 → 82,
 * 250 → 275, 5 → 5 : sous 10, il n'y a pas de marge). `null` : illimité.
 */
export function plafondTolere(plafond: number | null): number | null {
  return plafond === null ? null : plafond + Math.floor(plafond * TOLERANCE)
}

export type EtatQuota = 'ok' | 'alerte' | 'atteint' | 'tolerance' | 'bloque'

/**
 * Où en est un compteur :
 * - `ok` : sous 80 % ; `alerte` : de 80 % au plafond exclu ; `atteint` : pile au plafond ;
 * - `tolerance` : au-delà du plafond, dans la marge — on peut encore ajouter ;
 * - `bloque` : la marge est épuisée (ou dépassée, après une descente de formule) : plus d'ajout.
 */
export function etatQuota(usage: number, plafond: number | null): EtatQuota {
  if (plafond === null) return 'ok'
  const tolere = plafondTolere(plafond)!
  if (usage >= tolere && tolere > plafond) return 'bloque'
  if (usage >= plafond)
    return tolere > plafond ? (usage === plafond ? 'atteint' : 'tolerance') : 'bloque'
  return usage >= Math.ceil(plafond * SEUIL_ALERTE) ? 'alerte' : 'ok'
}

/** Peut-on ajouter `nombre` éléments à un compteur qui en est à `usage` ? */
export function peutAjouter(usage: number, plafond: number | null, nombre = 1): boolean {
  const tolere = plafondTolere(plafond)
  return tolere === null || usage + nombre <= tolere
}

/** La taille d'un événement en cours, telle que la comptent les plafonds. */
export type TailleEvenement = { nom: string } & Record<Exclude<Compteur, 'evenements'>, number>

export interface Depassement {
  compteur: Compteur
  /** L'événement en cause ; `null` pour le nombre d'événements en cours. */
  nom: string | null
  usage: number
  plafond: number
}

/**
 * Ce qui, parmi les événements EN COURS d'un compte, ne tient pas dans ces plafonds — marge tolérée
 * comprise. Vide : tout tient.
 */
export function depassementsDe(plafonds: Plafonds, evenements: TailleEvenement[]): Depassement[] {
  const trop: Depassement[] = []
  const comparer = (compteur: Compteur, nom: string | null, usage: number) => {
    const plafond = plafonds[compteur]
    const tolere = plafondTolere(plafond)
    if (plafond !== null && tolere !== null && usage > tolere)
      trop.push({ compteur, nom, usage, plafond })
  }
  comparer('evenements', null, evenements.length)
  for (const e of evenements) {
    comparer('benevoles', e.nom, e.benevoles)
    comparer('artistes', e.nom, e.artistes)
    comparer('organisateurs', e.nom, e.organisateurs)
  }
  return trop
}

/** « Festival des Balles » : 250 bénévoles acceptés pour 75 au plus. */
export function phraseDepassement(d: Depassement): string {
  const quoi = COMPTEURS.find((c) => c.cle === d.compteur)!.libelle.toLowerCase()
  const compte = `${d.usage.toLocaleString('fr-FR')} ${quoi} pour ${d.plafond.toLocaleString('fr-FR')} au plus`
  return d.nom === null ? compte : `« ${d.nom} » : ${compte}`
}

/** La trêve autour d'un événement : de 2 jours avant son début à 7 jours après sa fin. */
export const TREVE_JOURS_AVANT = 2
export const TREVE_JOURS_APRES = 7

/**
 * L'événement a-t-il lieu, à la trêve près ? Une fin d'abonnement ne bloque alors rien : on ne
 * verrouille pas une équipe en plein festival. Sans date de début, pas de trêve ; sans date de fin,
 * l'événement dure un jour.
 */
export function pendantLEvenement(
  debut: Date | null,
  fin: Date | null,
  maintenant: Date = new Date()
): boolean {
  if (!debut) return false
  const jour = 24 * 60 * 60 * 1000
  const terme = fin ?? new Date(debut.getTime() + jour)
  return (
    maintenant.getTime() >= debut.getTime() - TREVE_JOURS_AVANT * jour &&
    maintenant.getTime() <= terme.getTime() + TREVE_JOURS_APRES * jour
  )
}

/** La plus petite formule PAYANTE dont les plafonds couvrent ce besoin ; `null` : sur devis. */
export function formulePourTaille(
  besoin: Partial<Record<Compteur, number>>
): CleFormulePayante | null {
  const f = FORMULES.filter((x) => estFormulePayante(x.cle)).find((x) =>
    (Object.keys(besoin) as Compteur[]).every((c) => {
      const p = x.plafonds[c]
      return p === null || (besoin[c] ?? 0) <= p
    })
  )
  return (f?.cle as CleFormulePayante | undefined) ?? null
}

/** La formule payante au-dessus de `cle` (Découverte → Association…) ; `null` en haut de grille. */
export function formuleSuperieure(cle: CleFormule): CleFormulePayante | null {
  const i = FORMULES.findIndex((f) => f.cle === cle)
  const suivante = FORMULES[i + 1]
  return suivante && estFormulePayante(suivante.cle) ? suivante.cle : null
}

/**
 * La première formule payante au-dessus de `cle` qui relève VRAIMENT le plafond de ce compteur
 * (deux formules voisines peuvent avoir le même : on saute alors à la suivante).
 * `null` : aucune — formule sur devis.
 */
export function formuleQuiReleve(cle: CleFormule, compteur: Compteur): CleFormulePayante | null {
  const actuel = formule(cle)?.plafonds[compteur]
  if (actuel === null || actuel === undefined) return null
  const i = FORMULES.findIndex((f) => f.cle === cle)
  const f = FORMULES.slice(i + 1).find((x) => {
    const p = x.plafonds[compteur]
    return estFormulePayante(x.cle) && (p === null || p > actuel)
  })
  return (f?.cle as CleFormulePayante | undefined) ?? null
}

/** « 75 », ou « illimités ». */
export function libellePlafond(plafond: number | null): string {
  return plafond === null ? 'illimités' : plafond.toLocaleString('fr-FR')
}

/** Prix ramené au mois, en centimes (l'annuel divisé par 12), pour l'affichage. */
export function prixMensuel(cleFormule: CleFormule, periode: Periode): number {
  const f = formule(cleFormule)
  if (!f) return 0
  return periode === 'annual' ? Math.round(f.prix.annual / 12) : f.prix.monthly
}

/** « 7 € », « 12,50 € » — centimes en euros, à la française. */
export function euros(centimes: number): string {
  const valeur = centimes / 100
  return `${valeur.toLocaleString('fr-FR', {
    minimumFractionDigits: Number.isInteger(valeur) ? 0 : 2,
    maximumFractionDigits: 2,
  })}\u00a0€`
}

/** La fin d'une période facturée qui commence à `debut`. */
export function finDePeriode(debut: Date, periode: Periode): Date {
  const fin = new Date(debut)
  if (periode === 'annual') fin.setFullYear(fin.getFullYear() + 1)
  else fin.setMonth(fin.getMonth() + 1)
  return fin
}
