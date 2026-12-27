import { verifierNouvelEvenement } from '../../utils/quotas'

/**
 * La personne peut-elle créer un événement de plus ? La page de création le demande à l'ouverture :
 * apprendre le refus après avoir rempli le formulaire ferait tout saisir pour rien. La création
 * reste gardée par la même règle.
 */
export default defineEventHandler(async (event) => {
  const { user } = await requireUserSession(event)
  try {
    await verifierNouvelEvenement((user as { id: number }).id)
    return { possible: true, message: null }
  } catch (e) {
    const refus = e as { statusCode?: number; message?: string }
    if (refus.statusCode !== 402) throw e
    return { possible: false, message: refus.message ?? null }
  }
})
