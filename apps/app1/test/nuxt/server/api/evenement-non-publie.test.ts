import { beforeEach, describe, expect, it, vi } from 'vitest'

import spectacles from '../../../../../../layers/artists/server/api/editions/[id]/shows/public.get'
import equipes from '../../../../../../layers/volunteers/server/api/editions/[id]/volunteer-teams/index.get'

const prismaMock = (globalThis as any).prisma

/** Une édition hors ligne ne livre ni son programme ni ses équipes à qui connaît son numéro. */
const evenement = (userId?: number) =>
  ({ context: { params: { id: '22' }, user: userId ? { id: userId } : undefined } }) as any

describe('édition hors ligne', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    global.getQuery = vi.fn(() => ({})) as any
    prismaMock.event.findUnique.mockResolvedValue({ id: 22 })
    prismaMock.edition.findUnique.mockResolvedValue({
      status: 'OFFLINE',
      creatorId: 1,
      conventionId: 5,
      convention: { authorId: 1, organizers: [] },
    })
    prismaMock.convention.findUnique.mockResolvedValue({ authorId: 1, organizers: [] })
    prismaMock.user.findUnique.mockResolvedValue({ isGlobalAdmin: false })
    prismaMock.editionVolunteerApplication.findFirst.mockResolvedValue(null)
    prismaMock.editionVolunteerApplication.findUnique.mockResolvedValue(null)
    prismaMock.volunteerTeam.findMany.mockResolvedValue([{ id: 't1', name: 'Bar' }])
    prismaMock.showPerformance.findMany.mockResolvedValue([])
  })

  it('refuse le programme et les équipes à un visiteur, sans les lire', async () => {
    await expect(spectacles(evenement())).rejects.toMatchObject({ statusCode: 404 })
    await expect(equipes(evenement())).rejects.toMatchObject({ statusCode: 404 })
    await expect(equipes(evenement(9))).rejects.toMatchObject({ statusCode: 404 })
    expect(prismaMock.showPerformance.findMany).not.toHaveBeenCalled()
    expect(prismaMock.volunteerTeam.findMany).not.toHaveBeenCalled()
  })

  it('laisse les équipes à l’organisation et à qui a candidaté', async () => {
    await expect(equipes(evenement(1))).resolves.toHaveLength(1)
    prismaMock.editionVolunteerApplication.findFirst.mockResolvedValue({ id: 3 })
    await expect(equipes(evenement(9))).resolves.toHaveLength(1)
  })

  it('montre tout dès que l’édition est visible', async () => {
    prismaMock.edition.findUnique.mockResolvedValue({ status: 'PUBLISHED' })
    await expect(equipes(evenement())).resolves.toHaveLength(1)
    await expect(spectacles(evenement())).resolves.toBeTruthy()
  })
})
