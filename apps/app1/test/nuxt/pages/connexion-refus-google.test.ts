import { mountSuspended } from '@nuxt/test-utils/runtime'
import { describe, expect, it } from 'vitest'

import PageConnexion from '../../../../../layers/auth/app/pages/login/index.vue'

const ENCART = '[data-testid="refus-google"]'

/** SEC-8 — la route /auth/google renvoie ici quand l'adresse n'est pas vérifiée : on dit pourquoi. */
describe('page de connexion après un refus de Google', () => {
  it('explique le refus et laisse continuer par adresse email', async () => {
    const page = await mountSuspended(PageConnexion, {
      route: '/login?erreur=google-adresse-non-verifiee',
    })

    expect(page.find(ENCART).exists()).toBe(true)
    expect(page.find('input[type="email"]').exists()).toBe(true)
  })

  it('ne montre rien sans refus', async () => {
    const page = await mountSuspended(PageConnexion, { route: '/login' })

    expect(page.find(ENCART).exists()).toBe(false)
  })
})
