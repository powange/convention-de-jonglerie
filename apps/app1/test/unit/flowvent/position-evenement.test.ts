import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { chargerFlowvent } from './charger'

/**
 * L'adresse d'un événement change : sa position est recalculée. Quand elle ne peut pas l'être,
 * l'écran doit savoir pourquoi — l'événement disparaissait de la carte sans un mot.
 */
const ACTUEL = {
  imageUrl: null,
  appIconUrl: null,
  addressLine1: 'Place Bellecour',
  postalCode: '69002',
  city: 'Lyon',
  country: 'France',
  latitude: 45.75,
  longitude: 4.83,
}
const SAISIE = {
  name: 'Essai',
  description: null,
  location: null,
  timezone: 'Europe/Paris',
  debut: null,
  fin: null,
  latitude: ACTUEL.latitude,
  longitude: ACTUEL.longitude,
}
const update = vi.fn()
const nominatim = vi.fn()
let corps: Record<string, unknown>

const { default: enregistrer } = chargerFlowvent('server/api/events/[id].put.ts', {
  globales: {
    prisma: { event: { findUniqueOrThrow: async () => ACTUEL, update } },
    requireUserSession: async () => ({ user: { id: 1 } }),
    readBody: async () => corps,
    createSuccessResponse: (data: unknown) => ({ success: true, data }),
  },
  modules: {
    'utils/affiche-evenement': {
      afficheAEnregistrer: async () => ({ conclure: async () => {}, annuler: async () => {} }),
    },
    'utils/droits-evenement': { droitsSurEvenement: async () => ({ voir: true, modifier: true }) },
    'utils/evenement-public': { idDepuisLaRoute: async () => 3 },
  },
})
const enregistre = () => update.mock.calls[0]![0].data
const reponse = (contenu: unknown, ok = true) => ({
  ok,
  status: ok ? 200 : 503,
  json: async () => contenu,
})

beforeEach(() => {
  corps = { ...SAISIE, city: 'Villeurbanne' }
  update.mockReset().mockResolvedValue({ id: 3 })
  nominatim.mockReset()
  vi.stubGlobal('fetch', nominatim)
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('Flowvent — la position quand l’adresse change', () => {
  it('place l’événement à sa nouvelle adresse', async () => {
    nominatim.mockResolvedValue(reponse([{ lat: '45.77', lon: '4.88' }]))
    expect((await enregistrer({})).data.position).toBe('placee')
    expect(enregistre()).toMatchObject({ latitude: 45.77, longitude: 4.88 })
  })

  it.each([
    ['introuvable', () => nominatim.mockResolvedValue(reponse([]))],
    ['indisponible', () => nominatim.mockResolvedValue(reponse(null, false))],
    ['indisponible', () => nominatim.mockRejectedValue(new Error('délai dépassé'))],
  ])('adresse %s : enregistre, vide l’ancienne position et le dit', async (etat, preparer) => {
    preparer()
    expect((await enregistrer({})).data.position).toBe(etat)
    expect(enregistre()).toMatchObject({ city: 'Villeurbanne', latitude: null, longitude: null })
  })

  it('ne cherche rien, et ne dit rien, quand l’adresse ne change pas', async () => {
    corps = { ...SAISIE }
    expect((await enregistrer({})).data.position).toBeUndefined()
    expect(nominatim).not.toHaveBeenCalled()
    expect(enregistre()).not.toHaveProperty('latitude')
  })

  it('garde des coordonnées saisies à la main avec la nouvelle adresse', async () => {
    corps = { ...SAISIE, city: 'Villeurbanne', latitude: 45.1, longitude: 4.1 }
    await enregistrer({})
    expect(nominatim).not.toHaveBeenCalled()
    expect(enregistre()).toMatchObject({ latitude: 45.1, longitude: 4.1 })
  })
})
