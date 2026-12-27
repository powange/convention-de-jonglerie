import { droitsSurEvenement } from './droits-evenement'

import type { H3Event } from 'h3'

/**
 * Ce qu'un visiteur peut lire d'un événement — contrat d'hôte des layers (app1 a le sien, sur le
 * statut de l'édition). Flowvent n'a pas d'état « brouillon » : c'est la publication d'une page qui
 * montre son contenu (décision de l'utilisateur, 27/12/2026). Le `status` de l'événement vaut
 * « publié » dès sa création et ne dit donc rien.
 */

/** Ses tarifs et son programme sont-ils publics ? Oui si l'organisateur a publié sa page. */
export async function evenementPublie(eventId: number): Promise<boolean> {
  const e = await prisma.event.findUnique({
    where: { id: eventId },
    select: { pagePublique: true },
  })
  return !!e?.pagePublique
}

/**
 * Ses équipes de bénévoles se montrent-elles à qui voudrait candidater ? Oui si l'organisateur a
 * publié la page des bénévoles ou ouvert les candidatures : le formulaire les propose, et il se
 * partage sans que la page de l'événement soit publiée.
 */
export async function benevolatPublie(eventId: number): Promise<boolean> {
  const e = await prisma.event.findUnique({
    where: { id: eventId },
    select: {
      volunteersEnabled: true,
      volunteerSettings: { select: { pagePublic: true, open: true } },
    },
  })
  return !!e?.volunteersEnabled && !!(e.volunteerSettings?.pagePublic || e.volunteerSettings?.open)
}

/** Cette personne fait-elle partie de l'organisation, à un titre quelconque ? */
export const estDeLOrganisation = async (_event: H3Event, eventId: number, userId: number) =>
  (await droitsSurEvenement(eventId, userId)).voir
