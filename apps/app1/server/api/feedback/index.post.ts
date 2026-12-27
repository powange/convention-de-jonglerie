import { getRequestIP } from 'h3'
/*
 * 📍 `$fetch` d'ofetch, et non le global de Nitro — comme le font déjà les deux points OAuth
 * (`layers/auth/server/routes/auth/google.get.ts`, `facebook.get.ts`) pour la même raison.
 *
 * Le global de Nitro est typé pour les routes INTERNES : sa signature est
 * `<T, R extends NitroFetchRequest, O extends NitroFetchOptions<R>>`. Ne préciser que `T` —
 * ici le type de la réponse de reCAPTCHA — fait que TypeScript emploie les VALEURS PAR DÉFAUT
 * de `R` et `O` au lieu de les inférer : l'argument devait alors satisfaire
 * `NitroFetchOptions<NitroFetchRequest>` à la lettre, et un corps `URLSearchParams` y était
 * refusé. Celui d'ofetch ne prend pas ses options en paramètre de type, donc rien ne se dégrade.
 *
 * Aucun changement à l'exécution : le global de Nitro EST ofetch, muni d'une `baseURL` qui ne
 * s'applique qu'aux URL relatives — et celle-ci est absolue.
 */
import { $fetch } from 'ofetch'
import { z } from 'zod'

import type { FeedbackType } from '#server/types/prisma'

import { wrapApiHandler } from '#server/utils/api-helpers'
import { feedbackRateLimiter } from '#server/utils/api-rate-limiter'

const feedbackSchema = z.object({
  type: z.enum(['bug', 'feature', 'general', 'other']),
  subject: z
    .string()
    .min(5, 'Le sujet doit faire au moins 5 caractères')
    .max(200, 'Le sujet ne peut pas dépasser 200 caractères'),
  message: z
    .string()
    .min(20, 'Le message doit faire au moins 20 caractères')
    .max(5000, 'Le message ne peut pas dépasser 5000 caractères'),
  email: z.string().email('Email invalide').optional().or(z.literal('')), // Optionnel, peut être vide
  name: z
    .string()
    .min(2, 'Le nom doit faire au moins 2 caractères')
    .max(100, 'Le nom ne peut pas dépasser 100 caractères')
    .optional(),
  url: z.string().url('URL invalide').optional().or(z.literal('')),
  captchaToken: z.string().optional(), // Pour les utilisateurs non connectés
})

export default wrapApiHandler(
  async (event) => {
    const body = await readBody(event)

    // Validation des données (wrapApiHandler gère automatiquement les erreurs Zod)
    const validatedData = feedbackSchema.parse(body)

    const { type, subject, message, email, name, url, captchaToken } = validatedData
    const user = event.context.user
    const isAuthenticated = !!user

    // Après la validation : une saisie refusée ne consomme pas d'envoi.
    await feedbackRateLimiter(event)

    // Si l'utilisateur n'est pas connecté, vérifier le captcha
    if (!isAuthenticated) {
      if (!captchaToken) {
        throw createError({
          status: 400,
          message: 'Captcha requis pour les utilisateurs non connectés',
        })
      }

      // Bypass reCAPTCHA en dev si activé
      const config = useRuntimeConfig()
      // Lire au runtime avec priorité aux env vars et conversion booléenne sûre
      const recaptchaBypassEnv = process.env.NUXT_RECAPTCHA_DEV_BYPASS
      const recaptchaDevBypass =
        (recaptchaBypassEnv ?? String(config.recaptchaDevBypass)) === 'true'
      if (recaptchaDevBypass) {
        // Continuer sans vérifier auprès de Google
        // Optionnel: on pourrait journaliser ou marquer le feedback comme issu d'un bypass
      } else {
        // Vérifier le captcha avec Google reCAPTCHA v3
        const recaptchaSecret = process.env.NUXT_RECAPTCHA_SECRET_KEY || config.recaptchaSecretKey
        if (!recaptchaSecret) {
          throw createError({
            status: 500,
            message: 'Configuration du captcha manquante',
          })
        }

        try {
          const remoteip = getRequestIP(event) || undefined
          interface RecaptchaV3Response {
            success: boolean
            score?: number
            action?: string
            challenge_ts?: string
            hostname?: string
            'error-codes'?: string[]
          }
          const params = new URLSearchParams({
            secret: recaptchaSecret,
            response: captchaToken,
          })
          if (remoteip) params.set('remoteip', remoteip)
          const verification = await $fetch<RecaptchaV3Response>(
            'https://www.google.com/recaptcha/api/siteverify',
            {
              method: 'POST',
              body: params,
            }
          )

          // Attendus v3: success vrai, action correspondante, score >= seuil
          const cfg = config as unknown as {
            recaptchaMinScore?: number | string
            recaptchaExpectedHostname?: string
          }
          const minScore = Number(
            process.env.NUXT_RECAPTCHA_MIN_SCORE ?? cfg.recaptchaMinScore ?? 0.5
          )
          const expectedHost = (
            process.env.NUXT_RECAPTCHA_EXPECTED_HOSTNAME ??
            cfg.recaptchaExpectedHostname ??
            ''
          )
            .toString()
            .trim()
          if (!verification?.success) {
            throw createError({ status: 400, message: 'Captcha invalide' })
          }
          if (verification?.action && verification.action !== 'feedback') {
            throw createError({ status: 400, message: 'Captcha action invalide' })
          }
          if (typeof verification?.score === 'number' && verification.score < minScore) {
            throw createError({ status: 400, message: 'Captcha score insuffisant' })
          }
          if (expectedHost && verification?.hostname && verification.hostname !== expectedHost) {
            throw createError({ status: 400, message: 'Captcha hostname invalide' })
          }
        } catch (error) {
          console.error('Erreur lors de la vérification du captcha:', error)
          throw createError({
            status: 400,
            message: 'Erreur lors de la vérification du captcha',
          })
        }
      }

      // Vérifier que le nom est fourni pour les utilisateurs non connectés (email optionnel)
      if (!name) {
        throw createError({
          status: 400,
          message: 'Le nom est requis pour les utilisateurs non connectés',
        })
      }
    }

    // Mapper les types du frontend vers les types de la DB
    const typeMapping: Record<string, FeedbackType> = {
      bug: 'BUG',
      feature: 'SUGGESTION',
      general: 'GENERAL',
      other: 'COMPLAINT',
    }

    const feedback = await prisma.feedback.create({
      data: {
        type: (typeMapping[type] || 'GENERAL') as FeedbackType,
        subject,
        message,
        email: isAuthenticated ? null : email,
        name: isAuthenticated ? null : name,
        userId: isAuthenticated ? user.id : null,
        userAgent: getHeader(event, 'user-agent'),
        url,
      },
      include: {
        user: isAuthenticated
          ? {
              select: { id: true, pseudo: true, email: true },
            }
          : false,
      },
    })

    return createSuccessResponse(
      { feedbackId: feedback.id },
      'Votre feedback a été envoyé avec succès. Merci pour votre contribution !'
    )
  },
  { operationName: 'SubmitFeedback' }
)
