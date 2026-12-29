import { spawnSync } from 'node:child_process'

import { expect, test } from '@playwright/test'

import type { Browser, Page } from '@playwright/test'

/**
 * Le parcours d'un organisateur dans Flowvent, de l'inscription à la page publique : inscription,
 * création d'un événement, invitation d'une personne, activation de son compte, publication.
 *
 * Il fige l'existant : un écart dit que le comportement a changé, pas forcément qu'il est faux.
 * Joué contre l'image de production (`scripts/flowvent-jetable.sh`).
 */
const CONTENEUR = 'flowvent-parcours-app'
const MOT_DE_PASSE = 'Parcours-2027!'
const suffixe = Date.now().toString(36)
const proprietaire = `olive-${suffixe}@example.com`
const invitee = `camille-${suffixe}@example.com`
const NOM = `Festival du parcours ${suffixe}`

/** Ce que l'application a écrit de faux pendant le parcours : erreurs de page, réponses 5xx, signalements. */
const anomalies: string[] = []

async function nouvellePage(browser: Browser): Promise<Page> {
  const page = await (await browser.newContext()).newPage()
  // La politique de contenu ne bloque rien, elle signale : un signalement compte comme une anomalie.
  await page.addInitScript(() => {
    document.addEventListener('securitypolicyviolation', (e) => {
      console.error(
        `[politique de contenu] ${e.effectiveDirective} : ${e.blockedURI} ${e.sourceFile}:${e.lineNumber}`
      )
    })
  })
  page.on('pageerror', (e) => anomalies.push(`${page.url()} : ${e.message}`))
  page.on('console', (m) => {
    // Un refus attendu (404 d'une page fermée) s'écrit aussi en console : la réponse est jugée plus bas.
    if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) {
      anomalies.push(`${page.url()} : ${m.text()}`)
    }
  })
  page.on('response', (r) => {
    if (r.status() >= 500) anomalies.push(`${r.status()} ${r.request().method()} ${r.url()}`)
  })
  return page
}

/** Ouvre une page et attend que Vue ait pris la main : un clic plus tôt serait perdu. */
async function ouvrir(page: Page, adresse: string) {
  const reponse = await page.goto(adresse)
  await page.waitForFunction(() => {
    const nuxt = (window as unknown as { useNuxtApp?: () => { isHydrating?: boolean } }).useNuxtApp
    return !!nuxt && nuxt().isHydrating === false
  })
  return reponse
}

/** Le dernier courriel simulé pour cette adresse, dont on extrait un code ou un lien. */
async function dansLeCourriel(adresse: string, motif: RegExp): Promise<string> {
  let trouve = ''
  await expect(() => {
    const { stdout, stderr } = spawnSync('docker', ['logs', CONTENEUR], { encoding: 'utf8' })
    const journal = `${stdout}${stderr}`
    const debut = journal.lastIndexOf(`to: '${adresse}'`)
    expect(debut, `aucun courriel pour ${adresse}`).toBeGreaterThan(-1)
    trouve = motif.exec(journal.slice(debut))?.[1] ?? ''
    expect(trouve, `rien ne correspond à ${motif}`).not.toBe('')
  }).toPass({ timeout: 15_000 })
  return trouve
}

/** Un appel d'API avec la session de la page : ce qu'un bouton absent n'empêche pas d'essayer. */
const statutDe = (
  page: Page,
  methode: 'GET' | 'POST' | 'PUT' | 'DELETE',
  url: string,
  corps?: object
) =>
  page.evaluate(
    async ([methode, url, corps]) =>
      (
        await fetch(url as string, {
          method: methode as string,
          ...(corps
            ? { body: JSON.stringify(corps), headers: { 'content-type': 'application/json' } }
            : {}),
        })
      ).status,
    [methode, url, corps] as const
  )

test('de l’inscription à la page publique', async ({ browser }) => {
  const olive = await nouvellePage(browser)
  let adresseEvenement = ''

  await test.step('inscription, avec le code reçu par courriel', async () => {
    await ouvrir(olive, '/login')
    await olive.getByLabel('E-mail').fill(proprietaire)
    await olive.getByRole('button', { name: /confirmer/i }).click()
    await olive.getByTestId('confirm-email-access').click()
    await olive.getByTestId('confirm-personal-account').click()
    await olive.getByPlaceholder("Votre nom d'utilisateur unique").fill(`olive-${suffixe}`)
    await olive.getByLabel('Mot de passe', { exact: true }).fill(MOT_DE_PASSE)
    await olive.getByLabel('Confirmer le mot de passe', { exact: true }).fill(MOT_DE_PASSE)
    await olive.getByRole('button', { name: 'Créer mon compte' }).click()
    await olive.waitForURL(/verify-email/)
    const code = await dansLeCourriel(proprietaire, /code de vérification est : (\d{6})/)
    await olive.getByRole('textbox').first().click()
    await olive.keyboard.type(code)
    await olive.getByRole('button', { name: 'Vérifier le code' }).click()
    await olive.waitForURL(/\/dashboard/)
  })

  await test.step('création d’un événement', async () => {
    await ouvrir(olive, '/events/new')
    await olive.getByLabel("Nom de l'événement").fill(NOM)
    await olive.getByLabel('Lieu', { exact: true }).fill('Salle des fêtes')
    await olive.getByLabel('Début').fill('2027-07-09T18:00')
    await olive.getByLabel('Fin').fill('2027-07-11T16:00')
    await olive.getByRole('button', { name: "Créer l'événement" }).click()
    await olive.waitForURL(/\/events\/(?!new)[^/]+$/)
    adresseEvenement = new URL(olive.url()).pathname
    await expect(olive.getByRole('heading', { name: NOM })).toBeVisible()
  })

  await test.step('la formule gratuite s’arrête à un événement, et le dit d’avance', async () => {
    await ouvrir(olive, '/events/new')
    await expect(olive.getByText("Vous ne pouvez pas créer d'événement de plus")).toBeVisible()
    await expect(olive.getByRole('button', { name: "Créer l'événement" })).toHaveCount(0)
    // Le serveur le refuse aussi, quoi que montre l'écran.
    expect(await statutDe(olive, 'POST', '/api/events', { name: 'De trop' })).toBe(402)
  })

  const visiteur = await nouvellePage(browser)
  await test.step('un visiteur ne voit pas l’événement non publié', async () => {
    const reponse = await visiteur.goto(adresseEvenement)
    expect(reponse?.status()).toBe(404)
    await expect(visiteur.getByText(NOM)).toHaveCount(0)
  })

  await test.step('invitation d’une organisatrice, pour les bénévoles seulement', async () => {
    await ouvrir(olive, `${adresseEvenement}/gestion/organisateurs`)
    await olive.getByLabel('Adresse e-mail ou pseudo').fill(invitee)
    await olive.getByRole('button', { name: 'Ajouter', exact: true }).click()
    await olive.getByLabel('Prénom', { exact: true }).fill('Camille')
    await olive.getByLabel('Nom', { exact: true }).fill('Martin')
    const [reponse] = await Promise.all([
      olive.waitForResponse(
        (r) => r.url().endsWith('/organizers') && r.request().method() === 'POST' && r.ok()
      ),
      olive.getByRole('button', { name: 'Inviter', exact: true }).click(),
    ])
    // Le lien ouvre le compte de Camille : il part à elle seule.
    expect(await reponse.text()).not.toMatch(/invitation\?token|[a-f0-9]{64}/)
    await expect(olive.getByText('Invitation envoyée', { exact: true })).toBeVisible()
    await expect(olive.getByText('Invitation en attente')).toBeVisible()
  })

  const camille = await nouvellePage(browser)
  await test.step('elle active son compte et retrouve l’événement', async () => {
    const lien = await dansLeCourriel(invitee, /(\/auth\/invitation\?token=[a-f0-9]{64})/)
    await ouvrir(camille, lien)
    await camille.getByLabel('Nouveau mot de passe', { exact: true }).fill(MOT_DE_PASSE)
    await camille
      .getByLabel('Confirmer le nouveau mot de passe', { exact: true })
      .fill(MOT_DE_PASSE)
    await camille.getByRole('button', { name: 'Activer mon compte' }).click()
    await expect(camille.getByText('Compte activé').first()).toBeVisible()
    await ouvrir(camille, '/dashboard')
    await expect(camille.getByText(NOM).first()).toBeVisible()
    await ouvrir(camille, `${adresseEvenement}/gestion/volunteers/applications`)
    await expect(camille).toHaveURL(/volunteers\/applications/)
  })

  await test.step('elle ne peut rien faire hors de ses droits', async () => {
    const api = `/api${adresseEvenement}`
    expect(await statutDe(camille, 'GET', `${api}/organizers`)).toBe(200)
    const fiche = {
      name: NOM,
      description: null,
      location: 'Salle des fêtes',
      timezone: 'Europe/Paris',
      debut: '2027-07-09T18:00',
      fin: '2027-07-11T16:00',
    }
    expect(await statutDe(camille, 'PUT', api, fiche)).toBe(403)
    // Témoin : la même écriture passe pour la propriétaire. Le refus vient donc des droits.
    expect(await statutDe(olive, 'PUT', api, fiche)).toBe(200)
    // Le même envoi, avec la session de la propriétaire, mais demandé par un autre site.
    for (const site of ['cross-site', 'same-site']) {
      const refus = await olive.request.put(api, {
        data: fiche,
        headers: { 'sec-fetch-site': site },
      })
      expect(refus.status()).toBe(403)
      expect(await refus.text()).toContain('autre site')
    }
    expect(await statutDe(camille, 'DELETE', api, { confirmation: NOM })).toBe(403)
  })

  await test.step('publication, puis visite sans compte', async () => {
    await ouvrir(olive, `${adresseEvenement}/gestion/evenement`)
    await olive.getByRole('switch', { name: 'Fermée' }).click()
    await Promise.all([
      olive.waitForResponse((r) => r.request().method() === 'PUT' && r.ok()),
      olive.getByRole('button', { name: /enregistrer/i }).click(),
    ])
    const reponse = await ouvrir(visiteur, adresseEvenement)
    expect(reponse?.status()).toBe(200)
    await expect(visiteur.getByRole('heading', { name: NOM })).toBeVisible()
    await expect(visiteur.getByText('Salle des fêtes')).toBeVisible()
    await expect(visiteur.getByRole('link', { name: "Gérer l'événement" })).toHaveCount(0)
    expect(reponse?.headers()['x-robots-tag']).toBe('noindex, nofollow')
  })

  await test.step('les moteurs de recherche, seulement si elle les autorise', async () => {
    await ouvrir(olive, `${adresseEvenement}/gestion/evenement`)
    await olive.getByRole('switch', { name: 'Autoriser les moteurs de recherche' }).click()
    await Promise.all([
      olive.waitForResponse((r) => r.request().method() === 'PUT' && r.ok()),
      olive.getByRole('button', { name: /enregistrer/i }).click(),
    ])
    const reponse = await ouvrir(visiteur, adresseEvenement)
    expect(reponse?.headers()['x-robots-tag']).toBeUndefined()
    await expect(visiteur.locator('meta[name="robots"]')).toHaveAttribute(
      'content',
      'index, follow'
    )
  })

  await test.step('connexion avec le mot de passe choisi à l’invitation', async () => {
    const autreAppareil = await nouvellePage(browser)
    await ouvrir(autreAppareil, '/login')
    await autreAppareil.getByLabel('E-mail').fill(invitee)
    await autreAppareil.getByRole('button', { name: /confirmer/i }).click()
    await autreAppareil.locator('input[type="password"]').fill(MOT_DE_PASSE)
    await autreAppareil.locator('input[type="password"]').press('Enter')
    await autreAppareil.waitForURL((url) => !url.pathname.startsWith('/login'))
    await ouvrir(autreAppareil, '/dashboard')
    await expect(autreAppareil.getByText(NOM).first()).toBeVisible()
  })

  await test.step('elle quitte l’événement d’elle-même, et la propriétaire en est prévenue', async () => {
    // La propriétaire n'a pas ce bouton : elle ne peut pas laisser l'événement sans personne.
    await ouvrir(olive, `${adresseEvenement}/gestion/organisateurs`)
    await expect(olive.getByText('Propriétaire · tous les droits')).toBeVisible()
    await expect(olive.getByRole('button', { name: "Quitter l'événement" })).toHaveCount(0)

    await ouvrir(camille, `${adresseEvenement}/gestion/organisateurs`)
    await camille.getByRole('button', { name: "Quitter l'événement" }).click()
    await camille.getByRole('dialog').getByRole('button', { name: 'Quitter', exact: true }).click()
    await camille.waitForURL(/\/dashboard/)
    await expect(camille.getByText('Aucun événement pour le moment')).toBeVisible()
    expect(await statutDe(camille, 'GET', `/api${adresseEvenement}/organizers`)).toBe(404)

    await ouvrir(olive, `${adresseEvenement}/gestion/organisateurs`)
    await expect(olive.getByText("Aucun co-organisateur pour l'instant.")).toBeVisible()
    const notifications = await olive.request.get('/api/notifications')
    expect(await notifications.text()).toContain('a quitté')
  })

  expect(anomalies, 'erreurs de page ou réponses 5xx pendant le parcours').toEqual([])
})
