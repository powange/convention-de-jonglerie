import { getHeaders, getHeader } from 'h3'

import { firebaseAdmin } from './firebase-admin'
import { unifiedPushService } from './unified-push-service'

import type { H3Event } from 'h3'
import type { CodeTypeDErreur } from '~~/shared/utils/types-erreur'

import { signatureDAlerte } from '~~/shared/utils/empreinte-erreur'

interface ErrorInfo {
  error: Error
  statusCode: number
  event: H3Event
}

// Anti-spam: cooldown par signature d'erreur pour les alertes admin (en mémoire, par worker)
const ADMIN_ALERT_COOLDOWN_MS = Number(process.env.ERROR_ALERT_COOLDOWN_MS) || 5 * 60 * 1000
const lastAdminAlertAt = new Map<string, number>()

/**
 * Détermine si une nouvelle alerte admin doit être envoyée pour cette signature
 * d'erreur (limite le flood quand la même erreur se répète rapidement).
 */
function shouldAlertAdmins(signature: string): boolean {
  const now = Date.now()
  const last = lastAdminAlertAt.get(signature)
  if (last && now - last < ADMIN_ALERT_COOLDOWN_MS) {
    return false
  }
  lastAdminAlertAt.set(signature, now)
  // Nettoyage basique pour éviter une croissance illimitée de la map
  if (lastAdminAlertAt.size > 500) {
    for (const [key, ts] of lastAdminAlertAt) {
      if (now - ts > ADMIN_ALERT_COOLDOWN_MS) lastAdminAlertAt.delete(key)
    }
  }
  return true
}

/**
 * Envoie une notification push aux admins globaux en cas d'erreur serveur (>= 500).
 *
 * Important: ces alertes ne sont PAS enregistrées dans le système de notifications
 * du site (table Notification). Ce sont de simples push FCM destinées à prévenir
 * les admins en temps réel d'une erreur serveur.
 */
async function alertAdminsOfServerError(params: {
  message: string
  errorType: string
  statusCode: number
  method: string
  path: string
}): Promise<void> {
  try {
    // Pas de FCM configuré → rien à faire (évite des requêtes DB inutiles)
    if (!firebaseAdmin.isInitialized()) return

    // Anti-spam : une alerte par signature toutes les N minutes.
    //
    // Cette signature est délibérément plus GROSSIÈRE que l'empreinte qui identifie un problème :
    // elle ignore le message. Une panne qui produit vingt messages différents sur le même endpoint
    // reste une seule panne pour qui reçoit les notifications. La différence est portée par
    // `empreinte-erreur.ts`, à côté de l'empreinte complète, pour qu'elle se lise comme un choix.
    if (!shouldAlertAdmins(signatureDAlerte(params))) return

    const admins = await prisma.user.findMany({
      where: { isGlobalAdmin: true },
      select: { id: true },
    })
    if (admins.length === 0) return

    const shortMessage =
      params.message.length > 150 ? `${params.message.slice(0, 147)}...` : params.message

    await unifiedPushService.sendToUsers(
      admins.map((a) => a.id),
      {
        title: `🚨 Erreur ${params.statusCode} — ${params.method} ${params.path}`,
        message: shortMessage,
        url: '/admin/error-logs',
        type: 'error',
      }
    )
  } catch (alertError) {
    // Ne jamais faire échouer le logging à cause de l'alerte
    console.error('[Error alert] Échec de la notification push aux admins:', alertError)
  }
}

/**
 * Nettoie les données sensibles des headers HTTP
 */
function sanitizeHeaders(
  headers: Record<string, string | string[] | undefined>
): Record<string, any> {
  const sensitiveHeaders = [
    'authorization',
    'cookie',
    'x-api-key',
    'x-auth-token',
    'x-session-token',
    'x-access-token',
    'x-refresh-token',
  ]

  const sanitized: Record<string, any> = {}

  for (const [key, value] of Object.entries(headers)) {
    const lowerKey = key.toLowerCase()
    if (sensitiveHeaders.includes(lowerKey)) {
      sanitized[key] = '***REDACTED***'
    } else if (lowerKey === 'referer' && typeof value === 'string') {
      sanitized[key] = masquerSecretsDeLAdresse(value)
    } else {
      sanitized[key] = value
    }
  }

  return sanitized
}

/**
 * Nettoie les données sensibles du corps de la requête
 */
function sanitizeBody(body: any): any {
  if (!body || typeof body !== 'object') {
    return body
  }

  // Comparés en minuscules, comme les clés du corps : la liste était écrite en casse mixte et
  // confrontée à `key.toLowerCase()`, si bien que `currentPassword`, `newPassword`, `apiKey`,
  // `accessToken`, `refreshToken` et `privateKey` n'ont jamais rien masqué — un mot de passe
  // courant et une clé d'API partaient en clair dans le journal. Seules les entrées déjà en
  // minuscules faisaient leur travail.
  const sensitiveFields = [
    'password',
    'newPassword',
    'currentPassword',
    'confirmPassword',
    'token',
    'accessToken',
    'refreshToken',
    'apiKey',
    'secret',
    'privateKey',
    // Le téléphone reste lisible : masqué, il rendait indiagnosticables les refus de
    // validation portant précisément sur lui — on lisait « Numéro de téléphone invalide » sans
    // jamais pouvoir dire lequel. Le corps du journal n'est visible que par un administrateur,
    // et l'endpoint public de supervision ne l'expose pas.
    'email', // Emails pour RGPD (on garde que le domaine)
  ].map((champ) => champ.toLowerCase())

  return nettoyer(body, sensitiveFields, 0, new WeakSet())
}

/**
 * Les champs qui portent le CONTENU d'un fichier, remplacés par leur taille.
 *
 * ⚠️ POURQUOI (constat B5). Le journal consigne le corps de toute requête en erreur, et un
 * refus d'envoi — « Type de fichier non autorisé », « Fichier trop volumineux » — est un 400,
 * donc consigné. Le corps d'un envoi est `{ files: [{ name, type, size, content: base64 }] }` :
 * c'est **le fichier entier**, jusqu'à ~13 Mo de base64, qui partait dans la colonne `body`.
 *
 * Chaque mauvais fichier choisi par un utilisateur coûtait donc plusieurs mégaoctets de table, et
 * l'écran d'administration charge cette ligne en entier.
 *
 * ⚠️ Ce n'est pas évitable en amont : `validateUploadedFile` lit `file.content`, donc le corps est
 * **déjà entièrement parsé** quand la validation refuse. Refuser sur `content-length` avant de lire
 * demanderait un autre dispositif ; ici on borne ce qu'on ÉCRIT.
 */
const CHAMPS_DE_CONTENU = ['content', 'data']

/** Au-delà de cette longueur, un champ de contenu est remplacé par sa taille. */
const LONGUEUR_MAX_DUN_CONTENU = 1000

/** Profondeur maximale explorée : au-delà, la valeur est remplacée par un repère. */
const PROFONDEUR_MAX = 6

/**
 * Nettoie récursivement un corps de requête.
 *
 * ⚠️ RÉCURSIF, ET C'ÉTAIT TOUT LE TROU. L'ancienne version ne regardait que les clés de PREMIER
 * NIVEAU : `files[0].content` passait tel quel, et un mot de passe imbriqué —
 * `{ user: { password } }` — aussi. Aucun point d'API n'envoie aujourd'hui la seconde forme, mais
 * la garde ne l'aurait pas vue.
 *
 * Le `WeakSet` et la profondeur bornent le parcours : un corps cyclique ferait boucler
 * indéfiniment la journalisation d'une erreur, c'est-à-dire le code qu'on appelle précisément
 * quand quelque chose va déjà mal.
 */
function nettoyer(
  valeur: unknown,
  champsSensibles: string[],
  profondeur: number,
  vus: WeakSet<object>
): unknown {
  if (valeur === null || typeof valeur !== 'object') return valeur
  if (profondeur >= PROFONDEUR_MAX) return '***TROP PROFOND***'
  if (vus.has(valeur as object)) return '***CYCLE***'
  vus.add(valeur as object)

  if (Array.isArray(valeur)) {
    return valeur.map((element) => nettoyer(element, champsSensibles, profondeur + 1, vus))
  }

  const nettoye: Record<string, unknown> = {}
  for (const [cle, brut] of Object.entries(valeur as Record<string, unknown>)) {
    const cleMinuscule = cle.toLowerCase()

    if (champsSensibles.includes(cleMinuscule)) {
      if (cleMinuscule === 'email' && typeof brut === 'string') {
        // Garder seulement le domaine pour les emails
        const domaine = brut.split('@')[1]
        nettoye[cle] = domaine ? `***@${domaine}` : '***REDACTED***'
      } else {
        nettoye[cle] = '***REDACTED***'
      }
      continue
    }

    if (
      CHAMPS_DE_CONTENU.includes(cleMinuscule) &&
      typeof brut === 'string' &&
      brut.length > LONGUEUR_MAX_DUN_CONTENU
    ) {
      nettoye[cle] = `***${Buffer.byteLength(brut, 'utf8')} octets***`
      continue
    }

    nettoye[cle] = nettoyer(brut, champsSensibles, profondeur + 1, vus)
  }

  return nettoye
}

/**
 * La taille maximale du corps écrit dans le journal.
 *
 * Le remplacement des champs de contenu couvre le cas connu — un envoi de fichier. Ce plafond est
 * le filet pour ceux qu'on n'a pas prévus : un champ de texte très long, un tableau de mille
 * lignes. Mieux vaut un repère exploitable qu'une ligne de table de plusieurs mégaoctets que
 * l'écran d'administration chargera en entier.
 */
const TAILLE_MAX_DU_CORPS = 64 * 1024

/** Le corps tel qu'il sera écrit : nettoyé, et plafonné s'il reste trop gros. */
export function corpsPourLeJournal(body: unknown): unknown {
  const nettoye = sanitizeBody(body)
  if (nettoye === null || typeof nettoye !== 'object') return nettoye

  let taille: number
  try {
    taille = Buffer.byteLength(JSON.stringify(nettoye) ?? '', 'utf8')
  } catch {
    // Un corps non sérialisable (cycle résiduel, BigInt) ne doit pas faire échouer la
    // journalisation : c'est le dispositif qu'on appelle quand quelque chose va déjà mal.
    return { __corpsIllisible__: true }
  }

  if (taille <= TAILLE_MAX_DU_CORPS) return nettoye

  /*
   * Les CLÉS sont conservées, pas les valeurs : savoir quels champs la requête portait suffit
   * presque toujours au diagnostic, et un corps tronqué au milieu d'une chaîne ne serait plus du
   * JSON valide dans une colonne qui en attend.
   */
  return {
    __corpsTropGros__: true,
    octets: taille,
    champs: Array.isArray(nettoye) ? `${nettoye.length} éléments` : Object.keys(nettoye),
  }
}

/**
 * Extrait les détails SQL d'une erreur Prisma
 */
function extractPrismaDetails(error: any): {
  code?: string
  meta?: any
  sqlMessage?: string
  sqlState?: string
} | null {
  // Pour les erreurs Prisma connues
  if (error.name === 'PrismaClientKnownRequestError') {
    return {
      code: error.code,
      meta: error.meta,
    }
  }

  // Pour les erreurs Prisma inconnues, extraire les détails MySQL/SQL si disponibles
  if (
    error.name === 'PrismaClientUnknownRequestError' ||
    error.name === 'PrismaClientInitializationError'
  ) {
    const details: any = {}

    // Extraire le code MySQL si présent
    if (error.cause?.kind?.QueryError?.Server?.MysqlError) {
      const mysqlError = error.cause.kind.QueryError.Server.MysqlError
      details.code = mysqlError.code
      details.sqlMessage = mysqlError.message
      details.sqlState = mysqlError.state
    }

    // Extraire les métadonnées si présentes
    if (error.meta) {
      details.meta = error.meta
    }

    return Object.keys(details).length > 0 ? details : null
  }

  return null
}

/**
 * Remonte la chaîne des `cause` pour récupérer l'erreur d'origine.
 *
 * Les handlers ré-émettent fréquemment une erreur 500 générique
 * (ex: « Erreur serveur ») tout en attachant l'erreur réelle via `cause`.
 * Pour les logs, on veut le message / la stack / le type de cette erreur
 * d'origine plutôt que le message générique exposé au client.
 */
function getRootError(error: any): any {
  let current = error
  const seen = new Set<any>()
  while (
    current &&
    typeof current === 'object' &&
    current.cause &&
    current.cause !== current &&
    !seen.has(current.cause)
  ) {
    seen.add(current)
    current = current.cause
  }
  return current
}

/**
 * Détermine le type d'erreur pour classification
 */
/**
 * Classe une erreur selon ce qu'on peut en dire.
 *
 * Le type de retour n'est pas `string` mais `CodeTypeDErreur`, et ce n'est pas cosmétique : la
 * liste des codes vit dans `~~/shared/utils/types-erreur.ts`, d'où l'écran tire aussi ses options
 * de filtre. TypeScript refuse donc qu'on invente ici un code que le filtre ne proposerait pas.
 *
 * C'est la réponse à une divergence qui avait coûté cher : cette fonction produisait dix-sept
 * types, le menu de l'écran en offrait huit, et « Base de données » filtrait sur le repli générique
 * en excluant les interblocages et les contraintes d'unicité.
 *
 * ⚠️ Exportée pour les tests, qui relisent cette fonction pour vérifier qu'aucune branche n'échappe
 * au filtre. Le typage garantit qu'un code inconnu ne compile pas ; le test garantit qu'un code
 * ajouté à la liste sans option de filtre ne passe pas non plus.
 */
export function getErrorType(error: Error): CodeTypeDErreur {
  // Types d'erreur Zod
  if (error.name === 'ZodError') return 'ValidationError'

  // Types d'erreur Prisma - classification plus fine
  if (error.name === 'PrismaClientKnownRequestError') {
    const prismaError = error as any
    // Classifier par code Prisma
    if (prismaError.code === 'P2002') return 'DatabaseUniqueConstraintError'
    if (prismaError.code === 'P2003') return 'DatabaseForeignKeyError'
    if (prismaError.code === 'P2025') return 'DatabaseRecordNotFoundError'
    return 'DatabaseError'
  }
  if (error.name === 'PrismaClientUnknownRequestError') {
    // Vérifier si c'est une erreur MySQL spécifique
    const errorStr = error.toString()
    if (errorStr.includes('Out of sort memory')) return 'DatabaseSortMemoryError'
    if (errorStr.includes('Deadlock')) return 'DatabaseDeadlockError'
    if (errorStr.includes('Lock wait timeout')) return 'DatabaseLockTimeoutError'
    return 'DatabaseError'
  }
  if (error.name === 'PrismaClientInitializationError') return 'DatabaseConnectionError'
  if (error.name === 'PrismaClientValidationError') return 'DatabaseValidationError'

  // Erreurs H3
  if (error.name === 'H3Error') return 'HttpError'

  // Erreurs d'authentification
  if (error.message.includes('authentifi') || error.message.includes('auth'))
    return 'AuthenticationError'
  if (error.message.includes('autoris') || error.message.includes('permission'))
    return 'AuthorizationError'

  // Erreurs réseau
  if (error.name === 'NetworkError' || error.message.includes('network')) return 'NetworkError'
  if (error.name === 'TimeoutError' || error.message.includes('timeout')) return 'TimeoutError'

  // Erreurs de fichier
  if (error.name === 'ENOENT' || error.message.includes('file not found')) return 'FileError'

  return 'UnknownError'
}

/**
 * Nettoie la stack trace pour enlever les chemins sensibles
 */
function sanitizeStackTrace(stack?: string): string | undefined {
  if (!stack) return undefined

  // Remplacer les chemins absolus par des chemins relatifs
  return stack
    .replace(/\/root\/projets\/convention-de-jonglerie\//g, './')
    .replace(/\/home\/[^/]+\//g, '~/')
    .replace(/\/usr\/[^/]+\//g, '/usr/***/')
    .split('\n')
    .slice(0, 20) // Limiter à 20 lignes max
    .join('\n')
}

/**
 * Extrait l'IP réelle du client depuis les headers
 */
function getClientIP(event: H3Event): string | undefined {
  const headers = getHeaders(event)

  // Essayer différents headers dans l'ordre de priorité
  const ipHeaders = [
    'x-forwarded-for',
    'cf-connecting-ip', // Cloudflare
    'x-real-ip',
    'x-client-ip',
    'x-cluster-client-ip',
  ]

  for (const header of ipHeaders) {
    const ip = headers[header]
    if (ip && typeof ip === 'string') {
      // Prendre la première IP si c'est une liste séparée par des virgules
      const firstIP = ip.split(',')[0].trim()
      if (firstIP && firstIP !== '127.0.0.1' && firstIP !== '::1') {
        return firstIP
      }
    }
  }

  // Fallback sur l'IP de la requête depuis les headers
  return (
    (headers['x-forwarded-for'] as string) ||
    (headers['x-real-ip'] as string) ||
    event.node.req.socket?.remoteAddress ||
    'unknown'
  )
}

/**
 * Log une erreur API dans la base de données
 */
/**
 * Résume les champs refusés par la validation, sous la forme « champ: raison ; champ: raison ».
 *
 * Ne reprend que les noms de champs et les raisons produites par le schéma : les valeurs saisies
 * n'y figurent pas, ce qui rend le résumé sûr à journaliser.
 */
function extraireDetailsValidation(error: any): string | null {
  const erreurs = error?.data?.errors
  if (!erreurs || typeof erreurs !== 'object' || Array.isArray(erreurs)) return null

  const parties = Object.entries(erreurs)
    .filter(([champ, raison]) => champ && typeof raison === 'string')
    .map(([champ, raison]) => `${champ}: ${raison}`)

  return parties.length > 0 ? parties.join(' ; ') : null
}

/** Paramètres d'adresse qui donnent un accès : jeton d'API, lien de réinitialisation… */
const PARAMETRES_SECRETS = ['token', 'access_token', 'apikey', 'api_key', 'password', 'secret']

/** L'adresse telle qu'elle peut être conservée. Reste intacte si elle ne porte aucun secret. */
export function masquerSecretsDeLAdresse(adresse: string): string {
  return adresse.replace(/([?&])([^=&#]+)=([^&#]*)/g, (tout, separateur, nom) =>
    PARAMETRES_SECRETS.includes(nom.toLowerCase()) ? `${separateur}${nom}=***` : tout
  )
}

export async function logApiError({ error, statusCode, event }: ErrorInfo): Promise<void> {
  try {
    const url = masquerSecretsDeLAdresse(event.node.req.url || '')
    const method = event.node.req.method || 'UNKNOWN'
    const userAgent = getHeader(event, 'user-agent') || undefined
    const ip = getClientIP(event)

    // Extraire le path sans query params
    const urlObj = new URL(url, 'http://localhost')
    const path = urlObj.pathname

    // Récupérer l'utilisateur connecté si disponible
    const userId = event.context?.user?.id || null

    // Récupérer le referer (page d'origine)
    const refererBrut = getHeader(event, 'referer') || getHeader(event, 'referrer')
    const referer = refererBrut ? masquerSecretsDeLAdresse(refererBrut) : undefined

    // Récupérer l'origin (domaine d'origine)
    const origin = getHeader(event, 'origin') || undefined

    // Lire le body de manière sécurisée (peut échouer)
    let body: any = null
    try {
      // Ne pas relire le body s'il a déjà été lu
      if (method !== 'GET' && method !== 'HEAD') {
        // Le body peut déjà avoir été lu par l'API
        body = event.context._body || null

        // Si le body n'est pas dans le contexte, essayer de le récupérer depuis les données brutes
        if (!body && event.node.req.readable === false) {
          // Le body a déjà été consommé, mais peut-être disponible ailleurs
          body = event.context.body || null
        }
      }
    } catch {
      // Ignorer les erreurs de lecture du body
    }

    // Remonter à l'erreur d'origine si l'erreur a été ré-emballée (via `cause`).
    // Cela évite d'enregistrer un message générique (« Erreur serveur ») à la
    // place de la vraie erreur, qui n'apparaissait jusqu'ici que dans les logs
    // du conteneur (console.error).
    const rootError = getRootError(error)
    const hasCause =
      rootError &&
      rootError !== error &&
      typeof rootError.message === 'string' &&
      rootError.message.length > 0
    const effectiveError = hasCause ? rootError : error

    // Conserver le message générique exposé au client si différent du vrai message
    const message =
      hasCause && rootError.message !== error.message
        ? `${rootError.message} (réponse: ${error.message})`
        : effectiveError.message

    // Détail des champs refusés par la validation.
    //
    // `handleValidationError` construit { errors: { champ: raison } } dans `data`, mais seul le
    // message était journalisé : « Données invalides » revenait passage après passage sans qu'on
    // puisse savoir quel champ était en cause, ni donc trancher entre saisie fautive et
    // validation trop stricte. Seuls les noms de champs et les raisons sont repris — jamais les
    // valeurs saisies.
    const detailsValidation =
      extraireDetailsValidation(error) || extraireDetailsValidation(effectiveError)

    // Extraire les détails Prisma/SQL si c'est une erreur de base de données
    const prismaDetails = extractPrismaDetails(effectiveError) || extractPrismaDetails(error)
    const errorType = getErrorType(effectiveError)

    // Créer l'enregistrement de log
    const logData = {
      message: detailsValidation ? `${message} (${detailsValidation})` : message,
      statusCode,
      stack: sanitizeStackTrace(effectiveError.stack || error.stack),
      errorType,
      method,
      url,
      path,
      userAgent,
      ip,
      referer,
      origin,
      headers: sanitizeHeaders(getHeaders(event)),
      body: body ? corpsPourLeJournal(body) : null,
      queryParams: Object.fromEntries(urlObj.searchParams.entries()),
      prismaDetails: prismaDetails || undefined,
      userId,
    }

    try {
      await prisma.apiErrorLog.create({ data: logData })
    } catch (dbError) {
      // Le userId provient de la session (cookie scellé) et peut référencer un utilisateur qui
      // n'existe plus (ex. session restée valide après un reset de la base). Plutôt que de perdre
      // le log, on réessaie sans le lien utilisateur en cas de violation de clé étrangère (P2003).
      if (userId != null && (dbError as { code?: string })?.code === 'P2003') {
        await prisma.apiErrorLog.create({ data: { ...logData, userId: null } })
      } else {
        throw dbError
      }
    }

    // Alerter les admins par push en cas d'erreur serveur (>= 500).
    // Fire-and-forget pour ne pas retarder la réponse d'erreur au client.
    if (statusCode >= 500) {
      void alertAdminsOfServerError({ message, errorType, statusCode, method, path })
    }
  } catch (logError) {
    // Ne pas faire planter l'application si le logging échoue
    console.error('Failed to log API error:', logError)

    // Log d'urgence dans la console avec les infos essentielles
    console.error('ORIGINAL API ERROR:', {
      message: error.message,
      statusCode,
      method: event.node.req.method,
      url: masquerSecretsDeLAdresse(event.node.req.url || ''),
      userId: event.context?.user?.id,
      timestamp: new Date().toISOString(),
    })
  }
}

/**
 * Wrapper pour les handlers API qui log automatiquement les erreurs
 */
export function withErrorLogging<T extends any[], R>(
  handler: (...args: T) => Promise<R>
): (...args: T) => Promise<R> {
  return async (...args: T): Promise<R> => {
    try {
      return await handler(...args)
    } catch (error) {
      // Vérifier si le premier argument est un H3Event
      const event = args[0] as H3Event
      if (event && event.node && event.node.req) {
        const statusCode = (error as any).statusCode || 500
        await logApiError({ error: error as Error, statusCode, event })
      }

      // Re-lancer l'erreur pour que le comportement normal continue
      throw error
    }
  }
}
