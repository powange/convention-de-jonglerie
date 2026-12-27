import { beforeEach, describe, expect, it, vi } from 'vitest'

import { chargerFlowvent, ErreurHttp } from './charger'

/** Le journal des pannes de Flowvent : ce qui y entre, ce qui n'y entre jamais, et son silence. */
const creer = vi.fn()
const administrateurs = vi.fn()
const notifier = vi.fn()
let journal: Record<string, any>

const requete = (options: Record<string, any> = {}) => ({
  method: 'POST',
  path: options.path ?? '/api/events/12/teams?tri=nom',
  context: {
    matchedRoute: { path: options.route ?? '/api/events/:id/teams' },
    params: options.params ?? { id: '12' },
    user: options.user ?? { id: 7 },
  },
  node: { req: { headers: options.headers ?? {}, [Symbol.for('h3ParsedBody')]: options.corps } },
})
const ligne = () => creer.mock.calls[0]![0].data

beforeEach(() => {
  vi.resetAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  administrateurs.mockResolvedValue([{ id: 1 }, { id: 2 }])
  // Rechargé à chaque cas : les compteurs de répétition vivent en mémoire.
  journal = chargerFlowvent('server/utils/journal-erreurs.ts', {
    globales: {
      prisma: { apiErrorLog: { create: creer }, user: { findMany: administrateurs } },
    },
    modules: {
      'notification-service': {
        NotificationService: { create: notifier },
        safeNotify: (operation: () => Promise<unknown>) => operation(),
      },
    },
  })
})

describe("Flowvent — journal d'erreurs", () => {
  it("consigne l'erreur d'origine, sa route et son compte", async () => {
    const origine = new TypeError('equipe is undefined')
    const erreur = Object.assign(new Error('Erreur serveur'), { statusCode: 500, cause: origine })
    await journal.consignerErreur(erreur, { event: requete() })
    expect(ligne()).toMatchObject({
      message: 'equipe is undefined',
      statusCode: 500,
      errorType: 'TypeError',
      method: 'POST',
      path: '/api/events/12/teams',
      userId: 7,
      queryParams: { champs: ['tri'] },
    })
  })

  it.each([400, 401, 403, 404, 409, 429])('ne consigne pas un refus %i', async (status) => {
    await journal.consignerErreur(new ErreurHttp({ status, message: 'Refusé' }), {
      event: requete(),
    })
    expect(creer).not.toHaveBeenCalled()
  })

  it('ne garde que les noms des champs, jamais les valeurs ni les en-têtes', async () => {
    await journal.consignerErreur(new Error('Panne'), {
      event: requete({
        path: '/api/auth/reset?token=jeton-en-clair',
        route: '/api/auth/reset',
        corps: { email: 'camille@exemple.fr', password: 'Secret-123', code: '482913' },
        headers: { cookie: 'session=scellee', authorization: 'Bearer abc' },
      }),
    })
    expect(ligne().body).toEqual({ champs: ['email', 'password', 'code'] })
    const ecrit = JSON.stringify(ligne())
    for (const secret of ['jeton-en-clair', 'camille', 'Secret-123', '482913', 'scellee', 'Bearer'])
      expect(ecrit).not.toContain(secret)
  })

  it("remplace les jetons du chemin et de la page d'origine", async () => {
    const jeton = 'k3J9xQ2mZ7pL5vB8nR4t'
    await journal.consignerErreur(new Error('Panne'), {
      event: requete({
        path: `/api/survey/${jeton}`,
        route: '/api/survey/:token',
        params: { token: jeton },
        headers: { referer: `https://flowvent.org/survey/${jeton}?a=1` },
      }),
    })
    expect(ligne().path).toBe('/api/survey/:token')
    expect(ligne().referer).toBe('/survey/…')
    expect(JSON.stringify(ligne())).not.toContain(jeton)
  })

  it("d'une erreur Prisma, garde l'opération et la raison, pas les valeurs", async () => {
    const message =
      'Invalid `prisma.user.create()` invocation:\n\n{ data: { password: "hache", nom: "Camille" } }\n\nArgument `email` is missing.'
    const erreur = Object.assign(new Error(message), { name: 'PrismaClientValidationError' })
    erreur.stack = `PrismaClientValidationError: ${message}\n    at creer (/app/index.mjs:1:2)`
    await journal.consignerErreur(erreur, { event: requete() })
    expect(ligne().message).toBe('prisma.user.create() : Argument `email` is missing.')
    expect(ligne().stack).toBe('    at creer (/app/index.mjs:1:2)')
    expect(JSON.stringify(ligne())).not.toMatch(/hache|Camille/)
  })

  it("garde le nom, la pile et le code d'une erreur Prisma, sans descendre dans sa cause", async () => {
    // Forme relevée en conditions réelles : la cause est un objet du pilote, pas une erreur.
    const prisma = Object.assign(new Error('Invalid `x` invocation:\n\nTable absente'), {
      name: 'PrismaClientKnownRequestError',
      code: 'P2021',
      cause: { originalCode: '1146', message: 'interne' },
    })
    const erreur = Object.assign(new Error('Erreur serveur'), { statusCode: 500, cause: prisma })
    await journal.consignerErreur(erreur, { event: requete() })
    expect(ligne()).toMatchObject({
      message: 'x : Table absente',
      errorType: 'PrismaClientKnownRequestError',
      prismaDetails: { code: 'P2021', modele: null },
    })
    expect(ligne().stack).toMatch(/^\s+at /)
  })

  it('expurge les textes : courriels, paramètres d’adresse, valeurs en double, jetons', () => {
    expect(journal.texteSansDonnees('Envoi à camille@exemple.fr refusé')).toBe(
      'Envoi à …@exemple.fr refusé'
    )
    expect(journal.texteSansDonnees('[GET] "https://api.exemple.fr/v1?key=abc": 500')).toBe(
      '[GET] "https://api.exemple.fr/v1?…": 500'
    )
    expect(journal.texteSansDonnees("Duplicate entry 'Camille' for key 'nom'")).toBe(
      "Duplicate entry '…' for key 'nom'"
    )
    expect(journal.texteSansDonnees('Jeton k3J9xQ2mZ7pL5vB8nR4t refusé')).toBe('Jeton … refusé')
    expect(journal.texteSansDonnees('Cannot read properties of undefined')).toBe(
      'Cannot read properties of undefined'
    )
  })

  it('ne lève pas quand la base est en panne', async () => {
    creer.mockRejectedValue(new Error('base injoignable'))
    await expect(
      journal.consignerErreur(new Error('Panne'), { event: requete() })
    ).resolves.toBeUndefined()
    expect(notifier).not.toHaveBeenCalled()
  })

  it('consigne sans le compte quand celui-ci n’existe plus', async () => {
    creer.mockRejectedValueOnce(Object.assign(new Error('clé étrangère'), { code: 'P2003' }))
    await journal.consignerErreur(new Error('Panne'), { event: requete() })
    expect(creer).toHaveBeenCalledTimes(2)
    expect(creer.mock.calls[1]![0].data).not.toHaveProperty('userId')
  })

  it('borne les répétitions, et ne prévient qu’une fois chaque administrateur', async () => {
    for (let i = 0; i < 20; i++) {
      await journal.consignerErreur(new Error(`Panne ${i}`), { event: requete() })
    }
    expect(creer).toHaveBeenCalledTimes(5)
    expect(notifier.mock.calls.map(([n]) => n.userId)).toEqual([1, 2])
    expect(notifier.mock.calls[0]![0].actionUrl).toBe('/admin/erreurs')
  })

  it('consigne une tâche planifiée, sans prévenir si elle le fait déjà', async () => {
    await journal.consignerErreur(new Error('Disque plein'), {
      origine: 'tâche sauvegarde-automatique',
      alerter: false,
    })
    expect(ligne()).toMatchObject({
      method: 'INTERNE',
      path: 'tâche sauvegarde-automatique',
      userId: null,
    })
    expect(notifier).not.toHaveBeenCalled()
  })
})

describe("Flowvent — écran du journal d'erreurs", () => {
  const PANNE = { id: 'e1', method: 'POST', message: 'Panne' }
  const modifier = (traitee: boolean, exigerAdministrateur: () => Promise<number>) => {
    const updateMany = vi.fn().mockResolvedValue({ count: 3 })
    const route = chargerFlowvent('server/api/admin/error-logs/[id].patch.ts', {
      globales: {
        prisma: { apiErrorLog: { findUnique: vi.fn().mockResolvedValue(PANNE), updateMany } },
        readBody: async () => ({ traitee }),
        getRouterParam: () => 'e1',
      },
      modules: {
        'utils/administration': { exigerAdministrateur },
        'utils/api-helpers': {
          wrapApiHandler: (f: unknown) => f,
          createSuccessResponse: (data: unknown) => ({ success: true, data }),
        },
      },
    }).default
    return { updateMany, appel: () => route({}) }
  }

  it('classe ensemble les pannes identiques', async () => {
    const { appel, updateMany } = modifier(true, async () => 9)
    await expect(appel()).resolves.toMatchObject({ data: { modifiees: 3 } })
    expect(updateMany.mock.calls[0]![0]).toMatchObject({
      where: { resolved: false, method: 'POST', message: 'Panne' },
      data: { resolved: true, resolvedBy: 9 },
    })
  })

  it('ne rouvre que la panne demandée', async () => {
    const { appel, updateMany } = modifier(false, async () => 9)
    await appel()
    expect(updateMany.mock.calls[0]![0].where).toEqual({ id: 'e1' })
  })

  it('refuse un compte qui n’est pas administrateur', async () => {
    const { appel, updateMany } = modifier(true, async () => {
      throw new ErreurHttp({ status: 404, message: 'Page introuvable' })
    })
    await expect(appel()).rejects.toMatchObject({ status: 404 })
    expect(updateMany).not.toHaveBeenCalled()
  })

  it('la purge distingue les pannes traitées des autres', () => {
    const { lignesPerimees } = chargerFlowvent('shared/retention-journal-erreurs.ts')
    expect(lignesPerimees(new Date('2026-12-27T00:00:00Z')).OR).toEqual([
      { resolved: true, resolvedAt: { lt: new Date('2026-11-27T00:00:00Z') } },
      { resolved: false, createdAt: { lt: new Date('2026-09-28T00:00:00Z') } },
    ])
  })
})
