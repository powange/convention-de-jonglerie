import { createHash } from 'node:crypto'

import { userBasicSelect } from '#server/utils/prisma-select-helpers'

/**
 * Les jetons d'API ne sont conservés que sous forme d'empreinte : ni la base ni ses sauvegardes ne
 * permettent de les retrouver. La valeur n'est montrée qu'une fois, à la création.
 *
 * Un SHA-256 simple suffit : un jeton est tiré au hasard sur 128 bits, il ne se devine pas comme un
 * mot de passe.
 *
 * ⚠️ La migration `api_token_empreinte` calcule la même valeur en SQL : les deux vont ensemble.
 */
const PREFIXE = 'sha256:'

export function empreinteDuJeton(jeton: string): string {
  return PREFIXE + createHash('sha256').update(jeton).digest('hex')
}

export function estUneEmpreinte(valeur: string): boolean {
  return valeur.startsWith(PREFIXE)
}

/** Ce que l'administration affiche pour distinguer deux jetons. */
export function finDuJeton(jeton: string): string {
  return jeton.slice(-4)
}

/** Les champs rendus à l'administration : jamais `token`. */
export const apiTokenAdminSelect = {
  id: true,
  name: true,
  tokenEnd: true,
  isActive: true,
  scopes: true,
  lastUsedAt: true,
  createdAt: true,
  createdBy: { select: userBasicSelect },
} as const
