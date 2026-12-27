/**
 * Combien de temps le journal d'erreurs garde une ligne : mêmes durées qu'app1
 * (`apps/app1/shared/utils/retention-journal-erreurs.ts`). Une erreur traitée part après 30 jours,
 * une erreur que personne n'a traitée après 90.
 */
export const RETENTION_JOURNAL = { traitees: 30, nonTraitees: 90 } as const

const JOUR_MS = 24 * 60 * 60 * 1000

/** Ce que la purge efface, à passer à `deleteMany`. */
export function lignesPerimees(maintenant: Date) {
  const avant = (jours: number) => new Date(maintenant.getTime() - jours * JOUR_MS)
  return {
    OR: [
      { resolved: true, resolvedAt: { lt: avant(RETENTION_JOURNAL.traitees) } },
      { resolved: false, createdAt: { lt: avant(RETENTION_JOURNAL.nonTraitees) } },
    ],
  }
}
