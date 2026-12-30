import { beforeEach, describe, expect, it, vi } from 'vitest'

const mockCanManage = vi.hoisted(() => vi.fn())
vi.mock('#server/utils/permissions/edition-permissions', () => ({
  canManageTicketingById: mockCanManage,
}))
const mockRattacher = vi.hoisted(() => vi.fn())
vi.mock(
  '../../../../../../../../layers/ticketing/server/utils/editions/ticketing/rattachement-tarif',
  () => ({ rattacherTarif: mockRattacher })
)

import handler from '../../../../../../../../layers/ticketing/server/api/editions/[id]/ticketing/tiers/rattacher.post'

const g = globalThis as any
const evenement = { context: { params: { id: '42' }, user: { id: 1 } } } as any
const tx = {}

describe('POST /api/editions/[id]/ticketing/tiers/rattacher', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockCanManage.mockResolvedValue(true)
    g.prisma.$transaction.mockImplementation(async (fn: any) => fn(tx))
  })

  it('rattache chaque paire, dans une seule transaction', async () => {
    g.readBody.mockResolvedValue({
      paires: [
        { manuelId: 1, importeId: 2 },
        { manuelId: 3, importeId: 4 },
      ],
    })

    const reponse: any = await handler(evenement)

    expect(g.prisma.$transaction).toHaveBeenCalledTimes(1)
    expect(mockRattacher.mock.calls).toEqual([
      [tx, 42, 1, 2],
      [tx, 42, 3, 4],
    ])
    expect(reponse.data.rattaches).toBe(2)
  })

  it('n’écrit rien sans le droit de gérer la billetterie', async () => {
    mockCanManage.mockResolvedValue(false)
    g.readBody.mockResolvedValue({ paires: [{ manuelId: 1, importeId: 2 }] })

    await expect(handler(evenement)).rejects.toMatchObject({ statusCode: 403 })
    expect(g.prisma.$transaction).not.toHaveBeenCalled()
  })

  it('refuse une liste vide, ou deux fois le même tarif manuel', async () => {
    for (const paires of [
      [],
      [
        { manuelId: 1, importeId: 2 },
        { manuelId: 1, importeId: 3 },
      ],
    ]) {
      g.readBody.mockResolvedValue({ paires })
      await expect(handler(evenement)).rejects.toMatchObject({ statusCode: 400 })
    }
    expect(mockRattacher).not.toHaveBeenCalled()
  })
})
