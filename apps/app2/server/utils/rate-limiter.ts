// Mécanique et limites communes : `layers/core/server/socle/limiteur-de-debit.ts`, partagées avec app1.
// Ne restent ici que les limites propres à Flowvent.
//
// ⚠️ CHEMIN RELATIF, et non `#core/…` : les auto-imports de Nitro suivent ces `export *`, et ne
// savent pas résoudre un alias.
import { createRateLimiter } from '../../../../layers/core/server/socle/limiteur-de-debit'

export * from '../../../../layers/core/server/socle/adresse-client'
export * from '../../../../layers/core/server/socle/limiteur-de-debit'

// Seuils relevés en dev / tests E2E pour ne pas gêner
const DEV = import.meta.dev || process.env.E2E_TEST === 'true'

/**
 * Courriels envoyés en ajoutant ou en relançant un organisateur : 30 / heure / compte. Sans elle,
 * Flowvent servirait à remplir la boîte de n'importe qui. À appeler une fois la session exigée.
 */
export const invitationRateLimiter = createRateLimiter({
  windowMs: 60 * 60 * 1000,
  max: DEV ? 1000 : 30,
  message: "Trop d'invitations envoyées, veuillez réessayer dans une heure",
  keyGenerator: (event) => {
    const user = event.context.user as { id?: number } | undefined
    return `invitation:${user?.id ?? 'anonyme'}`
  },
})

/**
 * Dépôt d'images (photo de profil) : 60 envois / heure / compte, comme app1.
 *
 * ⚠️ LA CLÉ EST LE COMPTE : à appeler APRÈS `requireAuth`, sinon tous les envois tomberaient dans
 * le même seau et le premier abus bloquerait tout le monde.
 */
export const uploadRateLimiter = createRateLimiter({
  windowMs: 60 * 60 * 1000,
  max: DEV ? 1000 : 60,
  message: "Trop d'envois d'images, veuillez réessayer plus tard",
  keyGenerator: (event) => {
    const user = event.context.user as { id?: number } | undefined
    return user?.id ? `upload:${user.id}` : 'upload:anonymous'
  },
})
