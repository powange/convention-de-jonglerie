import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.hoisted(() => {
  ;(globalThis as any).wrapApiHandler ??= (handler: any) => handler
  ;(globalThis as any).validateEditionId ??= (event: any) => parseInt(event.context.params.id, 10)
})
const benevoleArrive = vi.hoisted(() => vi.fn())
const artisteArrive = vi.hoisted(() => vi.fn())
const responsablesEquipe = vi.hoisted(() => vi.fn())
const responsablesArtistes = vi.hoisted(() => vi.fn())

vi.mock('#server/utils/permissions/edition-permissions', () => ({
  canAccessEditionDataOrAccessControl: async () => true,
}))
vi.mock('#server/utils/organisateurs-des-artistes', () => ({
  organisateursHabilitesSurLesArtistes: responsablesArtistes,
}))
vi.mock('#server/utils/auth-utils', () => ({ requireAuth: (event: any) => event.context.user }))
vi.mock('#server/utils/notification-service', () => ({
  NotificationHelpers: { volunteerArrival: benevoleArrive, artistArrival: artisteArrive },
  safeNotify: (f: () => Promise<unknown>) => f().catch(() => null),
}))
vi.mock('#volunteers/server/utils/editions/volunteers/responsables-equipe', () => ({
  utilisateursResponsablesDeLEquipe: responsablesEquipe,
}))
vi.mock('#server/utils/editions/ticketing/user-info-update', () => ({ updateUserInfo: vi.fn() }))

import valider from '../../../../../../../../layers/ticketing/server/api/editions/[id]/ticketing/validate-entry.post'
import { global } from '../../../../globales-nitro'

const base = (globalThis as any).prisma
const ACTEUR = 42

/** Le guichet répond dès l'entrée enregistrée ; les responsables sont prévenus ensuite. */
describe('annonce des arrivées au guichet', () => {
  let enCours: Promise<unknown>[]
  const scanner = (type: string, participantIds: number[]) => {
    global.readBody = vi.fn().mockResolvedValue({ participantIds, type })
    return valider({
      context: { params: { id: '7' }, user: { id: ACTEUR } },
      waitUntil: (p: Promise<unknown>) => enCours.push(p),
    } as any)
  }
  /** `nouveaux` entrent avec cet appel ; `deja` étaient entrés avant. */
  const entrees = (modele: string, nouveaux: number[], deja: number[], fiches: any[]) => {
    let instant: Date
    base[modele].updateMany.mockImplementation(async (a: any) => {
      instant = a.data.entryValidatedAt
      return { count: nouveaux.length }
    })
    base[modele].findMany.mockImplementation(async (a: any) =>
      a.select?.entryValidated
        ? [
            ...nouveaux.map((id) => [id, instant, ACTEUR]),
            ...deja.map((id) => [id, new Date(0), 9]),
          ].map(([id, entryValidatedAt, entryValidatedBy]) => ({
            id,
            entryValidated: true,
            entryValidatedAt,
            entryValidatedBy,
          }))
        : fiches.filter((f) => a.where.id.in.includes(f.id))
    )
  }
  const personne = (prenom: string) => ({ id: 1, pseudo: prenom, prenom, nom: 'Martin' })
  const equipe = (id: string) => ({ team: { id, name: id } })

  beforeEach(() => {
    vi.clearAllMocks()
    enCours = []
    base.entryValidationLog.createMany.mockResolvedValue({ count: 0 })
    base.user.findMany.mockResolvedValue([])
    benevoleArrive.mockResolvedValue(undefined)
    artisteArrive.mockResolvedValue(undefined)
    responsablesArtistes.mockResolvedValue([3, 4])
    responsablesEquipe.mockImplementation(async (_e: number, id: string) =>
      id === 'Bar' ? [3, 5] : [3]
    )
  })

  it('répond sans attendre les envois', async () => {
    entrees(
      'editionVolunteerApplication',
      [1],
      [],
      [{ id: 1, user: personne('Ada'), teamAssignments: [equipe('Bar')] }]
    )
    // Un envoi qui n'aboutit jamais : la réponse doit partir quand même.
    benevoleArrive.mockReturnValue(new Promise(() => {}))
    const reponse: any = await scanner('volunteer', [1])
    expect(reponse.data.validated).toBe(1)
    await vi.waitFor(() => expect(benevoleArrive).toHaveBeenCalledTimes(1))
  })

  it('prévient une seule fois qui répond de deux équipes, en les nommant', async () => {
    entrees(
      'editionVolunteerApplication',
      [1],
      [],
      [{ id: 1, user: personne('Ada'), teamAssignments: [equipe('Bar'), equipe('Accueil')] }]
    )
    await scanner('volunteer', [1])
    await Promise.all(enCours)
    expect(benevoleArrive.mock.calls).toEqual([
      [3, 'Ada Martin', 'Ada', 'Bar, Accueil', 7, 1],
      [5, 'Ada Martin', 'Ada', 'Bar', 7, 1],
    ])
  })

  it('n’annonce pas de nouveau une personne déjà entrée', async () => {
    entrees(
      'editionVolunteerApplication',
      [1],
      [2],
      [
        { id: 1, user: personne('Ada'), teamAssignments: [equipe('Accueil')] },
        { id: 2, user: personne('Bob'), teamAssignments: [equipe('Accueil')] },
      ]
    )
    await scanner('volunteer', [1, 2])
    await Promise.all(enCours)
    expect(benevoleArrive.mock.calls.map((c) => c[1])).toEqual(['Ada Martin'])
  })

  it('annonce chaque artiste à chaque responsable, en lisant ceux-ci une fois', async () => {
    entrees(
      'editionArtist',
      [1, 2],
      [],
      [
        { id: 1, user: personne('Ada'), shows: [{ show: { title: 'Gala' } }] },
        { id: 2, user: personne('Bob'), shows: [] },
      ]
    )
    await scanner('artist', [1, 2])
    await Promise.all(enCours)
    expect(responsablesArtistes).toHaveBeenCalledTimes(1)
    expect(artisteArrive.mock.calls).toEqual([
      [3, 'Ada Martin', 7, 1, ['Gala']],
      [4, 'Ada Martin', 7, 1, ['Gala']],
      [3, 'Bob Martin', 7, 2, undefined],
      [4, 'Bob Martin', 7, 2, undefined],
    ])
  })

  it('un envoi en échec n’empêche ni la réponse ni les suivants', async () => {
    entrees('editionArtist', [1], [], [{ id: 1, user: personne('Ada'), shows: [] }])
    artisteArrive.mockRejectedValueOnce(new Error('panne'))
    expect(((await scanner('artist', [1])) as any).data.validated).toBe(1)
    await Promise.all(enCours)
    expect(artisteArrive).toHaveBeenCalledTimes(2)
  })
})
