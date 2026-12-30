import { mountSuspended, registerEndpoint } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'

import TarifsARattacher from '../../../../../../layers/ticketing/app/components/ticketing/TarifsARattacher.vue'

const tarif = (id: number, name: string, price: number, helloAssoTierId: number | null) =>
  ({
    id,
    name,
    price,
    helloAssoTierId,
    minAmount: null,
    maxAmount: null,
    soldCount: 0,
  }) as any

const bouton = (texte: RegExp) =>
  [...document.body.querySelectorAll('button')].find((b) => texte.test(b.textContent ?? ''))

describe('TarifsARattacher', () => {
  afterEach(() => {
    document.body.innerHTML = ''
  })

  it('ne montre rien quand aucun tarif n’est en double', async () => {
    const ecran = await mountSuspended(TarifsARattacher, {
      props: { editionId: 42, tiers: [tarif(1, 'Pass', 2500, null)] },
    })
    expect(ecran.text()).toBe('')
  })

  it('coche d’avance les prix égaux seulement, et n’envoie que les paires cochées', async () => {
    // `readBody` est bouchonné par la préparation des tests : il faut ici le vrai.
    const { readBody } = await vi.importActual<typeof import('h3')>('h3')
    let envoye: any = null
    registerEndpoint('/api/editions/42/ticketing/tiers/rattacher', {
      method: 'POST',
      handler: async (event) => {
        envoye = await readBody(event)
        return { success: true, data: { rattaches: 1 } }
      },
    })
    const ecran = await mountSuspended(TarifsARattacher, {
      attachTo: document.body,
      props: {
        editionId: 42,
        tiers: [
          tarif(1, 'Pass', 2500, null),
          tarif(2, 'Pass', 2500, 10),
          tarif(3, 'Repas', 800, null),
          tarif(4, 'Repas', 900, 11),
        ],
      },
    })

    await ecran.find('button').trigger('click')
    await flushPromises()
    const cases = [...document.body.querySelectorAll('[role="checkbox"]')]
    expect(cases.map((c) => c.getAttribute('aria-checked'))).toEqual(['true', 'false'])

    bouton(/attach\.confirm|^\s*Rattacher\s*$/)!.click()
    await expect.poll(() => ecran.emitted('rattaches')).toHaveLength(1)
    expect(envoye).toEqual({ paires: [{ manuelId: 1, importeId: 2 }] })
  })
})
