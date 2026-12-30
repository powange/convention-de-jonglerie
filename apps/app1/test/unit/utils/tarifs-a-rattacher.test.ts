import { describe, expect, it } from 'vitest'

import { tarifsARattacher } from '../../../../../layers/ticketing/shared/utils/tarifs-a-rattacher'

const manuel = (id: number, name: string, price = 2500) => ({
  id,
  name,
  price,
  helloAssoTierId: null,
})
const importe = (id: number, name: string, price = 2500) => ({
  id,
  name,
  price,
  helloAssoTierId: id * 100,
})
const paires = (...tarifs: Parameters<typeof tarifsARattacher>[0]) =>
  tarifsARattacher(tarifs).map((p) => [p.manuel.id, p.importe.id])

describe('tarifsARattacher', () => {
  it('réunit deux tarifs de même nom, sans regarder casse, accents ni espaces', () => {
    expect(paires(manuel(1, 'Pass  Journée '), importe(2, 'pass journee'))).toEqual([[1, 2]])
  })

  it('propose aussi quand le prix diffère : c’est à l’organisateur de trancher', () => {
    expect(paires(manuel(1, 'Pass', 2500), importe(2, 'Pass', 3000))).toEqual([[1, 2]])
  })

  it('reconnaît le nom d’origine derrière un nom personnalisé', () => {
    const renomme = { ...importe(2, 'Week-end'), originalName: 'Pass', customName: 'Week-end' }
    expect(paires(manuel(1, 'Pass'), renomme)).toEqual([[1, 2]])
  })

  it('départage deux homonymes importés par le prix, ou ne propose rien', () => {
    const [a, b] = [importe(2, 'Pass', 2500), importe(3, 'Pass', 3000)]
    expect(paires(manuel(1, 'Pass', 3000), a, b)).toEqual([[1, 3]])
    expect(paires(manuel(1, 'Pass', 9900), a, b)).toEqual([])
  })

  it('ne réunit ni deux tarifs manuels, ni deux tarifs importés, ni deux noms différents', () => {
    expect(paires(manuel(1, 'Pass'), manuel(2, 'Pass'))).toEqual([])
    expect(paires(importe(1, 'Pass'), importe(2, 'Pass'))).toEqual([])
    expect(paires(manuel(1, 'Pass'), importe(2, 'Repas'))).toEqual([])
  })
})
