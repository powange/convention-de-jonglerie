/**
 * Le journal des pannes de Flowvent (table `ApiErrorLog`, écran `/admin/erreurs`).
 *
 * N'y entrent que les PANNES : une réponse 5xx, une page qui ne se rend pas, une tâche planifiée qui
 * échoue. Un refus (400, 401, 403, 404…) est une réponse normale de l'application.
 *
 * Trois règles :
 * - **aucune donnée saisie** : du corps et des paramètres de la requête, seuls les NOMS des champs
 *   sont gardés ; ni en-têtes, ni adresse IP. Les textes d'erreur sont expurgés
 *   (`texteSansDonnees`), les jetons d'adresse remplacés ;
 * - **ne lève jamais** : le journal ne fait pas échouer la requête qu'il décrit ;
 * - **borné** : une panne qui se répète n'écrit que quelques lignes par période.
 */
import { getHeader } from 'h3'

import { NotificationService, safeNotify } from './notification-service'

import type { H3Event } from 'h3'

const PERIODE_MS = 5 * 60 * 1000
const LIGNES_PAR_PERIODE = 5
const DELAI_ENTRE_ALERTES_MS = 60 * 60 * 1000

/** Les paramètres d'adresse qui sont des secrets : qui les connaît est autorisé. */
const PARAMETRE_SECRET = /token|jeton|code|secret|key/i

const lignesRecentes = new Map<string, { debut: number; nombre: number }>()
const alertesRecentes = new Map<string, number>()

interface ErreurLisible {
  name?: string
  message?: string
  stack?: string
  code?: unknown
  cause?: unknown
  status?: unknown
  statusCode?: unknown
  meta?: { modelName?: unknown }
}

/** Le code HTTP d'une erreur ; 500 pour ce qui n'en porte pas. */
export function codeHttpDe(erreur: unknown): number {
  const e = (erreur ?? {}) as ErreurLisible
  const code = Number(e.statusCode ?? e.status)
  return Number.isInteger(code) && code >= 100 && code < 600 ? code : 500
}

/**
 * L'erreur d'origine : `wrapApiHandler` la garde dans `cause` sous un message neutre.
 *
 * On s'arrête à celle de Prisma : sa propre cause est un objet interne du pilote, sans pile ni nom,
 * et l'on y perdrait le code de l'erreur.
 */
export function erreurDOrigine(erreur: unknown): ErreurLisible {
  if (!(erreur instanceof Error)) {
    return erreur && typeof erreur === 'object'
      ? (erreur as ErreurLisible)
      : { message: String(erreur) }
  }
  let courante: Error = erreur
  const vues = new Set<unknown>([courante])
  while (
    !courante.name.startsWith('PrismaClient') &&
    courante.cause instanceof Error &&
    !vues.has(courante.cause)
  ) {
    courante = courante.cause
    vues.add(courante)
  }
  return courante as ErreurLisible
}

/** Retire d'un texte d'erreur ce qui peut identifier quelqu'un ou ouvrir un accès. */
export function texteSansDonnees(texte: string): string {
  return texte
    .replace(/(https?:\/\/[^\s"'?]+)\?[^\s"']*/g, '$1?…')
    .replace(/Duplicate entry '.*?' for key/g, "Duplicate entry '…' for key")
    .replace(/[^\s"'<>()@]+@([\w-]+(?:\.[\w-]+)+)/g, '…@$1')
    .replace(/\b(?=[\w-]*\d)(?=[\w-]*[a-z])[\w-]{20,}/gi, '…')
}

/**
 * Le message d'une erreur. Celui de Prisma recopie l'appel fautif AVEC ses valeurs : on n'en garde
 * que l'opération et la raison, sur sa dernière ligne.
 */
export function messageDe(erreur: ErreurLisible): string {
  const brut = String(erreur.message ?? '').trim() || erreur.name || 'Erreur sans message'
  if (!erreur.name?.startsWith('PrismaClient')) return texteSansDonnees(brut).slice(0, 2000)
  const operation = /Invalid `([^`]+)` invocation/.exec(brut)?.[1]
  const raison = brut.split('\n').at(-1)!.trim()
  return texteSansDonnees(operation ? `${operation} : ${raison}` : raison).slice(0, 2000)
}

/** Les lignes d'appel seules : l'en-tête d'une pile répète le message, valeurs comprises. */
function pileDe(erreur: ErreurLisible): string | null {
  const lignes = String(erreur.stack ?? '')
    .split('\n')
    .filter((ligne) => /^\s+at /.test(ligne))
    .slice(0, 20)
  return lignes.length ? lignes.join('\n').replace(/\?[^\s:)]*/g, '') : null
}

/** Une adresse sans ses paramètres, et sans ce qui, dans son chemin, ressemble à un jeton. */
export function cheminSansJeton(adresse: string): string {
  let chemin: string
  try {
    chemin = new URL(adresse, 'http://localhost').pathname
  } catch {
    return '/'
  }
  return chemin
    .split('/')
    .map((morceau) => (morceau.length >= 16 && !/^[a-z-]+$/.test(morceau) ? '…' : morceau))
    .join('/')
}

/** Le chemin d'une requête : celui de la route, dont on ne garde que les identifiants ordinaires. */
function cheminDe(event: H3Event): { route: string; chemin: string } {
  const route = (event.context.matchedRoute as { path?: string } | undefined)?.path
  // Une page n'a pas de route propre (`/**`) : son chemin réel, jetons retirés.
  if (!route?.startsWith('/api/') || route.includes('*')) {
    const chemin = cheminSansJeton(event.path ?? '/')
    return { route: chemin, chemin }
  }
  const chemin = route.replace(/:(\w+)/g, (motif, nom: string) => {
    const valeur = event.context.params?.[nom]
    return !valeur || PARAMETRE_SECRET.test(nom) ? motif : encodeURIComponent(valeur)
  })
  return { route, chemin }
}

const nomsDesChamps = (valeur: unknown): string[] =>
  valeur && typeof valeur === 'object' && !Array.isArray(valeur)
    ? Object.keys(valeur).slice(0, 50)
    : []

/** Vrai tant que cette panne n'a pas rempli son quota de lignes pour la période. */
function resteDeLaPlace(signature: string, maintenant: number): boolean {
  for (const [cle, { debut }] of lignesRecentes) {
    if (maintenant - debut > PERIODE_MS) lignesRecentes.delete(cle)
  }
  const recente = lignesRecentes.get(signature) ?? { debut: maintenant, nombre: 0 }
  recente.nombre++
  lignesRecentes.set(signature, recente)
  return recente.nombre <= LIGNES_PAR_PERIODE
}

async function prevenirAdministrateurs(signature: string, titre: string, message: string) {
  const maintenant = Date.now()
  for (const [cle, date] of alertesRecentes) {
    if (maintenant - date > DELAI_ENTRE_ALERTES_MS) alertesRecentes.delete(cle)
  }
  if (alertesRecentes.has(signature)) return
  alertesRecentes.set(signature, maintenant)

  const administrateurs = await prisma.user.findMany({
    where: { isGlobalAdmin: true },
    select: { id: true },
  })
  for (const { id } of administrateurs) {
    await safeNotify(
      () =>
        NotificationService.create({
          userId: id,
          type: 'ERROR',
          category: 'system',
          titleText: titre,
          messageText: message.slice(0, 200),
          actionText: "Voir le journal d'erreurs",
          actionUrl: '/admin/erreurs',
        }),
      'journal-erreurs'
    )
  }
}

/**
 * Consigne une panne et prévient les administrateurs. À appeler sans attendre : ne lève jamais.
 *
 * @param contexte.event la requête en cause, s'il y en a une
 * @param contexte.origine ce qui a échoué hors d'une requête (une tâche planifiée)
 * @param contexte.alerter faux quand l'opération prévient déjà elle-même
 */
export async function consignerErreur(
  erreur: unknown,
  { event, origine, alerter = true }: { event?: H3Event; origine?: string; alerter?: boolean } = {}
): Promise<void> {
  try {
    const statusCode = codeHttpDe(erreur)
    if (statusCode < 500) return

    const source = erreurDOrigine(erreur)
    const message = messageDe(source)
    const method = event?.method ?? 'INTERNE'
    const { route, chemin } = event
      ? cheminDe(event)
      : { route: origine ?? 'serveur', chemin: origine ?? 'serveur' }
    const signature = `${statusCode} ${method} ${route} ${source.name ?? ''}`
    if (!resteDeLaPlace(signature, Date.now())) return

    const referer = event && getHeader(event, 'referer')
    // Le corps déjà lu par la route (repère de h3) ; on ne le relit pas, il peut être un fichier.
    const requete = event?.node.req as unknown as Record<symbol, unknown> | undefined
    const corps = nomsDesChamps(requete?.[Symbol.for('h3ParsedBody')])
    const parametres = event
      ? [...new Set(new URL(event.path ?? '/', 'http://localhost').searchParams.keys())]
      : []
    const donnees = {
      message,
      statusCode,
      errorType: source.name?.slice(0, 191) ?? null,
      stack: pileDe(source),
      method,
      url: chemin,
      path: chemin.slice(0, 191),
      userAgent: (event && getHeader(event, 'user-agent')?.slice(0, 500)) || null,
      referer: referer ? cheminSansJeton(referer) : null,
      ...(corps.length ? { body: { champs: corps } } : {}),
      ...(parametres.length ? { queryParams: { champs: parametres.slice(0, 50) } } : {}),
      ...(source.name?.startsWith('PrismaClient')
        ? {
            prismaDetails: {
              code: source.code ? String(source.code) : null,
              modele: source.meta?.modelName ? String(source.meta.modelName) : null,
            },
          }
        : {}),
    }
    const userId = (event?.context.user as { id?: number } | null | undefined)?.id ?? null
    try {
      await prisma.apiErrorLog.create({ data: { ...donnees, userId } })
    } catch (echec) {
      // Le compte de la session a pu être supprimé entre-temps : la panne se consigne sans lui.
      if (userId === null || (echec as ErreurLisible).code !== 'P2003') throw echec
      await prisma.apiErrorLog.create({ data: donnees })
    }

    if (alerter) {
      await prevenirAdministrateurs(
        signature,
        event ? `Erreur ${statusCode} sur Flowvent` : 'Une tâche de Flowvent a échoué',
        `${method} ${chemin} : ${message}`
      )
    }
  } catch (echec) {
    // La base est peut-être elle-même la panne : la console du conteneur reste le dernier recours.
    console.error("[journal d'erreurs] écriture impossible :", echec)
  }
}
