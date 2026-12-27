import { describe, expect, it } from 'vitest'

import {
  adresseAEcrire,
  comptesQuiRefusent,
  verdictDAdresse,
} from '../../../../../layers/ticketing/shared/utils/adresse-modifiable-au-guichet'

/**
 * Le droit du guichet à réécrire l'adresse de courriel d'un compte.
 *
 * Deux erreurs opposées coûtent ici, et aucune ne se voit à l'écran.
 *
 * Trop permissif : réécrire l'adresse d'un compte en usage reviendrait à en disposer à la place de
 * son titulaire. Le guichet est tenu, entre autres, par des bénévoles en créneau de contrôle
 * d'accès.
 *
 * Trop strict : refuser une validation d'entrée parce que l'écran a renvoyé l'adresse déjà
 * enregistrée bloquerait une file d'attente pour rien. L'écran pré-remplit ce champ et l'envoie à
 * chaque validation — l'immense majorité des appels ne demandent AUCUN changement.
 */

const JAMAIS_ACTIVE = { id: 1, email: 'alicee@exemple.fr', corrigeable: true }
const EN_USAGE = { id: 2, email: 'bob@exemple.fr', corrigeable: false }

describe('verdictDAdresse', () => {
  it('laisse corriger la faute de frappe d’un compte jamais activé', () => {
    // Le cas pour lequel ce champ existe : un artiste ajouté à la main, une lettre en trop.
    expect(verdictDAdresse(JAMAIS_ACTIVE, 'alice@exemple.fr')).toEqual({ decision: 'corrigeable' })
  })

  it('FIGE l’adresse d’un compte en usage', () => {
    // Le compte appartient à quelqu'un.
    expect(verdictDAdresse(EN_USAGE, 'pirate@exemple.fr')).toEqual({ decision: 'figee' })
  })

  it('ne voit aucun changement quand l’écran renvoie l’adresse enregistrée', () => {
    // Le cas ordinaire, et de loin le plus fréquent. Le traiter comme un changement ferait
    // refuser la validation d'entrée de toute personne au compte en usage.
    expect(verdictDAdresse(EN_USAGE, 'bob@exemple.fr')).toEqual({ decision: 'inchangee' })
    expect(verdictDAdresse(JAMAIS_ACTIVE, 'alicee@exemple.fr')).toEqual({ decision: 'inchangee' })
  })

  it('ignore la casse et les espaces de bord', () => {
    // Un champ pré-rempli dans lequel on clique peut revenir légèrement différent. Ce n'est pas
    // une demande de changement, et la refuser bloquerait une entrée sans raison lisible.
    expect(verdictDAdresse(EN_USAGE, '  BOB@Exemple.FR ')).toEqual({ decision: 'inchangee' })
  })

  it('traite une adresse absente ou vide comme « on n’y touche pas »', () => {
    // Les écrans envoient le bloc entier à chaque validation : une absence n'est pas une demande
    // de suppression, et l'interpréter ainsi viderait l'adresse du compte.
    expect(verdictDAdresse(EN_USAGE, undefined)).toEqual({ decision: 'inchangee' })
    expect(verdictDAdresse(EN_USAGE, null)).toEqual({ decision: 'inchangee' })
    expect(verdictDAdresse(EN_USAGE, '   ')).toEqual({ decision: 'inchangee' })
  })

  it('ne fige rien sur un compte jamais activé, quelle que soit l’adresse', () => {
    expect(verdictDAdresse(JAMAIS_ACTIVE, 'nimporte@exemple.fr')).toEqual({
      decision: 'corrigeable',
    })
  })
})

describe('comptesQuiRefusent', () => {
  it('nomme les comptes qui bloquent, plutôt que de rendre un simple non', () => {
    // « L'adresse de ce compte ne se modifie plus ici » se comprend au comptoir ; « refusé » envoie
    // chercher quelqu'un.
    expect(comptesQuiRefusent([JAMAIS_ACTIVE, EN_USAGE], 'autre@exemple.fr')).toEqual([EN_USAGE])
  })

  it('ne bloque rien quand l’adresse ne change pour personne', () => {
    expect(comptesQuiRefusent([EN_USAGE], 'bob@exemple.fr')).toEqual([])
  })

  it('ne bloque rien quand aucun compte n’est en usage', () => {
    expect(comptesQuiRefusent([JAMAIS_ACTIVE], 'autre@exemple.fr')).toEqual([])
  })
})

describe('adresseAEcrire', () => {
  it('est vrai dès qu’un compte change réellement d’adresse', () => {
    expect(adresseAEcrire([JAMAIS_ACTIVE], 'alice@exemple.fr')).toBe(true)
  })

  it('est faux quand l’adresse soumise est déjà celle du compte', () => {
    // Évite une écriture inutile, et surtout le recalcul d'une empreinte de gravatar identique.
    expect(adresseAEcrire([JAMAIS_ACTIVE], 'alicee@exemple.fr')).toBe(false)
  })

  it('est faux quand seul un compte FIGÉ changerait', () => {
    // Le refus se décide ailleurs ; ici on ne dit que ce qu'il y aurait à écrire.
    expect(adresseAEcrire([EN_USAGE], 'autre@exemple.fr')).toBe(false)
  })

  it('est faux sur une liste vide', () => {
    expect(adresseAEcrire([], 'autre@exemple.fr')).toBe(false)
  })
})
