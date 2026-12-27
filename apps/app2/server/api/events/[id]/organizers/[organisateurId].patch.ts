import { selectionDroits } from '../../../../utils/droits-evenement'
import {
  droitsAffiches,
  droitsEnBase,
  exigerDroitsAccordables,
  exigerGestionDesOrganisateurs,
  organisateurDeLaRoute,
  schemaDroits,
} from '../../../../utils/organisateurs-evenement'

import type { CleDroit } from '../../../../../shared/modules-evenement'

/**
 * Règle les droits d'un organisateur (un ou plusieurs domaines à la fois). Personne ne modifie les
 * siens, ni un droit qu'il n'a pas ; le propriétaire et un administrateur ne sont pas concernés.
 */
const schema = schemaDroits.refine((d) => Object.keys(d).length > 0, 'Aucun droit à modifier')

export default defineEventHandler(async (event) => {
  const { eventId, userId, droits } = await exigerGestionDesOrganisateurs(event)
  const ligne = await organisateurDeLaRoute(event, eventId)
  const resultat = schema.safeParse(await readBody(event))
  if (!resultat.success) {
    throw createError({
      status: 400,
      message: resultat.error.issues[0]?.message ?? 'Données invalides',
    })
  }
  const actuels = droitsAffiches(ligne)
  const changes = (Object.keys(resultat.data) as CleDroit[]).filter(
    (cle) => resultat.data[cle] !== undefined && resultat.data[cle] !== actuels[cle]
  )
  if (changes.length && !droits.supprimer && ligne.organizer.userId === userId) {
    throw createError({ status: 403, message: 'Vous ne pouvez pas modifier vos propres droits' })
  }
  exigerDroitsAccordables(droits, changes)

  const maj = await prisma.editionOrganizer.update({
    where: { id: ligne.id },
    data: droitsEnBase(resultat.data),
    select: selectionDroits,
  })
  return createSuccessResponse({ droits: droitsAffiches(maj) }, 'Droits mis à jour')
})
