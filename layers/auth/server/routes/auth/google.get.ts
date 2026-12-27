import { randomBytes } from 'node:crypto'

import { sendRedirect, getQuery, setCookie, getCookie, getRequestURL, createError } from 'h3'
import { $fetch } from 'ofetch'

import {
  activationParFournisseur,
  adresseAttestee,
} from '#auth/server/utils/activation-par-fournisseur'
import { utilisateurDeSession } from '#auth/shared/utils/utilisateur-de-session'
import { getEmailHash } from '#server/utils/email-hash'
import { sanitizeReturnTo } from '#server/utils/safe-redirect'
import { ouvrirSession } from '#server/utils/session-helpers'

function slugifyPseudo(base: string) {
  const clean =
    base
      .toLowerCase()
      .replace(/[^a-z0-9_-]/g, '')
      .slice(0, 30) || 'user'
  return clean
}

async function uniquePseudo(base: string) {
  const pseudo = slugifyPseudo(base)
  let i = 0
  while (true) {
    const candidate = i === 0 ? pseudo : `${pseudo}${i}`
    const exists = await prisma.user.findUnique({ where: { pseudo: candidate } })
    if (!exists) return candidate
    i++
  }
}

export default defineEventHandler(async (event) => {
  const clientId = process.env.NUXT_OAUTH_GOOGLE_CLIENT_ID
  const clientSecret = process.env.NUXT_OAUTH_GOOGLE_CLIENT_SECRET
  if (!clientId || !clientSecret) {
    console.error(
      'Google OAuth non configuré: définir NUXT_OAUTH_GOOGLE_CLIENT_ID et NUXT_OAUTH_GOOGLE_CLIENT_SECRET'
    )
    return sendRedirect(event, '/login')
  }

  const url = getRequestURL(event)
  const redirectUri = process.env.NUXT_OAUTH_GOOGLE_REDIRECT_URL || `${url.origin}/auth/google`
  const query = getQuery(event) as Record<string, string | undefined>

  // Étape 1: Rediriger vers Google si absence de code
  if (!query.code) {
    // Token OAuth state cryptographiquement sûr (protection CSRF OAuth)
    const state = randomBytes(32).toString('hex')
    // Conserver un état court (10 min)
    setCookie(event, 'oauth_state', state, {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      path: '/',
      maxAge: 600,
    })

    // Conserver le paramètre returnTo dans un cookie séparé
    const returnTo = query.returnTo as string
    if (returnTo) {
      setCookie(event, 'oauth_returnTo', returnTo, {
        httpOnly: true,
        sameSite: 'lax',
        secure: process.env.NODE_ENV === 'production',
        path: '/',
        maxAge: 600,
      })
    }

    const authUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth')
    authUrl.searchParams.set('client_id', clientId)
    authUrl.searchParams.set('redirect_uri', redirectUri)
    authUrl.searchParams.set('response_type', 'code')
    authUrl.searchParams.set('scope', 'openid email profile')
    authUrl.searchParams.set('prompt', 'select_account')
    authUrl.searchParams.set('access_type', 'offline')
    authUrl.searchParams.set('include_granted_scopes', 'true')
    authUrl.searchParams.set('state', state)

    return sendRedirect(event, authUrl.toString())
  }

  // Étape 2: Retour Google: valider l'état
  const sentState = query.state
  const cookieState = getCookie(event, 'oauth_state')
  if (!sentState || !cookieState || sentState !== cookieState) {
    throw createError({ status: 400, message: 'Invalid OAuth state' })
  }

  // Échanger le code contre des jetons
  const tokenEndpoint = 'https://oauth2.googleapis.com/token'
  const form = new URLSearchParams()
  form.set('client_id', clientId)
  form.set('client_secret', clientSecret)
  form.set('code', String(query.code))
  form.set('grant_type', 'authorization_code')
  form.set('redirect_uri', redirectUri)

  const tokenRes = await $fetch<any>(tokenEndpoint, {
    method: 'POST',
    body: form,
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
  })

  const accessToken = tokenRes.access_token as string | undefined
  if (!accessToken) {
    console.error('Google OAuth: access_token manquant', tokenRes)
    return sendRedirect(event, '/login')
  }

  // Récupérer le profil utilisateur
  const userInfo = await $fetch<any>('https://openidconnect.googleapis.com/v1/userinfo', {
    headers: { Authorization: `Bearer ${accessToken}` },
  })

  /*
   * `sub` est l'identifiant STABLE du compte Google. Il était déjà renvoyé — le scope contient
   * `openid` — et on le jetait. C'est lui, et non l'adresse, qui identifie un compte : une
   * adresse change, `sub` non.
   */
  const providerId = userInfo?.sub as string | undefined
  const email = userInfo?.email as string | undefined
  const name = (userInfo?.name as string | undefined) || ''
  const givenName = (userInfo?.given_name as string | undefined) || ''
  const familyName = (userInfo?.family_name as string | undefined) || ''
  const picture = (userInfo?.picture as string | undefined) || ''
  if (!email) {
    console.error('Google OAuth: email manquant dans userinfo')
    return sendRedirect(event, '/login')
  }

  /*
   * ⚠️ L'IDENTIFIANT DE FOURNISSEUR D'ABORD, L'ADRESSE EN SECOURS.
   *
   * La recherche se faisait uniquement par adresse, et l'adresse change. Un utilisateur qui
   * modifiait la sienne — ici ou chez Google — obtenait au bouton suivant un compte NEUF, sans
   * ses billets, ses candidatures ni ses conventions. En silence, sans erreur affichée.
   *
   * 📍 L'ordre compte, et pas seulement pour le cas nominal. Si l'adresse `b@x` appartient
   * désormais à un AUTRE compte Google, chercher par `sub` d'abord rend le bon compte ; chercher
   * par adresse d'abord rendrait celui de quelqu'un d'autre.
   *
   * La recherche par adresse reste indispensable : elle rattrape les comptes créés avant ce lot,
   * qui n'ont pas encore d'identifiant enregistré.
   */
  let dbUser = providerId ? await prisma.user.findUnique({ where: { googleId: providerId } }) : null
  if (!dbUser) {
    /*
     * ⚠️ PASSÉ CE POINT, L'ADRESSE SEULE DÉSIGNE LE COMPTE, à rattacher ou à créer : il faut que
     * Google la déclare vérifiée, sans quoi elle peut être celle de quelqu'un d'autre. Un compte
     * déjà lié n'est pas concerné, son identifiant fait foi.
     */
    if (!adresseAttestee(userInfo?.email_verified)) {
      const destination = sanitizeReturnTo(getCookie(event, 'oauth_returnTo'), '')
      setCookie(event, 'oauth_returnTo', '', { maxAge: 0 })
      const connexion = new URL('/login', url.origin)
      connexion.searchParams.set('erreur', 'google-adresse-non-verifiee')
      if (destination) connexion.searchParams.set('returnTo', destination)
      return sendRedirect(event, `${connexion.pathname}${connexion.search}`)
    }

    dbUser = await prisma.user.findUnique({ where: { email } })
  }

  // Variable pour savoir si c'est une nouvelle inscription
  let isNewUser = false

  // Créer l'utilisateur si inexistant
  if (!dbUser) {
    isNewUser = true
    const [prenomRaw, ...rest] = name.trim().split(/\s+/)
    const prenom = (givenName || prenomRaw || email.split('@')[0]).trim()
    const nom = (familyName || rest.join(' ') || 'Google').trim()
    // `split` rend `string | undefined` pour TypeScript, et `uniquePseudo` attend une chaîne.
    // Une adresse a toujours une partie locale ; le repli sur l'adresse entière dit la même
    // chose qu'un `!`, sans affirmer au compilateur ce qu'il ne peut pas vérifier.
    const basePseudo = email.split('@')[0] ?? email
    const pseudo = await uniquePseudo(basePseudo)

    dbUser = await prisma.user.create({
      data: {
        email,
        emailHash: getEmailHash(email),
        pseudo,
        nom,
        prenom,
        password: null, // Pas de mot de passe pour les utilisateurs OAuth
        authProvider: 'google',
        ...(providerId ? { googleId: providerId } : {}),
        isEmailVerified: true,
        ...(picture ? { profilePicture: picture } : {}),
      },
    })
  }

  // Mettre à jour la photo de profil si elle est vide et que Google fournit une image
  if (dbUser && !dbUser.profilePicture && picture) {
    try {
      dbUser = await prisma.user.update({
        where: { id: dbUser.id },
        data: { profilePicture: picture },
      })
    } catch (e) {
      console.warn('Impossible de mettre à jour la photo de profil depuis Google:', e)
    }
  }

  // Mettre à jour la date de dernière connexion et le authProvider si nécessaire
  const updateData: { lastLoginAt: Date; authProvider?: string; googleId?: string } = {
    lastLoginAt: new Date(),
  }

  /*
   * Le rattrapage des comptes d'avant ce lot, et il se fait TOUT SEUL : le compte retrouvé par
   * adresse enregistre son identifiant ici, et la connexion suivante passe par la recherche
   * stable. Aucun script de reprise n'était possible — nous n'avons jamais eu ces valeurs.
   *
   * ⚠️ `=== null` ET NON `!== providerId` : si le compte porte DÉJÀ un autre identifiant, c'est
   * que cette adresse est passée à un second compte Google. L'écraser volerait le lien du
   * premier. On ne touche donc qu'un champ vide, et l'anomalie reste visible au lieu d'être
   * recouverte.
   */
  if (providerId && dbUser.googleId === null) {
    updateData.googleId = providerId
  }

  // Si l'utilisateur a été créé manuellement (authProvider = MANUAL),
  // on met à jour son authProvider vers 'google' lors de sa première connexion
  if (dbUser.authProvider === 'MANUAL') {
    updateData.authProvider = 'google'
  }

  // Un compte préparé par un organisateur, ou inscrit sans avoir saisi son code, dont Google
  // atteste l'adresse : il est actif. Voir le module, qui dit aussi pourquoi le mot de passe part.
  const activation = activationParFournisseur(dbUser, {
    adresse: email,
    attestee: userInfo?.email_verified,
  })

  dbUser = await prisma.user.update({
    where: { id: dbUser.id },
    data: { ...updateData, ...activation },
  })
  if (activation) {
    // Les liens d'activation encore en circulation ouvriraient un compte désormais actif.
    await prisma.passwordResetToken.deleteMany({
      where: { userId: dbUser.id },
    })
  }

  // Vérifier si l'utilisateur est en mode PWA
  const isPWA = getCookie(event, 'pwa_mode') === 'true'

  // La durée voyage désormais DANS la session : la passer à la seule écriture ne servait
  // à rien, toutes les lectures repassant par la durée par défaut. Cf. session-helpers.ts.
  await ouvrirSession(
    event,
    {
      user: utilisateurDeSession(dbUser),
    },
    { seSouvenirDeMoi: isPWA, sessionVersion: dbUser.sessionVersion }
  )

  // Nettoyer le cookie PWA
  if (isPWA) {
    setCookie(event, 'pwa_mode', '', { maxAge: 0 })
  }

  // Récupérer le returnTo depuis le cookie et nettoyer le cookie
  const returnTo = getCookie(event, 'oauth_returnTo')
  if (returnTo) {
    setCookie(event, 'oauth_returnTo', '', { maxAge: 0 }) // Supprimer le cookie
  }

  // Si c'est un nouvel utilisateur, rediriger vers la page de complétion du profil
  if (isNewUser) {
    // Stocker la destination finale dans un cookie pour y retourner après la complétion
    if (returnTo) {
      setCookie(event, 'profile_completion_returnTo', returnTo, {
        httpOnly: true,
        sameSite: 'lax',
        secure: process.env.NODE_ENV === 'production',
        path: '/',
        maxAge: 600,
      })
    }
    return sendRedirect(event, '/auth/complete-profile')
  }

  // Valider returnTo : chemin relatif interne uniquement (protection Open Redirect)
  const finalRedirect = sanitizeReturnTo(returnTo)
  return sendRedirect(event, finalRedirect)
})
