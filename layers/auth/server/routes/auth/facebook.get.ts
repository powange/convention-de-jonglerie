import { randomBytes } from 'node:crypto'

import { sendRedirect, getQuery, setCookie, getCookie, getRequestURL, createError } from 'h3'
import { $fetch } from 'ofetch'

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
  const clientId = process.env.NUXT_OAUTH_FACEBOOK_CLIENT_ID
  const clientSecret = process.env.NUXT_OAUTH_FACEBOOK_CLIENT_SECRET
  if (!clientId || !clientSecret) {
    console.error(
      'Facebook OAuth non configuré: définir NUXT_OAUTH_FACEBOOK_CLIENT_ID et NUXT_OAUTH_FACEBOOK_CLIENT_SECRET'
    )
    return sendRedirect(event, '/login')
  }

  const url = getRequestURL(event)
  const redirectUri = process.env.NUXT_OAUTH_FACEBOOK_REDIRECT_URL || `${url.origin}/auth/facebook`
  const query = getQuery(event) as Record<string, string | undefined>

  // Étape 1: Rediriger vers Facebook si absence de code
  if (!query.code) {
    // Token OAuth state cryptographiquement sûr (protection CSRF OAuth)
    const state = randomBytes(32).toString('hex')
    // Conserver un état court (10 min)
    setCookie(event, 'oauth_state_fb', state, {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      path: '/',
      maxAge: 600,
    })

    // Conserver le paramètre returnTo dans un cookie séparé
    const returnTo = query.returnTo as string
    if (returnTo) {
      setCookie(event, 'oauth_returnTo_fb', returnTo, {
        httpOnly: true,
        sameSite: 'lax',
        secure: process.env.NODE_ENV === 'production',
        path: '/',
        maxAge: 600,
      })
    }

    const authUrl = new URL('https://www.facebook.com/v25.0/dialog/oauth')
    authUrl.searchParams.set('client_id', clientId)
    authUrl.searchParams.set('redirect_uri', redirectUri)
    authUrl.searchParams.set('response_type', 'code')
    authUrl.searchParams.set('scope', 'email,public_profile')
    authUrl.searchParams.set('state', state)

    return sendRedirect(event, authUrl.toString())
  }

  // Étape 2: Retour Facebook: valider l'état
  const sentState = query.state
  const cookieState = getCookie(event, 'oauth_state_fb')
  if (!sentState || !cookieState || sentState !== cookieState) {
    throw createError({ status: 400, message: 'Invalid OAuth state' })
  }

  // Échanger le code contre un access_token
  const tokenEndpoint = 'https://graph.facebook.com/v25.0/oauth/access_token'
  const tokenParams = new URLSearchParams()
  tokenParams.set('client_id', clientId)
  tokenParams.set('client_secret', clientSecret)
  tokenParams.set('code', String(query.code))
  tokenParams.set('redirect_uri', redirectUri)

  const tokenRes = await $fetch<any>(`${tokenEndpoint}?${tokenParams.toString()}`, {
    method: 'GET',
  })

  const accessToken = tokenRes.access_token as string | undefined
  if (!accessToken) {
    console.error('Facebook OAuth: access_token manquant', tokenRes)
    return sendRedirect(event, '/login')
  }

  // Récupérer le profil utilisateur
  const fields = ['id', 'name', 'first_name', 'last_name', 'email', 'picture.type(large)'].join(',')
  const userInfo = await $fetch<any>(
    `https://graph.facebook.com/me?fields=${encodeURIComponent(fields)}&access_token=${encodeURIComponent(accessToken)}`
  )

  /*
   * `id` est l'identifiant STABLE du compte Facebook. Il était déjà demandé dans `fields`
   * ci-dessus, et on le jetait. C'est lui, et non l'adresse, qui identifie un compte.
   */
  const providerId = userInfo?.id as string | undefined
  const email = userInfo?.email as string | undefined
  const name = (userInfo?.name as string | undefined) || ''
  const givenName = (userInfo?.first_name as string | undefined) || ''
  const familyName = (userInfo?.last_name as string | undefined) || ''
  const picture = (userInfo?.picture?.data?.url as string | undefined) || ''

  /*
   * ⚠️ L'IDENTIFIANT DE FOURNISSEUR D'ABORD, L'ADRESSE EN SECOURS.
   *
   * La recherche se faisait uniquement par adresse, et l'adresse change. Un utilisateur qui
   * modifiait la sienne obtenait au bouton suivant un compte NEUF, sans ses billets, ses
   * candidatures ni ses conventions. En silence, sans erreur affichée.
   *
   * 📍 ET CETTE RECHERCHE PASSE AVANT LA GARDE SUR L'ADRESSE, délibérément. Facebook peut ne
   * PAS renvoyer d'adresse — selon les permissions accordées, et cela se produit. On refusait
   * alors la connexion d'un utilisateur parfaitement connu. Un identifiant déjà enregistré suffit
   * désormais à le reconnaître : l'adresse ne redevient indispensable que pour CRÉER un compte,
   * puisqu'on ne sait pas en fabriquer un sans elle.
   */
  let dbUser = providerId
    ? await prisma.user.findUnique({ where: { facebookId: providerId } })
    : null

  if (!dbUser) {
    /*
     * ⚠️ TOUT CE QUI A BESOIN D'UNE ADRESSE EST IMBRIQUÉ ICI, et c'est ce qui rend le typage
     * juste : `email` y est forcément une chaîne, et `dbUser` est forcément renseigné à la
     * sortie — toute branche rend la main ou l'affecte. Deux gardes séparées laissaient `email`
     * en `string | undefined` et `dbUser` en possiblement nul.
     */
    if (!email) {
      console.error(
        'Facebook OAuth: email indisponible dans userinfo (permission email manquante ?)'
      )
      return sendRedirect(event, '/login')
    }

    // Pas de contrôle « adresse vérifiée » comme pour Google : l'API de Facebook ne rend aucun
    // indicateur, et n'envoie pas d'adresse du tout quand elle n'en a pas de valide.
    dbUser = await prisma.user.findUnique({ where: { email } })

    // Créer l'utilisateur si inexistant
    if (!dbUser) {
      const [prenomRaw, ...rest] = name.trim().split(/\s+/)
      const prenom = (givenName || prenomRaw || email.split('@')[0]).trim()
      const nom = (familyName || rest.join(' ') || 'Facebook').trim()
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
          authProvider: 'facebook',
          ...(providerId ? { facebookId: providerId } : {}),
          isEmailVerified: true,
          ...(picture ? { profilePicture: picture } : {}),
        },
      })
    }
  }

  // Mettre à jour la photo de profil si elle est vide et que Facebook fournit une image
  if (dbUser && !dbUser.profilePicture && picture) {
    try {
      dbUser = await prisma.user.update({
        where: { id: dbUser.id },
        data: { profilePicture: picture },
      })
    } catch (e) {
      console.warn('Impossible de mettre à jour la photo de profil depuis Facebook:', e)
    }
  }

  // Mettre à jour la date de dernière connexion et le authProvider si nécessaire
  const updateData: { lastLoginAt: Date; authProvider?: string; facebookId?: string } = {
    lastLoginAt: new Date(),
  }

  /*
   * Le rattrapage des comptes d'avant ce lot, et il se fait TOUT SEUL. Même raisonnement que pour
   * Google, `=== null` compris : si le compte porte déjà un autre identifiant, l'écraser volerait
   * le lien du premier.
   */
  if (providerId && dbUser.facebookId === null) {
    updateData.facebookId = providerId
  }

  // Si l'utilisateur a été créé manuellement (authProvider = MANUAL),
  // on met à jour son authProvider vers 'facebook' lors de sa première connexion
  if (dbUser.authProvider === 'MANUAL') {
    updateData.authProvider = 'facebook'
  }

  await prisma.user.update({
    where: { id: dbUser.id },
    data: updateData,
  })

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
  const returnTo = getCookie(event, 'oauth_returnTo_fb')
  if (returnTo) {
    setCookie(event, 'oauth_returnTo_fb', '', { maxAge: 0 }) // Supprimer le cookie
  }

  // Valider returnTo : chemin relatif interne uniquement (protection Open Redirect)
  const finalRedirect = sanitizeReturnTo(returnTo)
  return sendRedirect(event, finalRedirect)
})
