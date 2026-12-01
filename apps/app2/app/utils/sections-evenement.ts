/**
 * Les sections publiques d'un événement Flowvent : informations, programme, carte du site, FAQ,
 * bénévoles — chacune seulement si elle est publiée. Une seule liste pour les deux présentations :
 * les onglets dans le navigateur (`EvenementOnglets`) et le menu latéral de l'application installée
 * (`EvenementMenuApplication`).
 *
 * ⚠️ Ce fichier se suffit à lui-même (aucun import) : un test d'app1 le transpile et l'exécute
 * tel quel (apps/app1/test/unit/utils/flowvent-sections-evenement.test.ts).
 */

export interface SectionsPubliees {
  programme?: boolean
  carte?: boolean
  faq?: boolean
  benevoles?: boolean
}

export interface SectionEvenement {
  label: string
  icon: string
  to: string
  exact?: boolean
}

export function sectionsEvenement(
  publicId: string,
  publiees: SectionsPubliees
): SectionEvenement[] {
  const base = `/events/${publicId}`
  return [
    { label: 'Informations', icon: 'i-heroicons-information-circle', to: base, exact: true },
    ...(publiees.programme
      ? [{ label: 'Programme', icon: 'i-heroicons-calendar-days', to: `${base}/program` }]
      : []),
    ...(publiees.carte
      ? [{ label: 'Carte du site', icon: 'i-heroicons-map', to: `${base}/map` }]
      : []),
    ...(publiees.faq
      ? [{ label: 'FAQ', icon: 'i-heroicons-question-mark-circle', to: `${base}/faq` }]
      : []),
    ...(publiees.benevoles
      ? [{ label: 'Bénévoles', icon: 'i-heroicons-hand-raised', to: `${base}/volunteers` }]
      : []),
  ]
}
