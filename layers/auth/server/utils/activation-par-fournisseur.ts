/**
 * Le fournisseur déclare-t-il l'adresse vérifiée ? Google rend un booléen ; la même information
 * circule parfois en texte dans ses jetons. Toute autre valeur, absence comprise, vaut non.
 */
export function adresseAttestee(attestation: unknown): boolean {
  return attestation === true || attestation === 'true'
}

/**
 * Ce qu'une connexion par Google écrit sur un compte à l'adresse jamais vérifiée.
 *
 * Un compte préparé par un organisateur restait « en attente » pour toujours, même une fois son
 * titulaire connecté par Google : on pouvait donc encore l'inviter, et l'activer à sa place.
 *
 * ⚠️ LE MOT DE PASSE PART AVEC L'ATTENTE. Tant que l'adresse n'est pas vérifiée, n'importe qui peut
 * s'inscrire dessus et y poser le sien ; il est sans effet, la connexion exigeant une adresse
 * vérifiée. La déclarer vérifiée en le conservant ouvrirait le compte à cet inconnu. Le titulaire,
 * lui, se connecte par Google, et peut en choisir un par « Mot de passe oublié ».
 *
 * Rien ne change (`null`) si le fournisseur n'atteste pas l'adresse, ou si elle n'est pas celle du
 * compte — retrouvé alors par son identifiant, après un changement d'adresse d'un côté.
 */
export function activationParFournisseur(
  compte: { email: string; isEmailVerified: boolean },
  fournisseur: { adresse: string; attestee: unknown }
) {
  if (compte.isEmailVerified) return null
  if (!adresseAttestee(fournisseur.attestee)) return null
  if (compte.email.toLowerCase() !== fournisseur.adresse.toLowerCase()) return null
  return {
    isEmailVerified: true,
    password: null,
    emailVerificationCode: null,
    verificationCodeExpiry: null,
  }
}
