import { beforeEach, describe, expect, it, vi } from 'vitest'

import { exigerResponsablesDesignes } from '../../../../../../layers/artists/server/utils/responsables-designes'
import { exigerCompteDesigne } from '../../../../../../layers/core/server/utils/compte-tiers'

const prismaMock = (globalThis as any).prisma

/** On ne désigne pas quelqu'un par son seul numéro de compte. */
describe('exigerCompteDesigne', () => {
  const demande = { editionId: 3, auteurId: 1, userId: 7 }

  beforeEach(() => {
    vi.clearAllMocks()
    prismaMock.user.findUnique.mockResolvedValue({ email: 'camille@exemple.fr' })
    prismaMock.editionVolunteerApplication.findMany.mockResolvedValue([])
    prismaMock.editionArtist.findMany.mockResolvedValue([])
    prismaMock.editionOrganizer.findMany.mockResolvedValue([])
  })

  it('refuse un numéro seul', async () => {
    await expect(exigerCompteDesigne(demande)).rejects.toMatchObject({ statusCode: 404 })
  })

  it('refuse une autre adresse, et un compte inconnu de la même façon', async () => {
    const refus = (await exigerCompteDesigne({ ...demande, adresse: 'x@exemple.fr' }).catch(
      (e) => e
    )) as Error
    prismaMock.user.findUnique.mockResolvedValue(null)
    const inconnu = (await exigerCompteDesigne({ ...demande, adresse: 'x@exemple.fr' }).catch(
      (e) => e
    )) as Error
    expect(refus).toMatchObject({ statusCode: 404 })
    expect(inconnu.message).toBe(refus.message)
  })

  it('accepte l’adresse exacte, sans égard à la casse', async () => {
    await exigerCompteDesigne({ ...demande, adresse: ' Camille@Exemple.fr' })
  })

  it('accepte une personne déjà rattachée à cet événement', async () => {
    prismaMock.editionOrganizer.findMany.mockResolvedValue([{ organizer: { userId: 7 } }])
    await exigerCompteDesigne(demande)
    expect(prismaMock.editionOrganizer.findMany.mock.calls[0][0].where.editionId).toBe(3)
  })

  it('accepte l’auteur lui-même', async () => {
    await exigerCompteDesigne({ ...demande, userId: 1 })
  })

  it('ne revérifie pas un responsable de trajet déjà enregistré, et vérifie un nouveau', async () => {
    const enPlace = { pickupResponsibleId: 7, dropoffResponsibleId: null }
    const base = { editionId: 3, auteurId: 1, enPlace }
    await exigerResponsablesDesignes({ ...base, recu: { pickupResponsibleId: 7 } })
    await expect(
      exigerResponsablesDesignes({ ...base, recu: { dropoffResponsibleId: 8 } })
    ).rejects.toMatchObject({ statusCode: 404 })
  })
})
