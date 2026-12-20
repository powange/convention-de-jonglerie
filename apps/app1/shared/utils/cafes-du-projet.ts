/**
 * Le nombre maximal de cafés offerts en un seul paiement, sur la page des coûts du projet.
 *
 * Partagé entre la page et le point d'API de paiement : ils portaient chacun leur « 50 », et le
 * plafond était trop bas pour un don généreux. Le garder fini protège d'une faute de frappe — un
 * zéro de trop enverrait vers Stripe un paiement dix fois trop gros.
 */
export const MAX_CAFES_PAR_DON = 1000
