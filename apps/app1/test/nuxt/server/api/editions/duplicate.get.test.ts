import { describe, it, expect, vi, beforeEach } from 'vitest'

const getConventionForEditionCreation = vi.hoisted(() => vi.fn(async () => ({ id: 1 })))

vi.mock('../../../../../server/utils/permissions/convention-permissions', () => ({
  getConventionForEditionCreation,
}))

vi.mock('../../../../../server/utils/auth-utils', () => ({
  requireAuth: vi.fn((event: any) => {
    if (!event?.context?.user) {
      throw createError({ status: 401, message: 'Unauthorized' })
    }
    return event.context.user
  }),
}))

import handler from '../../../../../server/api/editions/[id]/duplicate.get'
import { global } from '../../../globales-nitro'

const prismaMock = (globalThis as any).prisma

/**
 * L'aperçu de la duplication : ce que chaque case emporterait, et ce qui ne part jamais.
 *
 * La fenêtre décoche d'elle-même une section vide et liste « Ne sera pas recopié » à partir de ces
 * nombres : un compte qui viserait la mauvaise édition, ou mélangerait les tarifs importés de
 * HelloAsso aux tarifs manuels, ferait promettre à l'organisateur une copie qui n'aura pas lieu.
 */

const UTILISATEUR = { id: 9, pseudo: 'Alex' }
const evenement = { context: { user: UTILISATEUR, params: { id: '1' } } }

const source = {
  conventionId: 1,
  name: 'Convention des Balles 2026',
  startDate: new Date('2026-06-01'),
  endDate: new Date('2026-06-03'),
  timezone: 'Europe/Paris',
  imageUrl: 'affiche.webp',
  event: { volunteerSettings: { eventId: 1 } },
}

describe('GET /api/editions/[id]/duplicate', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    global.getRouterParam = vi.fn().mockReturnValue('1')
    getConventionForEditionCreation.mockResolvedValue({ id: 1 } as never)
    prismaMock.edition.findUnique.mockResolvedValue(source)
  })

  it('sépare les tarifs manuels, recopiés, des tarifs importés, laissés derrière', async () => {
    prismaMock.ticketingTier.count.mockImplementation(async ({ where }: any) =>
      where.helloAssoTierId === null ? 3 : 2
    )

    const reponse: any = await handler(evenement as any)

    expect(reponse.data.sections.billetterie.tarifs).toBe(3)
    expect(reponse.data.nonCopie.tarifsImportes).toBe(2)
    // Les comptes portent sur l'édition demandée.
    expect(prismaMock.ticketingTier.count.mock.calls[0][0].where.editionId).toBe(1)
  })

  it('compte l’affiche et les réglages bénévoles comme présents ou absents', async () => {
    const avec: any = await handler(evenement as any)
    expect(avec.data.sections.affiche.affiche).toBe(1)
    expect(avec.data.sections.reglagesBenevoles.reglages).toBe(1)

    prismaMock.edition.findUnique.mockResolvedValue({
      ...source,
      imageUrl: null,
      event: { volunteerSettings: null },
    })
    const sans: any = await handler(evenement as any)
    expect(sans.data.sections.affiche.affiche).toBe(0)
    expect(sans.data.sections.reglagesBenevoles.reglages).toBe(0)
  })

  it('additionne offres et demandes de covoiturage dans ce qui ne part pas', async () => {
    prismaMock.carpoolOffer.count.mockResolvedValue(4)
    prismaMock.carpoolRequest.count.mockResolvedValue(1)

    const reponse: any = await handler(evenement as any)

    expect(reponse.data.nonCopie.covoiturage).toBe(5)
  })

  it('exige le droit de créer une édition dans la convention', async () => {
    getConventionForEditionCreation.mockRejectedValue(
      createError({ status: 403, message: 'Droit insuffisant' }) as never
    )

    await expect(handler(evenement as any)).rejects.toMatchObject({ statusCode: 403 })
    expect(prismaMock.ticketingTier.count).not.toHaveBeenCalled()
  })

  it('rend 404 pour une édition introuvable', async () => {
    prismaMock.edition.findUnique.mockResolvedValue(null)

    await expect(handler(evenement as any)).rejects.toMatchObject({ statusCode: 404 })
  })

  it('refuse un anonyme', async () => {
    await expect(handler({ context: {} } as any)).rejects.toMatchObject({ statusCode: 401 })
  })
})
