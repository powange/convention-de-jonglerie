// Limitation du débit, commune à app1 et Flowvent : la mécanique et les limites que le layer d'auth
// attend sous les mêmes noms. Chaque app les réexporte depuis `server/utils/rate-limiter.ts` et y
// ajoute les siennes. En mémoire du processus : à revoir si l'une d'elles tourne en plusieurs copies.
import { adresseDuClient } from './adresse-client'
import { sanitizeEmail } from './validation-helpers'

import type { H3Event } from 'h3'

interface RateLimitConfig {
  windowMs: number // Fenêtre de temps en millisecondes
  max: number // Nombre maximum de requêtes par fenêtre
  message?: string // Message d'erreur personnalisé
  keyGenerator?: (event: H3Event) => string // Fonction pour générer la clé unique
}

// Stockage en mémoire des tentatives (en production, utiliser Redis)
const attempts = new Map<string, { count: number; resetTime: number }>()

// Nettoyer les entrées expirées toutes les 10 minutes
const nettoyage = setInterval(
  () => {
    const now = Date.now()
    for (const [key, value] of attempts.entries()) {
      if (value.resetTime < now) {
        attempts.delete(key)
      }
    }
  },
  10 * 60 * 1000
)
// Un minuteur de ménage ne doit pas retenir le processus.
;(nettoyage as { unref?: () => void }).unref?.()

/**
 * La route demandée, telle que le routeur la déclare (`/api/conventions/:id/claim/verify`).
 *
 * ⚠️ PAS `event.path`, qui porte aussi les paramètres de la requête : une même route s'écrit d'une
 * infinité de façons, et chacune ouvrait son propre compteur.
 */
function routeDemandee(event: H3Event): string {
  const route = event.context?.matchedRoute?.path
  return route ?? (event.path ?? '').split('?')[0]!
}

/** Compte un passage sous cette clé, et lève 429 au-delà de `max`. */
function compter(
  key: string,
  { windowMs, max, message }: { windowMs: number; max: number; message: string }
) {
  const now = Date.now()

  // Récupérer ou initialiser les données pour cette clé
  let record = attempts.get(key)

  if (!record || record.resetTime < now) {
    // Nouvelle fenêtre de temps
    record = {
      count: 1,
      resetTime: now + windowMs,
    }
    attempts.set(key, record)
    return // Première tentative, on laisse passer
  }

  // Incrémenter le compteur
  record.count++

  // Vérifier si la limite est atteinte
  if (record.count > max) {
    // Calculer le temps restant avant reset
    const retryAfter = Math.ceil((record.resetTime - now) / 1000)

    throw createError({
      status: 429,
      message: message,
      data: {
        retryAfter, // Temps en secondes avant de pouvoir réessayer
        resetTime: new Date(record.resetTime).toISOString(),
      },
    })
  }
}

/**
 * Middleware de rate limiting
 */
export function createRateLimiter(config: RateLimitConfig) {
  const {
    windowMs,
    max,
    message = 'Trop de requêtes, veuillez réessayer plus tard',
    // Par défaut, l'adresse du client + la route
    keyGenerator = (event: H3Event) => `${adresseDuClient(event)}:${routeDemandee(event)}`,
  } = config

  return async (event: H3Event) => compter(keyGenerator(event), { windowMs, max, message })
}

/**
 * Rate limiter pré-configuré pour l'authentification
 * 5 tentatives par minute par IP
 */
export const authRateLimiter = createRateLimiter({
  windowMs: 60 * 1000, // 1 minute
  max: import.meta.dev || process.env.E2E_TEST === 'true' ? 100 : 5,
  message: 'Trop de tentatives de connexion, veuillez réessayer dans une minute',
})

/**
 * Rate limiter pré-configuré pour l'inscription
 * 3 comptes par heure par IP (100 en dev/E2E pour les tests)
 */
export const registerRateLimiter = createRateLimiter({
  windowMs: 60 * 60 * 1000, // 1 heure
  max: import.meta.dev || process.env.E2E_TEST === 'true' ? 100 : 3,
  message: 'Trop de créations de compte, veuillez réessayer plus tard',
})

/**
 * Rate limiter pré-configuré pour la vérification de codes (6 chiffres)
 * 5 tentatives par 15 minutes par IP (protection brute force sur codes courts)
 */
export const verificationCodeRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: import.meta.dev || process.env.E2E_TEST === 'true' ? 100 : 5,
  message: 'Trop de tentatives de vérification, veuillez réessayer dans 15 minutes',
})

const verificationParMinuteRateLimiter = createRateLimiter({
  windowMs: 60 * 1000, // 1 minute
  max: import.meta.dev || process.env.E2E_TEST === 'true' ? 100 : 10,
  message: 'Trop de requêtes, veuillez réessayer plus tard',
})

const verificationParHeureRateLimiter = createRateLimiter({
  windowMs: 60 * 60 * 1000, // 1 heure
  max: import.meta.dev || process.env.E2E_TEST === 'true' ? 2000 : 120,
  message: 'Trop de requêtes, veuillez réessayer plus tard',
  // Le compte s'il y en a un : l'équipe d'un guichet partage la même connexion.
  keyGenerator: (event: H3Event) => {
    const user = event.context?.user as { id?: number } | null | undefined
    return `check-email:${user?.id ? `compte-${user.id}` : adresseDuClient(event)}`
  },
})

/**
 * Vérification d'existence d'une adresse : dix par minute et par adresse IP, et cent vingt par heure
 * par compte ou, sans compte, par adresse IP. Une connexion en consomme deux : la limite horaire
 * laisse passer soixante personnes derrière une même connexion.
 */
export const checkEmailRateLimiter = async (event: H3Event) => {
  await verificationParMinuteRateLimiter(event)
  await verificationParHeureRateLimiter(event)
}

/**
 * Rate limiter pré-configuré pour l'envoi d'emails
 * 3 emails par 15 minutes par utilisateur
 * Note : nécessite que `event.context.user` soit défini (utilisateur authentifié)
 *        ou `event.context.body.email` (rarement rempli avant readBody)
 */
/**
 * L'adresse visée par un envoi, normalisée — ou `'-'` si la requête n'en annonce pas.
 *
 * ⚠️ `typeof === 'string'` EST INDISPENSABLE. La clé était `body?.email` brut : un corps portant
 * `{ email: { toString: … } }` ou un tableau donnait la clé `'[object Object]'`, **partagée par
 * tous** — trois envois par quart d'heure consommés par le premier venu.
 *
 * La normalisation, elle, ferme l'autre moitié : « A@x.fr » et « a@x.fr » ouvraient deux compteurs
 * distincts pour la même boîte.
 */
function adresseViseeParLEnvoi(event: H3Event): string {
  const brut = (event.context.body as { email?: unknown } | undefined)?.email
  return typeof brut === 'string' && brut.trim() ? sanitizeEmail(brut) : '-'
}

/**
 * Trois envois par quart d'heure, par COUPLE (adresse du client, adresse visée).
 *
 * ## ⚠️ CE QUE LA CLÉ ÉTAIT, ET POURQUOI C'ÉTAIT UN TROU (constat B7)
 *
 * `body?.email || user?.id || 'unknown'` — c'est-à-dire l'adresse **visée**, jamais l'expéditeur.
 * Trois conséquences, et la fiche n'en nommait que deux :
 *
 * 1. Une même machine pouvait déclencher des renvois vers **autant d'adresses qu'elle voulait** :
 *    chaque adresse ouvrait son propre compteur. D'où le second limiteur, par adresse cliente.
 * 2. Varier la casse ouvrait un compteur de plus pour la même boîte.
 * 3. Et surtout : `claim.post.ts` appelle ce limiteur **sans** avoir rempli `context.body`. La clé
 *    y valait donc la chaîne littérale `'unknown'`, **un seau partagé par tout le monde** — trois
 *    revendications par quart d'heure pour le site entier, consommées par le premier venu.
 *
 * L'adresse du client est maintenant dans la clé, donc une requête qui n'annonce pas d'adresse
 * visée est quand même comptée par machine, et non dans un seau commun.
 */
const envoiParCoupleRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000, // 15 minutes
  /*
   * La dérogation en développement et en E2E, que les cinq autres limiteurs de ce fichier avaient
   * déjà et que celui-ci était seul à ne pas avoir. Sans elle, trois envois par quart d'heure
   * rendent un parcours intestable dès qu'on l'exerce deux fois — et la panne ressemble alors à un
   * défaut du code plutôt qu'à un garde-fou qui a joué.
   */
  max: import.meta.dev || process.env.E2E_TEST === 'true' ? 100 : 3,
  message: "Trop d'envois d'email, veuillez réessayer plus tard",
  keyGenerator: (event: H3Event) =>
    `email:${adresseDuClient(event)}:${adresseViseeParLEnvoi(event)}`,
})

/**
 * Dix envois par quart d'heure et par machine, quelles que soient les adresses visées.
 *
 * C'est le plafond qui manquait : sans lui, compter par couple (client, adresse) laisse une machine
 * arroser autant de boîtes qu'elle veut — chacune avec son compteur neuf. Dix laisse la place à
 * quelqu'un qui se trompe d'adresse, se corrige, et renvoie son code deux ou trois fois.
 */
const envoiParMachineRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: import.meta.dev || process.env.E2E_TEST === 'true' ? 200 : 10,
  message: "Trop d'envois d'email depuis cette connexion, veuillez réessayer plus tard",
  keyGenerator: (event: H3Event) => `email-machine:${adresseDuClient(event)}`,
})

/**
 * Rate limiter pré-configuré pour l'envoi d'emails.
 *
 * Les deux bornes en un seul appel : les points d'API n'ont pas à savoir qu'il y en a deux, et
 * n'avoir à en brancher qu'une est ce qui évite qu'un appelant futur en oublie une.
 */
export const emailRateLimiter = async (event: H3Event) => {
  await envoiParMachineRateLimiter(event)
  await envoiParCoupleRateLimiter(event)
}

/**
 * Rate limiter pré-configuré pour les demandes de reset de mot de passe
 * 3 demandes par 15 minutes par IP (utilisateur non authentifié → clé IP)
 */
export const passwordResetRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: import.meta.dev || process.env.E2E_TEST === 'true' ? 100 : 3,
  message: 'Trop de demandes de réinitialisation, veuillez réessayer plus tard',
})

const ESSAIS_RELEVES = import.meta.dev || process.env.E2E_TEST === 'true'

/**
 * Les essais visant UN COMPTE, d'où qu'ils viennent — en plus de la limite par adresse, qu'il
 * suffit de plusieurs machines pour contourner.
 *
 * ⚠️ La clé est le NUMÉRO du compte, pas l'identifiant saisi : la base compare sans tenir compte de
 * la casse ni des accents, si bien qu'un même compte s'écrit de plusieurs façons.
 */
function limiteurParCompte(action: string, config: Omit<RateLimitConfig, 'keyGenerator'>) {
  const { windowMs, max, message = 'Trop de tentatives' } = config
  return async (compteId: number): Promise<void> =>
    compter(`compte:${action}:${compteId}`, { windowMs, max, message })
}

/**
 * Cent mots de passe par quart d'heure et par compte. Large à dessein : au-dessus de ce qu'une
 * seule machine peut tenter (5 par minute), pour qu'un importun ne puisse pas, à lui seul, empêcher
 * quelqu'un de se connecter.
 */
export const connexionParCompteRateLimiter = limiteurParCompte('connexion', {
  windowMs: 15 * 60 * 1000,
  max: ESSAIS_RELEVES ? 2000 : 100,
  message: 'Trop de tentatives sur ce compte, veuillez réessayer dans quelques minutes',
})

/** Dix codes à six chiffres par quart d'heure et par compte — la durée de vie d'un code. */
export const codeParCompteRateLimiter = limiteurParCompte('code', {
  windowMs: 15 * 60 * 1000,
  max: ESSAIS_RELEVES ? 1000 : 10,
  message: 'Trop de codes essayés, veuillez réessayer dans 15 minutes',
})
