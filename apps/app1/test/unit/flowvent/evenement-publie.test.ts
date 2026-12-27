import { beforeEach, describe, expect, it, vi } from 'vitest'

import { chargerFlowvent } from './charger'

/** Dans Flowvent, publier une page montre son contenu — rien d'autre ne le fait. */
const findUnique = vi.fn()
const regle = () =>
  chargerFlowvent('server/utils/evenement-publie.ts', {
    globales: { prisma: { event: { findUnique } } },
    modules: { 'droits-evenement': { droitsSurEvenement: async () => ({ voir: true }) } },
  })
const evenement = (pagePublique: boolean, pagePublic = false, open = false, actif = true) =>
  findUnique.mockResolvedValue({
    // Le statut par défaut d'un événement tout neuf : il ne doit rien ouvrir.
    status: 'PUBLISHED',
    pagePublique,
    volunteersEnabled: actif,
    volunteerSettings: { pagePublic, open },
  })

describe('Flowvent — ce qu’un visiteur peut lire', () => {
  beforeEach(() => vi.clearAllMocks())

  it('tarifs et programme : seulement si la page de l’événement est publiée', async () => {
    evenement(false, true, true)
    expect(await regle().evenementPublie(3)).toBe(false)
    evenement(true)
    expect(await regle().evenementPublie(3)).toBe(true)
    findUnique.mockResolvedValue(null)
    expect(await regle().evenementPublie(3)).toBe(false)
  })

  it.each([
    ['rien n’est ouvert', [true, false, false, true], false],
    ['la page bénévoles est publique', [false, true, false, true], true],
    ['les candidatures sont ouvertes', [false, false, true, true], true],
    ['le module est éteint', [true, true, true, false], false],
  ] as const)('équipes, quand %s', async (_nom, [page, pagePublic, open, actif], attendu) => {
    evenement(page, pagePublic, open, actif)
    expect(await regle().benevolatPublie(3)).toBe(attendu)
  })

  it('n’ouvre rien sans réglages des bénévoles', async () => {
    findUnique.mockResolvedValue({ volunteersEnabled: true, volunteerSettings: null })
    expect(await regle().benevolatPublie(3)).toBe(false)
  })
})
