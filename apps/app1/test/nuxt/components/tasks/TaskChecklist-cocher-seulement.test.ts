import { mountSuspended, registerEndpoint } from '@nuxt/test-utils/runtime'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import TaskChecklist from '../../../../../../layers/tasks/app/components/tasks/TaskChecklist.vue'

let recus: unknown[] = []
let refuser = false
registerEndpoint('/api/editions/1/tasks/7/checklist-items/70', {
  method: 'PUT',
  handler: async (event) => {
    // `readBody` est bouchonné par la préparation des tests : il faut ici le vrai.
    const { readBody } = await vi.importActual<typeof import('h3')>('h3')
    recus.push(await readBody(event))
    if (refuser) throw Object.assign(new Error('refus'), { statusCode: 403 })
    return { success: true, data: {} }
  },
})

const monter = (droits: { canEdit: boolean; canToggle?: boolean }) =>
  mountSuspended(TaskChecklist, {
    props: {
      editionId: 1,
      taskId: 7,
      items: [{ id: 70, title: 'Louer la sono', done: false, displayOrder: 0 }],
      titre: 'Checklist',
      ...droits,
    },
  })

describe('TaskChecklist — cocher sans pouvoir modifier', () => {
  beforeEach(() => {
    recus = []
    refuser = false
  })

  it('laisse cocher, et rien d’autre : ni ajout, ni renommage, ni suppression', async () => {
    const ecran = await monter({ canEdit: false, canToggle: true })
    expect(ecran.text()).toContain('Louer la sono')
    expect(ecran.findAll('input[type="text"], input:not([type])')).toHaveLength(0)
    // Le seul bouton est la case elle-même.
    expect(ecran.findAll('button').map((b) => b.attributes('role'))).toEqual(['checkbox'])

    await ecran.find('[role="checkbox"]').trigger('click')

    await expect.poll(() => ecran.emitted('updated')).toHaveLength(1)
    expect(recus).toEqual([{ done: true }])
    expect(ecran.text()).toContain('1 / 1')
  })

  it('décoche si le serveur refuse : l’écran ne doit pas annoncer un travail non enregistré', async () => {
    refuser = true
    const ecran = await monter({ canEdit: false, canToggle: true })
    await ecran.find('[role="checkbox"]').trigger('click')
    await expect.poll(() => recus.length).toBe(1)
    await expect.poll(() => ecran.text()).toContain('0 / 1')
    expect(ecran.emitted('updated')).toBeUndefined()
  })

  it('reste en lecture seule sans aucun droit, et complet pour qui gère', async () => {
    const lecteur = await monter({ canEdit: false })
    expect(lecteur.find('[role="checkbox"]').attributes('disabled')).toBeDefined()

    const gestion = await monter({ canEdit: true })
    // Cocher, renommer, supprimer, ajouter.
    expect(gestion.findAll('button')).toHaveLength(4)
  })
})
