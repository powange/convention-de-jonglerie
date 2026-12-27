import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.hoisted(() => {
  ;(globalThis as any).defineTask = (definition: any) => definition
})
const mockNotifier = vi.hoisted(() => vi.fn(async () => ({})))
vi.mock('#server/utils/notification-service', () => ({
  NotificationService: { create: mockNotifier },
}))

import tache from '../../../../../layers/volunteers/server/tasks/volunteer-reminders'

const prismaMock = (globalThis as any).prisma

/**
 * Le rappel dépend du créneau, pas de la date de fin de l'événement : elle est facultative, et un
 * démontage peut avoir lieu après elle.
 *
 * La base est imitée au plus près de ce qui compte ici : elle applique les conditions posées sur
 * l'événement et sur le début du créneau, une date absente n'en passant aucune.
 */
const MINUTE = 60_000
const satisfait = (valeur: Date | null, borne: { gte?: Date; lte?: Date } | undefined) =>
  !borne || (!!valeur && (!borne.gte || valeur >= borne.gte) && (!borne.lte || valeur <= borne.lte))

function avecCreneau(debut: Date, options: { fin?: Date | null; retard?: number } = {}) {
  const fin = options.fin ?? null
  prismaMock.volunteerTimeSlot.findMany.mockImplementation(async ({ where }: any) =>
    satisfait(fin, where.event?.endDate) && satisfait(debut, where.startDateTime)
      ? [
          {
            id: 'c1',
            title: 'Démontage',
            startDateTime: debut,
            delayMinutes: options.retard ?? 0,
            eventId: 22,
            team: null,
            event: { name: 'Festival', timezone: null },
            organizerAssignments: [],
            assignments: [{ id: 'a1', user: { id: 7 } }],
          },
        ]
      : []
  )
}
const lancer = () => tache.run({ payload: {} } as any)

describe('rappel de créneau — sans date de fin', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.useRealTimers()
    prismaMock.volunteerAssignment.updateMany.mockResolvedValue({ count: 1 })
  })

  it('part quand l’événement n’a pas de date de fin', async () => {
    avecCreneau(new Date(Date.now() + 30 * MINUTE))
    await lancer()
    expect(mockNotifier).toHaveBeenCalledOnce()
  })

  it('part pour un créneau posé après la fin de l’événement', async () => {
    avecCreneau(new Date(Date.now() + 30 * MINUTE), { fin: new Date(Date.now() - 60 * MINUTE) })
    await lancer()
    expect(mockNotifier).toHaveBeenCalledOnce()
  })

  it('suit un créneau retardé', async () => {
    avecCreneau(new Date(Date.now() - 30 * MINUTE), { retard: 60 })
    await lancer()
    expect(mockNotifier).toHaveBeenCalledOnce()
  })

  it('part pour un créneau après minuit', async () => {
    vi.useFakeTimers({ now: new Date('2027-07-10T21:45:00Z'), toFake: ['Date'] })
    avecCreneau(new Date('2027-07-10T22:15:00Z'))
    await lancer()
    expect(mockNotifier).toHaveBeenCalledOnce()
    vi.useRealTimers()
  })

  it('ne part pas trop tôt, ni pour un créneau commencé', async () => {
    for (const decalage of [120, -10]) {
      avecCreneau(new Date(Date.now() + decalage * MINUTE))
      await lancer()
    }
    expect(mockNotifier).not.toHaveBeenCalled()
  })
})
