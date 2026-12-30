import { createError } from 'h3'

import type { PrismaTransaction } from '#server/types/prisma-helpers'

/**
 * Rattache un tarif saisi à la main au tarif HelloAsso qui le double.
 *
 * Le tarif HelloAsso reste : c'est lui que la prochaine synchronisation retrouvera, avec son prix.
 * Il reçoit les billets et les réglages du tarif manuel, qui est ensuite supprimé. Un réglage déjà
 * posé sur le tarif HelloAsso n'est jamais remplacé.
 */
export async function rattacherTarif(
  tx: PrismaTransaction,
  editionId: number,
  manuelId: number,
  importeId: number
): Promise<void> {
  const tarifs = await tx.ticketingTier.findMany({
    where: { id: { in: [manuelId, importeId] }, editionId },
    include: {
      quotas: { select: { quotaId: true } },
      handoutItems: { select: { handoutItemId: true } },
      meals: { select: { mealId: true } },
      options: { select: { optionId: true } },
      customFields: { select: { customFieldId: true } },
      treasuryEntries: { select: { entryId: true } },
    },
  })
  const manuel = tarifs.find((t) => t.id === manuelId)
  const importe = tarifs.find((t) => t.id === importeId)
  if (!manuel || !importe) throw createError({ status: 404, message: 'Tarif introuvable' })
  if (manuel.helloAssoTierId !== null || importe.helloAssoTierId === null) {
    throw createError({
      status: 400,
      message: 'Seul un tarif saisi à la main se rattache à un tarif HelloAsso',
    })
  }

  // Un tarif n'appartient qu'à une ligne de trésorerie : choisir laquelle garder changerait les
  // comptes sans le dire.
  const ligneManuelle = manuel.treasuryEntries[0]?.entryId
  const ligneImportee = importe.treasuryEntries[0]?.entryId
  if (ligneManuelle && ligneImportee && ligneManuelle !== ligneImportee) {
    throw createError({
      status: 409,
      message:
        `Les deux tarifs « ${importe.name} » alimentent deux lignes de trésorerie différentes. ` +
        "Retirez l'un d'eux de sa ligne, puis recommencez.",
    })
  }

  const deplacer = { tierId: importeId }
  await tx.ticketingOrderItem.updateMany({ where: { tierId: manuelId }, data: deplacer })

  // Ce que le tarif HelloAsso porte déjà reste tel quel ; le reste part avec le tarif manuel.
  await tx.ticketingTierQuota.updateMany({
    where: { tierId: manuelId, quotaId: { notIn: importe.quotas.map((l) => l.quotaId) } },
    data: deplacer,
  })
  await tx.ticketingTierHandoutItem.updateMany({
    where: {
      tierId: manuelId,
      handoutItemId: { notIn: importe.handoutItems.map((l) => l.handoutItemId) },
    },
    data: deplacer,
  })
  await tx.ticketingTierMeal.updateMany({
    where: { tierId: manuelId, mealId: { notIn: importe.meals.map((l) => l.mealId) } },
    data: deplacer,
  })
  await tx.ticketingTierOption.updateMany({
    where: { tierId: manuelId, optionId: { notIn: importe.options.map((l) => l.optionId) } },
    data: deplacer,
  })
  await tx.ticketingTierCustomFieldAssociation.updateMany({
    where: {
      tierId: manuelId,
      customFieldId: { notIn: importe.customFields.map((l) => l.customFieldId) },
    },
    data: deplacer,
  })
  if (ligneManuelle && !ligneImportee) {
    await tx.treasuryEntryTier.updateMany({ where: { tierId: manuelId }, data: deplacer })
  }

  // Seulement les réglages que la synchronisation n'écrit pas.
  await tx.ticketingTier.update({
    where: { id: importeId },
    data: {
      customName: importe.customName || manuel.customName,
      position: importe.position || manuel.position,
      countAsParticipant: importe.countAsParticipant && manuel.countAsParticipant,
      validFrom: importe.validFrom ?? manuel.validFrom,
      validUntil: importe.validUntil ?? manuel.validUntil,
      presenceFrom: importe.presenceFrom ?? manuel.presenceFrom,
      presenceUntil: importe.presenceUntil ?? manuel.presenceUntil,
    },
  })
  await tx.ticketingTier.delete({ where: { id: manuelId } })
}
