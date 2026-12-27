import { NotificationHelpers, safeNotify } from '#server/utils/notification-service'
import { organisateursHabilitesSurLesArtistes } from '#server/utils/organisateurs-des-artistes'
import { utilisateursResponsablesDeLEquipe } from '#volunteers/server/utils/editions/volunteers/responsables-equipe'

/**
 * Prévenir ceux qui attendent quelqu'un que cette personne vient d'entrer.
 *
 * Ces envois partent APRÈS la réponse du guichet (`apresLaReponse`) : la file n'a pas à attendre
 * que chaque responsable soit prévenu. Ils ne reçoivent que les entrées réellement validées par
 * l'appel, pas les identifiants reçus : une personne déjà entrée n'est pas annoncée deux fois.
 */

const identiteSelect = { select: { id: true, pseudo: true, prenom: true, nom: true } } as const

const nomComplet = (user: { prenom: string | null; nom: string | null; pseudo: string }) =>
  `${user.prenom || ''} ${user.nom || ''}`.trim() || user.pseudo

/** Prévient les responsables des équipes de chaque bénévole arrivé, une fois chacun. */
export async function annoncerArriveesDeBenevoles(
  editionId: number,
  applicationIds: number[]
): Promise<void> {
  const candidatures = await prisma.editionVolunteerApplication.findMany({
    where: { id: { in: applicationIds }, eventId: editionId },
    select: {
      id: true,
      user: identiteSelect,
      teamAssignments: { select: { team: { select: { id: true, name: true } } } },
    },
  })

  const responsables = new Map<string, number[]>()
  for (const candidature of candidatures) {
    // Une personne peut répondre de plusieurs équipes du même bénévole : un seul message, qui
    // les nomme toutes.
    const equipesParResponsable = new Map<number, string[]>()
    for (const { team } of candidature.teamAssignments) {
      if (!responsables.has(team.id)) {
        responsables.set(team.id, await utilisateursResponsablesDeLEquipe(editionId, team.id))
      }
      for (const userId of responsables.get(team.id)!) {
        equipesParResponsable.set(userId, [...(equipesParResponsable.get(userId) ?? []), team.name])
      }
    }

    for (const [userId, equipes] of equipesParResponsable) {
      await safeNotify(
        () =>
          NotificationHelpers.volunteerArrival(
            userId,
            nomComplet(candidature.user),
            candidature.user.pseudo,
            equipes.join(', '),
            editionId,
            candidature.id
          ),
        'notification arrivée bénévole'
      )
    }
  }
}

/**
 * Prévient ceux qui répondent des artistes : le contrat d'hôte, commun à l'appel à spectacles
 * (app1 : créateur, auteur de la convention, organisateurs habilités ; Flowvent : propriétaire et
 * droit « gérer les artistes »).
 */
export async function annoncerArriveesDArtistes(
  editionId: number,
  artistIds: number[]
): Promise<void> {
  // Lue une seule fois : elle ne dépend que de l'édition, pas de l'artiste.
  const responsablesDesArtistes = await organisateursHabilitesSurLesArtistes(editionId)
  const artistes = await prisma.editionArtist.findMany({
    where: { id: { in: artistIds }, editionId },
    select: {
      id: true,
      user: identiteSelect,
      // distinct : un artiste jouant dans plusieurs numéros d'un cabaret a autant de liens
      // ShowArtist pour le même spectacle, qui apparaîtrait sinon en double
      shows: { distinct: ['showId'], select: { show: { select: { title: true } } } },
    },
  })

  for (const artiste of artistes) {
    const spectacles = artiste.shows.map(({ show }) => show.title)
    for (const userId of responsablesDesArtistes) {
      await safeNotify(
        () =>
          NotificationHelpers.artistArrival(
            userId,
            nomComplet(artiste.user),
            editionId,
            artiste.id,
            spectacles.length > 0 ? spectacles : undefined
          ),
        'notification arrivée artiste'
      )
    }
  }
}
