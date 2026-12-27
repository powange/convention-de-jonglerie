import { z } from 'zod'

import { fuseauUtilisable, versInstant } from '#core/shared/utils/fuseau-edition'

/**
 * Les dates d'un événement, telles que les reçoivent la création et la modification.
 *
 * Elles arrivent en HORLOGE MURALE (`AAAA-MM-JJTHH:MM`, ce que montre un champ date-heure) et sont
 * ancrées par le serveur dans le fuseau de l'événement — jamais dans celui du navigateur.
 */
export const schemaHorloge = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/, 'Date et heure invalides')
  .refine((h) => versInstant(h, 'UTC') !== '', 'Date et heure invalides')
  .nullable()

export const schemaFuseau = z
  .string()
  .refine((f) => !!fuseauUtilisable(f), 'Fuseau horaire inconnu')

export const FUSEAU_PAR_DEFAUT = 'Europe/Paris'
export const FIN_AVANT_DEBUT = 'La fin doit suivre le début'

export const finApresDebut = (d: { debut?: string | null; fin?: string | null }) =>
  !d.debut || !d.fin || d.fin >= d.debut

/** L'instant à enregistrer, ou null sans date. */
export const instantDe = (horloge: string | null | undefined, fuseau: string) =>
  horloge ? new Date(versInstant(horloge, fuseau)) : null
