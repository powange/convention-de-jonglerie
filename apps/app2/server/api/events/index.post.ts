import { z } from 'zod'

import { requireUserSession } from '#imports'

import {
  FIN_AVANT_DEBUT,
  finApresDebut,
  FUSEAU_PAR_DEFAUT,
  instantDe,
  schemaFuseau,
  schemaHorloge,
} from '../../../shared/dates-evenement'
import prisma from '../../utils/prisma'
import { verifierNouvelEvenement } from '../../utils/quotas'

/**
 * Crée un événement. Seul le nom est requis : on peut ne pas connaître encore les dates. Le fuseau,
 * lui, est toujours enregistré — les heures des plannings s'y lisent.
 */
const createEventSchema = z
  .object({
    name: z.string().trim().min(1, "Le nom de l'événement est requis").max(200),
    description: z.string().trim().max(2000).optional().nullable(),
    location: z.string().trim().max(200).optional().nullable(),
    timezone: schemaFuseau.optional(),
    debut: schemaHorloge.optional(),
    fin: schemaHorloge.optional(),
    // Ce qu'envoie une page ouverte avant l'arrivée de `debut` et `fin` : un jour, sans heure.
    startDate: z.coerce.date().optional().nullable(),
  })
  .refine(finApresDebut, { message: FIN_AVANT_DEBUT, path: ['fin'] })

export default defineEventHandler(async (event) => {
  const { user } = await requireUserSession(event)
  // Tout compte peut créer un événement, dans la limite des événements EN COURS de sa formule — la
  // formule gratuite comprise (décision du 26/11/2026, server/utils/quotas.ts).
  await verifierNouvelEvenement(user.id)
  const resultat = createEventSchema.safeParse(await readBody(event))
  if (!resultat.success) {
    throw createError({
      status: 400,
      message: resultat.error.issues[0]?.message ?? 'Données invalides',
    })
  }
  const data = resultat.data
  const timezone = data.timezone ?? FUSEAU_PAR_DEFAUT

  const created = await prisma.event.create({
    data: {
      name: data.name,
      description: data.description || null,
      location: data.location || null,
      timezone,
      startDate: instantDe(data.debut, timezone) ?? data.startDate ?? null,
      endDate: instantDe(data.fin, timezone),
      ownerId: user.id,
    },
  })

  return { event: created }
})
