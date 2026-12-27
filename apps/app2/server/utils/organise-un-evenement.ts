/** Cette personne gère-t-elle au moins un événement : le sien, ou un autre comme organisatrice ? */
export async function organiseUnEvenement(userId: number): Promise<boolean> {
  const compte = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      isGlobalAdmin: true,
      events: { select: { id: true }, take: 1 },
      organizers: { where: { editions: { some: {} } }, select: { id: true }, take: 1 },
    },
  })
  return !!compte && (compte.isGlobalAdmin || !!compte.events.length || !!compte.organizers.length)
}
