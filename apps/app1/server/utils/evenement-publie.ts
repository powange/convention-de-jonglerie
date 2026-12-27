import type { H3Event } from 'h3'

import { editionVisiblePubliquement } from '#core/shared/utils/visibilite-edition'
import { canAccessEditionData } from '#server/utils/permissions/edition-permissions'

/**
 * Ce qu'un visiteur peut lire d'une édition — contrat d'hôte des layers (Flowvent a le sien, sur la
 * publication de la page de l'événement). Ici, le statut de l'édition décide de tout.
 */
async function editionVisible(editionId: number): Promise<boolean> {
  const edition = await prisma.edition.findUnique({
    where: { id: editionId },
    select: { status: true },
  })
  return !!edition && editionVisiblePubliquement(edition.status)
}

/** Ses tarifs et son programme sont-ils publics ? */
export const evenementPublie = editionVisible

/** Ses équipes de bénévoles se montrent-elles à qui voudrait candidater ? */
export const benevolatPublie = editionVisible

/** Cette personne fait-elle partie de l'organisation, à un titre quelconque ? */
export const estDeLOrganisation = (event: H3Event, editionId: number, userId: number) =>
  canAccessEditionData(editionId, userId, event)
