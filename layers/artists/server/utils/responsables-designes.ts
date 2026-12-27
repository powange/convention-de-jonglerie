import { exigerCompteDesigne } from '#core/server/utils/compte-tiers'

interface Responsables {
  pickupResponsibleId?: number | null
  dropoffResponsibleId?: number | null
}

/**
 * Les personnes chargées d'aller chercher et de raccompagner un artiste : l'artiste voit leur nom et
 * leur téléphone. On n'y met donc que quelqu'un qu'on a désigné par son adresse, ou qui est déjà de
 * l'événement. Un responsable déjà enregistré n'est pas revérifié : la fiche entière repart à chaque
 * enregistrement.
 */
export async function exigerResponsablesDesignes(demande: {
  editionId: number
  auteurId: number
  recu: Responsables & {
    pickupResponsibleEmail?: string | null
    dropoffResponsibleEmail?: string | null
  }
  enPlace?: Responsables
}): Promise<void> {
  const { editionId, auteurId, recu, enPlace } = demande
  const trajets = [
    [recu.pickupResponsibleId, enPlace?.pickupResponsibleId, recu.pickupResponsibleEmail],
    [recu.dropoffResponsibleId, enPlace?.dropoffResponsibleId, recu.dropoffResponsibleEmail],
  ] as const
  for (const [userId, actuel, adresse] of trajets) {
    if (!userId || userId === actuel) continue
    await exigerCompteDesigne({ editionId, auteurId, userId, adresse })
  }
}
