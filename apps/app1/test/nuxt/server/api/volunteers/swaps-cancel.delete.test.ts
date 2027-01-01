import { beforeEach, describe, expect, it, vi } from 'vitest'

const volunteerSwap = vi.hoisted(() => vi.fn(() => Promise.resolve()))

vi.mock('../../../../../server/utils/notification-service', () => ({
  NotificationHelpers: { volunteerSwap },
  // Comme le vrai : une notification perdue ne fait pas échouer l'action.
  safeNotify: vi.fn(async (action: () => Promise<unknown>) => action().catch(() => null)),
}))

vi.mock('../../../../../server/utils/auth-utils', () => ({
  requireAuth: vi.fn((event: any) => event.context.user),
}))

vi.mock('../../../../../../../layers/volunteers/server/utils/echanges-ouverts', () => ({
  exigerEchangesOuverts: vi.fn(async () => undefined),
}))

vi.mock('../../../../../../../layers/volunteers/server/utils/planning-publie', () => ({
  exigerPlanningPublie: vi.fn(async () => undefined),
}))

import handler from '../../../../../../../layers/volunteers/server/api/editions/[id]/volunteers/swaps/[swapId]/index.delete'
import { global } from '../../../globales-nitro'

const prismaMock = (globalThis as any).prisma

const EDITION = 7
const CIBLE = 20
const DEMANDEUR = 21
const auteur = { context: { user: { id: DEMANDEUR, pseudo: 'Dominique' } } } as any
const demande = {
  id: 'swap-1',
  status: 'PENDING_PEER',
  requesterId: DEMANDEUR,
  targetId: CIBLE,
}

/** La personne sollicitée, prévenue de la demande, l'est aussi de son retrait. */
describe('DELETE .../swaps/[swapId] — retirer sa demande', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    volunteerSwap.mockImplementation(() => Promise.resolve())
    global.getRouterParam = vi.fn((_e: unknown, nom: string) =>
      nom === 'swapId' ? 'swap-1' : String(EDITION)
    )
    // Ne rend que les champs demandés : un champ oublié dans le `select` se voit.
    prismaMock.volunteerSwapRequest.findFirst.mockImplementation(async ({ select }: any) =>
      Object.fromEntries(Object.entries(demande).filter(([cle]) => select[cle]))
    )
    prismaMock.volunteerSwapRequest.update.mockResolvedValue({})
    prismaMock.edition.findUnique.mockResolvedValue({
      name: 'Édition 2026',
      convention: { name: 'Convention' },
    })
  })

  it('prévient la personne sollicitée, et elle seule', async () => {
    const reponse: any = await handler(auteur)

    expect(reponse.data.status).toBe('CANCELLED')
    expect(volunteerSwap.mock.calls).toEqual([
      [
        CIBLE,
        'CANCELLED',
        {
          editionId: EDITION,
          editionName: expect.any(String),
          swapId: 'swap-1',
          otherName: 'Dominique',
        },
      ],
    ])
  })

  it('le retrait tient même si la notification échoue', async () => {
    volunteerSwap.mockRejectedValue(new Error('panne') as never)

    const reponse: any = await handler(auteur)

    expect(reponse.data.status).toBe('CANCELLED')
    expect(prismaMock.volunteerSwapRequest.update).toHaveBeenCalledOnce()
  })

  it('ne prévient personne quand le retrait est refusé', async () => {
    await expect(
      handler({ context: { user: { id: CIBLE, pseudo: 'Alex' } } } as any)
    ).rejects.toMatchObject({ statusCode: 403 })
    expect(volunteerSwap).not.toHaveBeenCalled()
  })
})
