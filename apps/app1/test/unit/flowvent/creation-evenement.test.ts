import { beforeEach, describe, expect, it, vi } from 'vitest'

import { chargerFlowvent, ErreurHttp } from './charger'

/** Un événement naît avec son fuseau, et ses dates quand on les connaît. */
const create = vi.fn(async ({ data }: any) => ({ id: 1, ...data }))
const verifierNouvelEvenement = vi.fn()
let corps: Record<string, unknown> = {}

const appeler = (fichier: string) =>
  chargerFlowvent(`server/api/events/${fichier}`, {
    globales: {
      readBody: async () => corps,
      requireUserSession: async () => ({ user: { id: 4 } }),
    },
    modules: {
      '#imports': { requireUserSession: async () => ({ user: { id: 4 } }) },
      'utils/prisma': { default: { event: { create } }, __esModule: true },
      'utils/quotas': { verifierNouvelEvenement },
    },
  }).default({})
const creer = async (c: Record<string, unknown>) => {
  corps = { name: 'Festival', ...c }
  return (await appeler('index.post.ts')).event
}

describe('Flowvent — créer un événement', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    verifierNouvelEvenement.mockResolvedValue(undefined)
  })

  it('ancre début et fin dans le fuseau de l’événement', async () => {
    const e = await creer({
      timezone: 'America/Montreal',
      debut: '2027-07-10T10:00',
      fin: '2027-07-12T18:00',
    })
    expect(e.startDate.toISOString()).toBe('2027-07-10T14:00:00.000Z')
    expect(e.endDate.toISOString()).toBe('2027-07-12T22:00:00.000Z')
    expect(e.timezone).toBe('America/Montreal')
  })

  it('accepte un événement sans dates', async () => {
    const e = await creer({ timezone: 'Europe/Paris', debut: null, fin: null })
    expect(e).toMatchObject({ startDate: null, endDate: null, timezone: 'Europe/Paris' })
  })

  it('accepte encore ce qu’envoie une page ouverte avant ce changement', async () => {
    const e = await creer({ startDate: '2027-07-10' })
    expect(e.startDate.toISOString()).toBe('2027-07-10T00:00:00.000Z')
    expect(e.timezone).toBe('Europe/Paris')
  })

  it.each([
    ['une fin avant le début', { debut: '2027-07-10T10:00', fin: '2027-07-09T10:00' }],
    ['un fuseau inconnu', { timezone: 'Lune/Tycho' }],
    ['un jour qui n’existe pas', { debut: '2027-02-30T10:00' }],
    ['un nom vide', { name: ' ' }],
  ])('refuse %s par un 400 expliqué', async (_nom, c) => {
    const refus = await creer(c).catch((e) => e)
    expect(refus).toMatchObject({ status: 400 })
    expect(refus.message).toBeTruthy()
    expect(create).not.toHaveBeenCalled()
  })

  it('dit à l’ouverture de la page si le plafond est atteint', async () => {
    expect(await appeler('creation.get.ts')).toEqual({ possible: true, message: null })
    verifierNouvelEvenement.mockRejectedValue(
      Object.assign(new Error('Plafond atteint'), { statusCode: 402 })
    )
    expect(await appeler('creation.get.ts')).toEqual({
      possible: false,
      message: 'Plafond atteint',
    })
  })

  it('ne prend pas une panne pour un plafond atteint', async () => {
    verifierNouvelEvenement.mockRejectedValue(new ErreurHttp({ status: 503, message: 'Panne' }))
    await expect(appeler('creation.get.ts')).rejects.toThrow('Panne')
  })
})
