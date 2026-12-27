import { randomBytes } from 'node:crypto'

import { gabaritCourriel } from '../../shared/gabarit-courriel'

import type { H3Event } from 'h3'

import { createFutureDate } from '#server/utils/date-utils'
import { getEmailHash } from '#server/utils/email-hash'
import { getSiteUrl, sendEmail } from '#server/utils/emailService'
import { sanitizeEmail, sanitizeString } from '#server/utils/validation-helpers'

/** Durée de validité du lien d'invitation : sept jours, comme dans app1. */
const DUREE_INVITATION_MS = 7 * 24 * 60 * 60 * 1000

const ROLE_LABELS = { volunteer: 'bénévole', organizer: 'organisateur' } as const

interface CreatePendingUserAndInviteParams {
  email: string
  prenom: string
  nom: string
  role: keyof typeof ROLE_LABELS | string
  eventName: string
  event: H3Event
}

async function pseudoLibre(email: string): Promise<string> {
  const base =
    (email.split('@')[0] ?? 'membre')
      .toLowerCase()
      .replace(/[^a-z0-9_-]/g, '')
      .slice(0, 30) || 'membre'
  for (let i = 0; ; i++) {
    const candidat = i === 0 ? base : `${base}${i}`
    if (!(await prisma.user.findUnique({ where: { pseudo: candidat }, select: { id: true } }))) {
      return candidat
    }
  }
}

/**
 * Crée un compte en attente pour une personne ajoutée par un organisateur, et l'invite à le
 * réactiver. Contrat d'hôte du layer bénévoles (« créer un bénévole et l'ajouter »).
 *
 * Même mécanique qu'app1 : compte sans mot de passe + jeton `PasswordResetToken`, que la page
 * `/auth/invitation` du layer d'auth consomme. Le lien part par courriel, à la personne seule.
 */
export async function createPendingUserAndInvite(params: CreatePendingUserAndInviteParams) {
  const email = sanitizeEmail(params.email)
  const prenom = sanitizeString(params.prenom)!
  const nom = sanitizeString(params.nom)!

  const user = await prisma.user.create({
    data: {
      email,
      emailHash: getEmailHash(email),
      password: null,
      pseudo: await pseudoLibre(email),
      nom,
      prenom,
      authProvider: 'MANUAL',
      isEmailVerified: false,
    },
    select: {
      id: true,
      email: true,
      pseudo: true,
      prenom: true,
      nom: true,
      phone: true,
      profilePicture: true,
    },
  })

  const courrielEnvoye = await envoyerInvitation({
    userId: user.id,
    email,
    prenom,
    role: params.role,
    eventName: params.eventName,
  })
  return { user, courrielEnvoye }
}

interface Invitation {
  userId: number
  email: string
  prenom: string | null
  role: keyof typeof ROLE_LABELS | string
  eventName: string
}

/**
 * Envoie à la personne invitée un lien d'activation neuf (sept jours). `false` si le courriel n'a
 * pas pu partir.
 *
 * ⚠️ LE LIEN NE SORT PAS D'ICI, pas même vers l'organisateur qui invite : il permet de choisir le
 * mot de passe du compte. Seule la boîte aux lettres de la personne prouve que c'est bien elle.
 */
export async function envoyerInvitation(invitation: Invitation): Promise<boolean> {
  const lien = await nouveauLienInvitation(invitation.userId)
  const role = ROLE_LABELS[invitation.role as keyof typeof ROLE_LABELS] ?? invitation.role
  const { eventName } = invitation
  const salutation = invitation.prenom ? `Bonjour ${invitation.prenom}` : 'Bonjour'
  return sendEmail({
    to: invitation.email,
    subject: `Invitation ${role} — ${eventName}`,
    html: gabaritCourriel({
      siteUrl: getSiteUrl(),
      titre: `Vous êtes invité sur « ${eventName} »`,
      apercu: `Un organisateur vous a ajouté comme ${role} sur Flowvent.`,
      salutation,
      paragraphes: [
        `Un organisateur de « ${eventName} » vous a ajouté comme ${role} sur Flowvent.`,
        'Un compte a été préparé à votre nom : il ne reste qu’à choisir votre mot de passe pour l’activer.',
      ],
      bouton: { libelle: 'Activer mon compte', url: lien },
      note: 'Ce lien est valable 7 jours.',
      raison: 'Vous recevez ce courriel car un organisateur a saisi votre adresse sur Flowvent.',
    }),
    text: `${salutation}, un organisateur de ${eventName} vous a ajouté comme ${role} sur Flowvent. Activez votre compte : ${lien} (lien valable 7 jours).`,
  })
}

/**
 * Prévient le titulaire d'un compte déjà actif qu'il vient d'être ajouté à l'organisation d'un
 * événement. La notification interne ne suffit pas : il ne la verrait qu'en ouvrant Flowvent.
 */
export async function envoyerAjoutOrganisateur(ajout: {
  email: string
  prenom: string | null
  eventName: string
  eventPublicId: string
}): Promise<boolean> {
  const url = `${getSiteUrl()}/events/${ajout.eventPublicId}`
  const salutation = ajout.prenom ? `Bonjour ${ajout.prenom}` : 'Bonjour'
  return sendEmail({
    to: ajout.email,
    subject: `Vous êtes organisateur — ${ajout.eventName}`,
    html: gabaritCourriel({
      siteUrl: getSiteUrl(),
      titre: `Vous êtes organisateur de « ${ajout.eventName} »`,
      apercu: 'Un organisateur vous a ajouté à son équipe sur Flowvent.',
      salutation,
      paragraphes: [
        `Vous faites désormais partie de l'équipe d'organisation de « ${ajout.eventName} » sur Flowvent.`,
        'Connectez-vous avec votre compte habituel pour le retrouver dans votre tableau de bord.',
      ],
      bouton: { libelle: "Voir l'événement", url },
      raison:
        'Vous recevez ce courriel car un organisateur a ajouté votre compte à son événement sur Flowvent.',
    }),
    text: `${salutation}, vous êtes désormais organisateur de ${ajout.eventName} sur Flowvent : ${url}`,
  })
}

/**
 * Un lien d'activation neuf pour un compte en attente. Les précédents restent valables jusqu'à leur
 * échéance. Interne à ce fichier : voir `envoyerInvitation`.
 */
async function nouveauLienInvitation(userId: number): Promise<string> {
  const token = randomBytes(32).toString('hex')
  await prisma.passwordResetToken.create({
    data: { token, userId, expiresAt: createFutureDate(DUREE_INVITATION_MS) },
  })
  return `${getSiteUrl()}/auth/invitation?token=${token}`
}

/** Les colonnes que lit `estEnAttente`. */
export const selectionActivation = {
  password: true,
  isEmailVerified: true,
  googleId: true,
  facebookId: true,
} as const

/**
 * Un compte créé par invitation et jamais activé : ni mot de passe, ni adresse vérifiée, ni
 * connexion Google ou Facebook — qui se connecte par l'un d'eux n'a pas de mot de passe non plus,
 * mais se sert bien de son compte.
 */
export function estEnAttente(compte: {
  password: string | null
  isEmailVerified: boolean
  googleId: string | null
  facebookId: string | null
}) {
  return !compte.password && !compte.isEmailVerified && !compte.googleId && !compte.facebookId
}
