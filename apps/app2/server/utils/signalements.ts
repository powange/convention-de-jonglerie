/** Distinctes et non traitées. Ces signalements viennent de n'importe qui : ils ne doivent pas remplir la base. */
const LIGNES_OUVERTES_MAX = 100

/**
 * Range un signalement (ce n'est pas une panne) dans le journal d'erreurs, Administration → Erreurs.
 * Une seule ligne par message, tant qu'elle n'est pas traitée. Aucune notification.
 *
 * ⚠️ `message` et `page` sont enregistrés tels quels : à l'appelant d'en retirer jetons et paramètres.
 */
export async function consignerSignalement(s: {
  type: string
  message: string
  method: string
  statusCode: number
  page: string
  userAgent?: string
}): Promise<void> {
  const message = s.message.slice(0, 500)
  const ouvertes = { errorType: s.type, resolved: false }
  if (await prisma.apiErrorLog.findFirst({ where: { ...ouvertes, message }, select: { id: true } }))
    return
  if ((await prisma.apiErrorLog.count({ where: ouvertes })) >= LIGNES_OUVERTES_MAX) return
  await prisma.apiErrorLog.create({
    data: {
      message,
      statusCode: s.statusCode,
      errorType: s.type,
      method: s.method,
      url: s.page,
      path: s.page.slice(0, 191),
      userAgent: s.userAgent?.slice(0, 500) ?? null,
    },
  })
}
