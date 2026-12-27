// Implémentation commune : `layers/core/server/socle/limiteur-de-debit.ts`, partagée avec Flowvent (app2).
//
// Ce fichier reste l'adresse que le code et les layers importent (`#server/utils/rate-limiter`).
//
// ⚠️ CHEMIN RELATIF, et non `#core/…` — même raison que dans `validation-helpers.ts`.
export * from '../../../../layers/core/server/socle/adresse-client'
export * from '../../../../layers/core/server/socle/limiteur-de-debit'
