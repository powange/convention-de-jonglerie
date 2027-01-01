import { beforeEach, describe, expect, it, vi } from 'vitest'

import { chargerFlowvent } from './charger'

/**
 * Le courriel « vous approchez de la limite » part une fois l'ajout FAIT, sur l'usage réel : la
 * garde, qui passe avant, n'annonce rien.
 */
const PLAFOND = 75
const etat = { usage: 0, admin: false, alertesQuota: null as unknown }
const sendEmail = vi.fn(async (_courriel: { to: string; subject: string }) => true)
const compter = vi.fn(async () => etat.usage)
const couverture = {
  formule: 'association',
  payant: true,
  plafonds: { evenements: 3, benevoles: PLAFOND, artistes: null, organisateurs: 5 },
}
const prisma = {
  user: { findUnique: async () => ({ isGlobalAdmin: etat.admin }) },
  event: {
    findUnique: async () => ({
      ownerId: 1,
      name: 'Balles',
      publicId: 'balles',
      alertesQuota: etat.alertesQuota,
      owner: { email: 'camille@exemple.fr', prenom: 'Camille', pseudo: 'cam', subscription: null },
    }),
    update: async ({ data }: { data: { alertesQuota: unknown } }) => {
      etat.alertesQuota = data.alertesQuota
    },
  },
  editionVolunteerApplication: { count: compter },
  editionArtist: { count: compter },
}
const { verifierAjout, signalerAjout } = chargerFlowvent('server/utils/quotas.ts', {
  modules: {
    './prisma': { __esModule: true, default: prisma },
    './emailService': { sendEmail, getSiteUrl: () => 'https://flowvent.org' },
    './subscription': {
      couvertureDe: () => couverture,
      couvertureDuCompte: async () => couverture,
      selectionCouverture: {},
    },
  },
})
const laisserFinir = () => new Promise((fini) => setTimeout(fini, 10))

describe('Flowvent — alerte de plafond après l’ajout', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    Object.assign(etat, { usage: 59, admin: false, alertesQuota: null })
  })

  it('la garde n’écrit à personne : l’ajout peut encore échouer', async () => {
    await verifierAjout(1, 'benevoles', { userId: 2 })
    await laisserFinir()
    expect(sendEmail).not.toHaveBeenCalled()
    expect(etat.alertesQuota).toBeNull()
  })

  it('écrit au propriétaire une fois l’ajout fait, puis se tait', async () => {
    etat.usage = 60 // 80 % de 75
    signalerAjout(1, 'benevoles', { userId: 2 })
    await laisserFinir()
    expect(sendEmail.mock.calls.map(([c]) => c.to)).toEqual(['camille@exemple.fr'])
    expect(etat.alertesQuota).toEqual({ benevoles: { palier: 'alerte', plafond: PLAFOND } })
    signalerAjout(1, 'benevoles', { userId: 2 })
    await laisserFinir()
    expect(sendEmail).toHaveBeenCalledTimes(1)
  })

  it('n’écrit ni sous le seuil, ni sans plafond, ni pour un administrateur', async () => {
    signalerAjout(1, 'benevoles', { userId: 2 })
    await laisserFinir()
    etat.usage = 500
    signalerAjout(1, 'artistes', { userId: 2 })
    await laisserFinir()
    etat.admin = true
    signalerAjout(1, 'benevoles', { userId: 2 })
    await laisserFinir()
    expect(sendEmail).not.toHaveBeenCalled()
  })

  it('une panne ne remonte pas à l’ajout', async () => {
    const journal = vi.spyOn(console, 'error').mockImplementation(() => {})
    compter.mockRejectedValueOnce(new Error('base indisponible'))
    expect(() => signalerAjout(1, 'benevoles', { userId: 2 })).not.toThrow()
    await laisserFinir()
    expect(journal).toHaveBeenCalledOnce()
    journal.mockRestore()
  })
})
