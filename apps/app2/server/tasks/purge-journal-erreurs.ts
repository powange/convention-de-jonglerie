import { lignesPerimees } from '../../shared/retention-journal-erreurs'

/** Efface du journal d'erreurs les lignes périmées (durées : `shared/retention-journal-erreurs.ts`). */
export default defineTask({
  meta: {
    name: 'purge-journal-erreurs',
    description: "Efface les anciennes lignes du journal d'erreurs",
  },
  async run() {
    const { count } = await prisma.apiErrorLog.deleteMany({ where: lignesPerimees(new Date()) })
    if (count) console.log(`[CRON purge-journal-erreurs] ${count} ligne(s) effacée(s)`)
    return { result: { effacees: count } }
  },
})
