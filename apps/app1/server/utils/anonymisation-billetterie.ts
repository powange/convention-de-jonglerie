/**
 * Réponses aux champs personnalisés d'un billet, débarrassées de ce que la personne a écrit.
 *
 * Les réponses choisies dans une liste sont gardées : les quotas, les repas et les articles à
 * remettre en dépendent, et elles n'identifient personne.
 */
export const REPONSE_ANONYMISEE = 'Réponse anonymisée'

const OUI_NON = ['oui', 'non', 'yes', 'no', 'true', 'false']

export function anonymiserReponses(
  reponses: unknown,
  choixConnus: ReadonlySet<string>
): Record<string, unknown>[] | null {
  if (!Array.isArray(reponses)) return null
  return reponses
    .filter((r): r is Record<string, unknown> => r !== null && typeof r === 'object')
    .map((reponse) => {
      const { answer } = reponse
      if (answer === null || answer === undefined || answer === '') return reponse
      if (
        typeof answer === 'string' &&
        (choixConnus.has(answer) || OUI_NON.includes(answer.trim().toLowerCase()))
      ) {
        return reponse
      }
      return { ...reponse, answer: REPONSE_ANONYMISEE }
    })
}

/** Tous les textes d'une liste de valeurs, quelle qu'en soit la forme. */
export function textesDe(valeurs: unknown): string[] {
  if (typeof valeurs === 'string') return [valeurs]
  if (valeurs === null || typeof valeurs !== 'object') return []
  return Object.values(valeurs).flatMap(textesDe)
}
