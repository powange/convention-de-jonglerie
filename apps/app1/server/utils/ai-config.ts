import { budgetDeContenu } from './budget-de-contenu'
import { lireCleAnthropic } from './cle-anthropic'
import { contexteDuModele, type ModeleLocal } from './contexte-du-modele-local'

import type { ServeurModele } from './fetch-helpers'

import { loggers } from '#core/server/utils/logger'

const log = loggers.aiConfig

/**
 * Utilitaire pour récupérer la configuration IA effective
 *
 * Nuxt "bake" les variables d'env au build time dans useRuntimeConfig().
 * Pour permettre de configurer l'IA au runtime sans rebuild, on lit
 * process.env en priorité, puis les variables NUXT_*, puis le runtimeConfig.
 */

/**
 * Timeouts centralisés (en millisecondes)
 * Configurables via variables d'environnement
 */
export const AI_TIMEOUTS = {
  /** Timeout pour les requêtes HTTP de fetch d'URLs (par défaut: 15s) */
  URL_FETCH: parseInt(process.env.AI_TIMEOUT_URL_FETCH || '15000', 10),

  /** Timeout pour les appels LLM (par défaut: 3 minutes) */
  LLM_REQUEST: parseInt(process.env.AI_TIMEOUT_LLM || '180000', 10),

  /** Timeout pour la détection du context length LM Studio (par défaut: 3s) */
  CONTEXT_LENGTH_DETECTION: parseInt(process.env.AI_TIMEOUT_CONTEXT_DETECTION || '3000', 10),

  /** Timeout SSE côté client (par défaut: 5 minutes) */
  SSE_CLIENT: parseInt(process.env.AI_TIMEOUT_SSE || '300000', 10),

  /** Durée du cache du context length (par défaut: 5 minutes) */
  CONTEXT_LENGTH_CACHE: parseInt(process.env.AI_CACHE_CONTEXT_LENGTH || '300000', 10),

  /** Durée du cache du contenu web (par défaut: 5 minutes) */
  WEB_CONTENT_CACHE: parseInt(process.env.AI_CACHE_WEB_CONTENT || '300000', 10),
} as const

/**
 * Limites pour l'agent d'exploration
 */
export const AGENT_LIMITS = {
  /** Nombre maximum de pages à explorer */
  MAX_ITERATIONS: parseInt(process.env.AI_AGENT_MAX_ITERATIONS || '4', 10),

  /** Taille maximale par page (caractères, par défaut) */
  DEFAULT_MAX_PAGE_CONTENT_SIZE: 2500,

  /** Taille maximale totale du contenu (caractères, par défaut) */
  DEFAULT_MAX_TOTAL_CONTENT_SIZE: 10000,
} as const

/**
 * Type de la config IA en BDD
 */
interface DbAiConfig {
  id: string
  provider: string
  lmstudioBaseUrl: string
  lmstudioBackupBaseUrl: string | null
  lmstudioModelId: string | null
  lmstudioTextModelId: string | null
  lmstudioBackupModelId: string | null
  lmstudioBackupTextModelId: string | null
  anthropicApiKey: string | null
  ollamaBaseUrl: string
  ollamaModel: string
  llmMaxTokens?: number
}

/** Jetons accordés à une réponse quand la configuration n'en fixe pas. */
export const LIMITE_JETONS_PAR_DEFAUT = 4096

/**
 * Cache mémoire pour la config IA depuis la BDD
 * Évite les requêtes Prisma répétées lors des explorations multi-pages
 */
let cachedDbConfig: DbAiConfig | null | undefined = undefined
let dbConfigCacheTimestamp: number = 0
const DB_CONFIG_CACHE_TTL = 30_000 // 30 secondes

/**
 * Récupère la configuration IA depuis la BDD (crée l'entrée par défaut si absente)
 */
export async function getEffectiveAIConfigAsync() {
  const now = Date.now()
  let dbConfig = cachedDbConfig

  if (
    dbConfig === undefined ||
    dbConfig === null ||
    now - dbConfigCacheTimestamp > DB_CONFIG_CACHE_TTL
  ) {
    dbConfig = await prisma.aiConfig.upsert({
      where: { id: 'default' },
      update: {},
      create: { id: 'default' },
    })
    // Déchiffrée avant la mise en cache : dériver la clé de chiffrement est lent par conception.
    dbConfig = { ...dbConfig, anthropicApiKey: lireCleAnthropic(dbConfig.anthropicApiKey) }
    cachedDbConfig = dbConfig
    dbConfigCacheTimestamp = now
  }

  const config = useRuntimeConfig()

  return {
    aiProvider: dbConfig.provider,
    lmstudioBaseUrl: dbConfig.lmstudioBaseUrl,
    lmstudioBackupBaseUrl: dbConfig.lmstudioBackupBaseUrl,
    lmstudioModel: dbConfig.lmstudioModelId,
    lmstudioTextModel: dbConfig.lmstudioTextModelId,
    // Modèles de la machine de secours. Laissés vides, ceux du serveur principal s'appliquent :
    // les configurations existantes gardent ainsi exactement leur comportement.
    lmstudioBackupModel: dbConfig.lmstudioBackupModelId,
    lmstudioBackupTextModel: dbConfig.lmstudioBackupTextModelId,
    anthropicApiKey: dbConfig.anthropicApiKey,
    ollamaBaseUrl: dbConfig.ollamaBaseUrl,
    ollamaModel: dbConfig.ollamaModel,
    // Délai des appels au modèle : la valeur en base prime, AI_TIMEOUT_LLM sert de secours.
    llmTimeoutMs: dbConfig.llmTimeoutMs || AI_TIMEOUTS.LLM_REQUEST,
    // Jetons accordés à la réponse. Réglable parce que la valeur dépend du modèle : celui qui
    // raisonne avant de répondre consomme ce budget en réflexion.
    llmMaxTokens: dbConfig.llmMaxTokens || LIMITE_JETONS_PAR_DEFAUT,
    browserlessUrl:
      process.env.BROWSERLESS_URL || process.env.NUXT_BROWSERLESS_URL || config.browserlessUrl,
  }
}

/**
 * Les serveurs LM Studio à essayer, dans l'ordre, avec le modèle à demander à chacun.
 *
 * Deux machines n'hébergent pas forcément les mêmes modèles : réclamer à celle de secours le
 * modèle de la principale la ferait échouer alors qu'elle répondait. Chaque adresse porte donc
 * le sien. Quand les modèles de secours ne sont pas renseignés, ceux du serveur principal
 * s'appliquent — une configuration existante se comporte ainsi exactement comme avant.
 *
 * Une adresse vide vient d'un champ laissé blanc et ne compte pas.
 */
export function serveursLmStudio(
  config: {
    lmstudioBaseUrl?: string | null
    lmstudioBackupBaseUrl?: string | null
    lmstudioModel?: string | null
    lmstudioTextModel?: string | null
    lmstudioBackupModel?: string | null
    lmstudioBackupTextModel?: string | null
  },
  usage: 'texte' | 'vision'
): ServeurModele[] {
  const principal =
    usage === 'texte'
      ? config.lmstudioTextModel || config.lmstudioModel
      : config.lmstudioModel || config.lmstudioTextModel

  const secours =
    usage === 'texte'
      ? config.lmstudioBackupTextModel || config.lmstudioBackupModel
      : config.lmstudioBackupModel || config.lmstudioBackupTextModel

  return [
    { base: config.lmstudioBaseUrl || 'http://localhost:1234', model: principal || 'auto' },
    { base: config.lmstudioBackupBaseUrl || '', model: secours || principal || 'auto' },
  ].filter((s) => s.base.trim() !== '')
}

/**
 * Invalide le cache de la config IA en BDD (à appeler après modification)
 */
export function invalidateDbConfigCache(): void {
  cachedDbConfig = undefined
  dbConfigCacheTimestamp = 0
}

/**
 * Type de retour de getEffectiveAIConfigAsync
 */
export type EffectiveAIConfig = Awaited<ReturnType<typeof getEffectiveAIConfigAsync>>

/**
 * Sérialise la config IA pour l'API (masque la clé API Anthropic)
 */
export function serializeAiConfig(config: {
  provider: string
  lmstudioBaseUrl: string
  lmstudioBackupBaseUrl: string | null
  lmstudioModelId: string | null
  lmstudioTextModelId: string | null
  lmstudioBackupModelId: string | null
  lmstudioBackupTextModelId: string | null
  anthropicApiKey: string | null
  ollamaBaseUrl: string
  ollamaModel: string
  llmTimeoutMs: number
  llmMaxTokens: number
}) {
  return {
    provider: config.provider,
    lmstudioBaseUrl: config.lmstudioBaseUrl,
    lmstudioBackupBaseUrl: config.lmstudioBackupBaseUrl,
    lmstudioModelId: config.lmstudioModelId,
    lmstudioTextModelId: config.lmstudioTextModelId,
    lmstudioBackupModelId: config.lmstudioBackupModelId,
    lmstudioBackupTextModelId: config.lmstudioBackupTextModelId,
    anthropicApiKey: config.anthropicApiKey ? '****' : null,
    ollamaBaseUrl: config.ollamaBaseUrl,
    ollamaModel: config.ollamaModel,
    llmTimeoutMs: config.llmTimeoutMs,
    llmMaxTokens: config.llmMaxTokens,
  }
}

/**
 * Cache pour le context length du modèle LM Studio
 * Évite de faire des requêtes répétées à l'API
 */
let cachedContextLength: number | null = null
let cacheTimestamp: number = 0

/**
 * Valeurs par défaut de context length selon le provider
 */
/*
 * ⚠️ `satisfies` et NON une annotation `Record<string, number>`.
 *
 * Annoté `Record<string, number>`, cet objet voyait chacun de ses accès rendre
 * `number | undefined` — `noUncheckedIndexedAccess` traite un index de `Record` comme
 * potentiellement absent, même sur une clé littérale qui est là, sous les yeux, trois lignes plus
 * haut. D'où trois erreurs `TS2345` pour un objet parfaitement défini.
 *
 * `satisfies` garde l'intention — toutes les valeurs sont des nombres — sans élargir les clés :
 * `DEFAULT_CONTEXT_LENGTHS.lmstudio` est un `number`, et une faute de frappe sur un nom de clé
 * reste une erreur de compilation. Les trois accès sont littéraux, aucun n'est dynamique.
 */
const DEFAULT_CONTEXT_LENGTHS = {
  lmstudio: 4096, // Valeur conservative pour modèles locaux
  ollama: 4096,
  anthropic: 200000, // Claude a un très grand contexte
} satisfies Record<string, number>

/**
 * Récupère le context length du modèle LM Studio via l'API /v1/models
 * Retourne la valeur en cache si disponible et récente
 */
export async function getLMStudioContextLength(
  baseUrl: string,
  modelId?: string | null
): Promise<number> {
  const now = Date.now()

  // Utiliser le cache si disponible et récent
  if (cachedContextLength !== null && now - cacheTimestamp < AI_TIMEOUTS.CONTEXT_LENGTH_CACHE) {
    return cachedContextLength
  }

  try {
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), AI_TIMEOUTS.CONTEXT_LENGTH_DETECTION)

    /*
     * `/api/v0/models` D'ABORD, et `/v1/models` en secours.
     *
     * L'API native rend `loaded_context_length` — ce que le serveur acceptera réellement — ET
     * `max_context_length`, toujours présent. L'API compatible OpenAI ne rend `context_length` que
     * modèle CHARGÉ, et LM Studio charge à la demande : au moment de la détection, souvent rien ne
     * l'est, et l'on retombait alors sur 4096 jetons, soit ~6 200 caractères de contenu.
     *
     * Les deux sont interrogées pour ne pas dépendre d'une version de LM Studio : `/api/v0` est
     * récente, et un serveur plus ancien n'en a pas.
     */
    const modelesDe = async (chemin: string) => {
      const reponse = await fetch(`${baseUrl}${chemin}`, { signal: controller.signal })
      if (!reponse.ok) return null
      const corps = await reponse.json()
      return Array.isArray(corps?.data) ? (corps.data as ModeleLocal[]) : null
    }

    const modeles = (await modelesDe('/api/v0/models')) ?? (await modelesDe('/v1/models'))

    clearTimeout(timeout)

    if (!modeles?.length) {
      log.warn('Impossible de récupérer les modèles LM Studio')
      return DEFAULT_CONTEXT_LENGTHS.lmstudio
    }

    const detecte = contexteDuModele(modeles, modelId, DEFAULT_CONTEXT_LENGTHS.lmstudio)

    cachedContextLength = detecte.jetons
    cacheTimestamp = now

    /*
     * La SOURCE est journalisée, pas seulement la valeur : « 4096 » ne disait pas si le modèle
     * l'annonçait ou si la détection avait échoué — et c'est toute la différence quand on cherche
     * pourquoi l'extraction ne voit qu'un huitième de la page.
     */
    log.info(
      `Context length LM Studio: ${detecte.jetons} jetons (source: ${detecte.source}, modèle: ${detecte.modele ?? 'inconnu'})`
    )
    if (detecte.source === 'defaut') {
      log.warn(
        `LM Studio n'annonce aucun contexte : repli sur ${DEFAULT_CONTEXT_LENGTHS.lmstudio} jetons. ` +
          `Charger le modèle avant l'extraction, ou relever son contexte dans LM Studio.`
      )
    }
    return detecte.jetons
  } catch (error: any) {
    if (error.name === 'AbortError') {
      log.warn('Timeout lors de la récupération du context length LM Studio')
    } else {
      log.warn(`Erreur récupération context length: ${error.message}`)
    }
    return DEFAULT_CONTEXT_LENGTHS.lmstudio
  }
}

/**
 * La taille maximale de contenu à envoyer à l'IA, en caractères.
 *
 * ⚠️ `maxTokensReponse` N'EST PAS FACULTATIF PAR COMMODITÉ. La version d'avant réservait 1500
 * jetons « pour le prompt système ET la réponse » alors que `max_tokens` vaut 4096 : sur un
 * contexte de 8192, elle accordait 16 060 caractères là où ~6 100 tenaient, et LM Studio refusait
 * la requête ENTIÈRE sur un « Bad Request » qui ne disait rien de la cause. Le raisonnement et les
 * mesures sont dans `budget-de-contenu.ts`.
 */
export function calculateMaxContentSize(
  contextLength: number,
  maxTokensReponse: number = LIMITE_JETONS_PAR_DEFAUT
): number {
  return budgetDeContenu(contextLength, maxTokensReponse).caracteres
}

/**
 * Récupère la taille maximale de contenu pour le provider IA configuré
 */
export async function getMaxContentSizeForProvider(
  provider: string,
  lmstudioBaseUrl?: string,
  // Sans lui, la détection lisait le contexte du PREMIER modèle installé, pas de celui qu'on
  // interroge : avec plusieurs modèles téléchargés, la valeur venait d'un autre.
  lmstudioModelId?: string | null,
  // La réponse se prend sur le MÊME contexte que le prompt : sans ce paramètre, le budget
  // accordait au contenu la place réservée à la réponse, et la requête débordait.
  maxTokensReponse: number = LIMITE_JETONS_PAR_DEFAUT
): Promise<number> {
  if (provider === 'lmstudio' && lmstudioBaseUrl) {
    const contextLength = await getLMStudioContextLength(lmstudioBaseUrl, lmstudioModelId)
    const maxContent = calculateMaxContentSize(contextLength, maxTokensReponse)
    log.info(
      `Max content pour LM Studio: ${maxContent} caractères ` +
        `(contexte: ${contextLength}, réponse: ${maxTokensReponse})`
    )
    /*
     * Le cas où le contexte ne laisse presque rien : le dire, parce que l'extraction sera pauvre
     * sans que rien n'échoue. Relever le contexte dans LM Studio est le seul vrai remède.
     */
    if (maxContent <= 3000) {
      log.warn(
        `Contexte trop court pour une extraction utile : ${maxContent} caractères de page. ` +
          `Relever le contexte du modèle dans LM Studio (32768 recommandé), ou baisser max_tokens.`
      )
    }
    return maxContent
  }

  if (provider === 'anthropic') {
    // Anthropic a un très grand contexte, on peut être généreux
    return calculateMaxContentSize(DEFAULT_CONTEXT_LENGTHS.anthropic, maxTokensReponse)
  }

  if (provider === 'ollama') {
    // Ollama: utiliser la valeur par défaut conservative
    return calculateMaxContentSize(DEFAULT_CONTEXT_LENGTHS.ollama, maxTokensReponse)
  }

  // Valeur par défaut conservative
  return 2000
}

/**
 * Invalide le cache du context length (utile si le modèle change)
 */
export function invalidateContextLengthCache(): void {
  cachedContextLength = null
  cacheTimestamp = 0
}
