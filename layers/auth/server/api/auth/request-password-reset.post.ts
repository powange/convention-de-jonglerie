import { randomBytes } from 'node:crypto'

import { z } from 'zod'

import { nomDeSalutation } from '#auth/server/utils/nom-de-salutation'
import { wrapApiHandler } from '#server/utils/api-helpers'
import { createFutureDate, TOKEN_DURATIONS } from '#server/utils/date-utils'
import {
  generatePasswordResetEmailHtml,
  getSiteUrl,
  NOM_DU_SITE,
  sendEmail,
  SIGNATURE_COURRIEL,
} from '#server/utils/emailService'
import { passwordResetRateLimiter } from '#server/utils/rate-limiter'

const requestPasswordResetSchema = z.object({
  email: z.string().email(),
})

export default wrapApiHandler(
  async (event) => {
    // Rate limiting IP-based : protection spam d'emails de reset
    await passwordResetRateLimiter(event)

    const body = await readBody(event)
    const { email } = requestPasswordResetSchema.parse(body)

    // Message générique pour ne pas révéler si l'email existe
    const genericMessage =
      'Si un compte existe avec cet email, vous recevrez un lien de réinitialisation dans quelques minutes.'

    // Vérifier si l'utilisateur existe (findUnique retourne null si non trouvé)
    const user = await prisma.user.findUnique({
      where: { email },
    })

    if (!user) {
      // Retourner le même message pour ne pas révéler l'existence du compte
      return createSuccessResponse(null, genericMessage)
    }

    // Générer un token unique
    const token = randomBytes(32).toString('hex')

    // Créer le token de réinitialisation (expire dans 1 heure)
    await prisma.passwordResetToken.create({
      data: {
        token,
        userId: user.id,
        expiresAt: createFutureDate(TOKEN_DURATIONS.PASSWORD_RESET),
      },
    })

    // Créer le lien de réinitialisation. ⚠️ Sur l'adresse CONFIGURÉE du site, jamais sur l'hôte de
    // la requête : le visiteur le choisit, et ce lien porte un jeton qui ouvre le compte.
    const resetLink = `${getSiteUrl()}/auth/reset-password?token=${token}`

    // Envoyer l'email
    const salutation = nomDeSalutation(user)
    const emailHtml = await generatePasswordResetEmailHtml(resetLink, salutation)
    await sendEmail({
      to: user.email,
      subject: `Réinitialisation de votre mot de passe - ${NOM_DU_SITE}`,
      html: emailHtml,
      text: `Bonjour ${salutation},\n\nVous avez demandé la réinitialisation de votre mot de passe.\n\nCliquez sur ce lien pour réinitialiser votre mot de passe : ${resetLink}\n\nCe lien est valide pendant 1 heure.\n\nSi vous n'avez pas demandé cette réinitialisation, ignorez cet email.\n\n${SIGNATURE_COURRIEL}`,
    })

    return createSuccessResponse(null, genericMessage)
  },
  { operationName: 'RequestPasswordReset' }
)
