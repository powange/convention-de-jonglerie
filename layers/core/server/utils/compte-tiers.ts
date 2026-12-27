import { createError } from 'h3'

/**
 * Ce qu'un organisateur peut faire du compte de quelqu'un d'autre.
 *
 * Deux gestes le touchent : DÉSIGNER une personne (l'ajouter comme bénévole ou artiste, lui confier
 * un trajet) et CORRIGER son identité (au guichet, sur une fiche d'artiste). Le compte est commun à
 * tous les événements : gérer l'un d'eux ne donne pas de droit sur la personne.
 *
 * Les deux applications partagent ces requêtes : elles ne nomment que des modèles et des champs
 * présents dans les deux schémas.
 */

const memeAdresse = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()

/** Les comptes, parmi ceux-ci, rattachés à un événement répondant au critère. */
async function rattaches(
  userIds: number[],
  evenement: number | { not: number }
): Promise<Set<number>> {
  const parmi = { in: userIds }
  const [benevoles, artistes, organisateurs] = await Promise.all([
    prisma.editionVolunteerApplication.findMany({
      where: { userId: parmi, eventId: evenement },
      select: { userId: true },
    }),
    prisma.editionArtist.findMany({
      where: { userId: parmi, editionId: evenement },
      select: { userId: true },
    }),
    prisma.editionOrganizer.findMany({
      where: { editionId: evenement, organizer: { userId: parmi } },
      select: { organizer: { select: { userId: true } } },
    }),
  ])
  return new Set([
    ...benevoles.map((b) => b.userId),
    ...artistes.map((a) => a.userId),
    ...organisateurs.map((o) => o.organizer.userId),
  ])
}

/**
 * Refuse un numéro de compte que rien ne relie à l'appelant.
 *
 * Est accepté : le compte de l'appelant, celui dont il donne l'adresse exacte, et celui d'une
 * personne déjà rattachée à l'événement. Un compte inconnu et un compte non désigné reçoivent la
 * même réponse.
 */
export async function exigerCompteDesigne(demande: {
  editionId: number
  /** Qui fait la demande. */
  auteurId: number
  /** Le compte désigné. */
  userId: number
  /** L'adresse par laquelle l'appelant l'a trouvé. */
  adresse?: string | null
}): Promise<void> {
  const { editionId, auteurId, userId, adresse } = demande
  if (userId === auteurId) return

  if (adresse) {
    const compte = await prisma.user.findUnique({ where: { id: userId }, select: { email: true } })
    if (compte && memeAdresse(compte.email, adresse)) return
  }
  if ((await rattaches([userId], editionId)).has(userId)) return

  throw createError({
    status: 404,
    message:
      'Personne introuvable. Rechargez la page, puis recherchez-la par son adresse e-mail exacte.',
  })
}

/** Ce qu'il faut lire d'un compte pour savoir si quelqu'un s'en sert. */
export const selectionTitulaire = {
  id: true,
  password: true,
  isEmailVerified: true,
  googleId: true,
  facebookId: true,
} as const

export interface CompteTiers {
  id: number
  password: string | null
  isEmailVerified: boolean
  googleId: string | null
  facebookId: string | null
}

/**
 * Les comptes dont l'identité peut encore être CORRIGÉE depuis cet événement : créés par un ajout à
 * la main, jamais activés, et rattachés à aucun autre événement.
 *
 * Pour tous les autres, on ne fait que compléter ce qui manque (cf. `identiteAEcrire`).
 */
export async function comptesCorrigeables(
  editionId: number,
  comptes: CompteTiers[]
): Promise<Set<number>> {
  const jamaisActives = comptes
    .filter((c) => !c.password && !c.isEmailVerified && !c.googleId && !c.facebookId)
    .map((c) => c.id)
  if (!jamaisActives.length) return new Set()
  const ailleurs = await rattaches(jamaisActives, { not: editionId })
  return new Set(jamaisActives.filter((id) => !ailleurs.has(id)))
}

export interface Identite {
  prenom?: string | null
  nom?: string | null
  phone?: string | null
}

/** Ce qu'il faut écrire sur le compte : la saisie si elle le corrige, sinon ce qui y manque. */
export function identiteAEcrire(actuelle: Identite, saisie: Identite, corrigeable: boolean) {
  const ecriture: Identite = {}
  for (const champ of ['prenom', 'nom', 'phone'] as const) {
    const valeur = saisie[champ]
    if (valeur === undefined || valeur === (actuelle[champ] ?? null)) continue
    if (corrigeable || (valeur && !actuelle[champ])) ecriture[champ] = valeur
  }
  return ecriture
}
