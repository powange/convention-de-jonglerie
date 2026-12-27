// @vitest-environment node — happy-dom retire l’en-tête `cookie` des requêtes.
import bcrypt from 'bcryptjs'
import {
  createApp,
  createRouter,
  defineEventHandler,
  readBody,
  toWebHandler,
  useSession,
  type H3Event,
} from 'h3'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { chargerFlowvent, ErreurHttp } from './charger'

/**
 * Changer son mot de passe ferme les autres sessions de Flowvent.
 *
 * Joué sur un vrai serveur h3, avec de vrais cookies scellés : le piège à éprouver est qu'effacer
 * une session ne retire pas le cookie de la requête EN COURS, que le handler relirait ensuite.
 */
const config = { password: 'un-mot-de-passe-de-scellement-assez-long', name: 'nuxt-session' }
const compte = { id: 7, sessionVersion: 0, password: '' }
let existe = true

const getUserSession = async (event: H3Event) => (await useSession(event, config)).data as any
const globales = {
  getUserSession,
  setUserSession: async (event: H3Event, data: any) =>
    (await useSession(event, config)).update(data),
  clearUserSession: async (event: H3Event) => (await useSession(event, config)).clear(),
  requireUserSession: async (event: H3Event) => {
    const session = await getUserSession(event)
    if (!session.user) throw new ErreurHttp({ status: 401, message: 'Unauthorized' })
    return session
  },
  readBody,
  createSuccessResponse: (data: unknown) => ({ data }),
  prisma: {
    user: {
      findUnique: async () => (existe ? { ...compte } : null),
      update: async ({ data }: any) => {
        compte.password = data.password
        compte.sessionVersion += data.sessionVersion.increment
        return { sessionVersion: compte.sessionVersion }
      },
    },
  },
}

function serveur() {
  const cache = chargerFlowvent('../../layers/auth/server/utils/cache-session.ts', { globales })
  const options = { globales, modules: { 'utils/cache-session': cache } }
  const middleware = chargerFlowvent('server/middleware/contexte-utilisateur.ts', options)
  const { ouvrirSession } = chargerFlowvent('server/utils/session-helpers.ts', options)
  const changer = chargerFlowvent('server/api/profile/change-password.post.ts', options)

  const app = createApp({
    onError: (erreur, event) => {
      const statut = (erreur.cause as any)?.status ?? erreur.statusCode
      event.node.res.statusCode = statut
      event.node.res.end('')
    },
  })
  const routeur = createRouter()
    .post(
      '/connexion',
      defineEventHandler(async (event) => {
        await ouvrirSession(event, { user: { id: 7 } }, { sessionVersion: compte.sessionVersion })
        return 'ok'
      })
    )
    .get(
      '/prive',
      defineEventHandler(async (event) => {
        await globales.requireUserSession(event)
        return 'ok'
      })
    )
    .get(
      '/public',
      defineEventHandler((event) => ({ connecte: !!event.context.user }))
    )
    .post('/mot-de-passe', defineEventHandler(changer.default))
  app.use(defineEventHandler(middleware.default))
  app.use(routeur)
  const jouer = toWebHandler(app)

  return async (methode: string, chemin: string, cookie = '', corps?: unknown) => {
    const r = await jouer(
      new Request(`http://localhost${chemin}`, {
        method: methode,
        headers: { cookie, 'content-type': 'application/json' },
        ...(corps ? { body: JSON.stringify(corps) } : {}),
      })
    )
    const poses = r.headers.getSetCookie().map((c) => c.split(';')[0]!)
    return { statut: r.status, texte: await r.text(), cookie: poses.at(-1) ?? '', poses }
  }
}

describe('Flowvent — sessions révocables', () => {
  beforeEach(async () => {
    vi.clearAllMocks()
    existe = true
    Object.assign(compte, { sessionVersion: 0, password: await bcrypt.hash('Ancien123!', 4) })
  })

  it('⚠️ le changement de mot de passe ferme les autres appareils, pas celui-ci', async () => {
    const appel = serveur()
    const intrus = (await appel('POST', '/connexion')).cookie
    const moi = (await appel('POST', '/connexion')).cookie
    expect((await appel('GET', '/prive', intrus)).statut).toBe(200)

    const change = await appel('POST', '/mot-de-passe', moi, {
      currentPassword: 'Ancien123!',
      newPassword: 'Nouveau123!',
    })
    expect(change.statut).toBe(200)

    expect((await appel('GET', '/prive', intrus)).statut).toBe(401)
    expect((await appel('GET', '/prive', change.cookie)).statut).toBe(200)
  })

  it('une session refusée laisse les pages publiques s’afficher, en anonyme', async () => {
    const appel = serveur()
    const { cookie } = await appel('POST', '/connexion')
    // Témoin : avant la révocation, cette même requête est bien connectée.
    expect(JSON.parse((await appel('GET', '/public', cookie)).texte)).toEqual({ connecte: true })
    compte.sessionVersion = 3
    // Le compte vient d'être lu : le cache est neuf dans un second serveur.
    const autre = serveur()
    const page = await autre('GET', '/public', `theme=dark; ${cookie}`)
    expect(page.statut).toBe(200)
    expect(JSON.parse(page.texte)).toEqual({ connecte: false })
  })

  it('la session d’un compte supprimé est refusée', async () => {
    const appel = serveur()
    const { cookie } = await appel('POST', '/connexion')
    expect((await appel('GET', '/prive', cookie)).statut).toBe(200)
    existe = false
    expect((await serveur()('GET', '/prive', cookie)).statut).toBe(401)
  })

  it('un visiteur anonyme ne reçoit pas de cookie de session', async () => {
    expect((await serveur()('GET', '/public')).poses).toEqual([])
  })
})
