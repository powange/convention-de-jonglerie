import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { describe, expect, it } from 'vitest'

import { activationParFournisseur } from '#auth/server/utils/activation-par-fournisseur'

const compte = { email: 'camille@exemple.fr', isEmailVerified: false }

describe('activation d’un compte par Google', () => {
  it('⚠️ vérifie l’adresse et EFFACE le mot de passe, qu’un inconnu a pu poser', () => {
    expect(
      activationParFournisseur(compte, { adresse: 'Camille@exemple.fr', attestee: true })
    ).toMatchObject({ isEmailVerified: true, password: null })
  })

  it.each([
    [
      'le compte est déjà vérifié',
      { ...compte, isEmailVerified: true },
      'camille@exemple.fr',
      true,
    ],
    ['Google n’atteste pas l’adresse', compte, 'camille@exemple.fr', false],
    ['l’attestation manque', compte, 'camille@exemple.fr', undefined],
    ['l’adresse n’est pas celle du compte', compte, 'autre@exemple.fr', true],
  ])('ne touche à rien si %s', (_, c, adresse, attestee) => {
    expect(activationParFournisseur(c, { adresse, attestee })).toBeNull()
  })
})

// La page de connexion est commune aux deux applications, mais chacune porte ses textes.
describe('refus d’une adresse que Google n’atteste pas', () => {
  it.each(['app1/i18n/locales/fr/auth.json', 'app2/i18n/locales/fr.json'])(
    'a son texte dans %s',
    (fichier) => {
      const chemin = join(import.meta.dirname, '../../../..', fichier)
      const { auth } = JSON.parse(readFileSync(chemin, 'utf8'))
      expect(auth.google_email_unverified_title).toBeTruthy()
      expect(auth.google_email_unverified_description).toBeTruthy()
    }
  )
})
