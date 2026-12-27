import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { chargerFlowvent } from './charger'

/**
 * Les fichiers et la base, dans le bon ordre — éprouvés sur un vrai dossier.
 *
 * Remplacer une image effaçait l'ancienne AVANT d'écrire la base : une écriture refusée laissait
 * un lien mort. Supprimer un événement, à l'inverse, laissait ses factures sur le disque.
 */
let racine: string
const chemin = (relatif: string) => join(racine, relatif)
const deposer = (relatif: string) => {
  mkdirSync(dirname(chemin(relatif)), { recursive: true })
  writeFileSync(chemin(relatif), relatif)
}
const present = (relatif: string) => existsSync(chemin(relatif))
const contenu = (dossier: string) => (present(dossier) ? readdirSync(chemin(dossier)).sort() : [])

let suivant = 0
let corps: Record<string, unknown>
const base = {
  user: { findFirst: vi.fn(), findUnique: vi.fn(), update: vi.fn() },
  event: { findUniqueOrThrow: vi.fn(), update: vi.fn(), delete: vi.fn() },
  show: { findMany: vi.fn() },
}
const ID = 3

const charger = (route: string) =>
  chargerFlowvent(route, {
    globales: {
      prisma: base,
      requireUserSession: async () => ({ user: { id: ID } }),
      setUserSession: async () => {},
      readBody: async () => corps,
      createSuccessResponse: (data: unknown) => ({ success: true, data }),
      getFileLocally: (nom: string, dossier: string) => join(racine, dossier, nom),
      storeFileLocally: async (f: { content: string }, _n: number, dossier: string) => {
        const nom = `nouveau${++suivant}.png`
        mkdirSync(chemin(dossier), { recursive: true })
        await writeFile(
          chemin(`${dossier}/${nom}`),
          Buffer.from(f.content.split(',')[1]!, 'base64')
        )
        return nom
      },
      deleteFile: (nom: string, dossier: string) => rm(chemin(`${dossier}/${nom}`)),
    },
    modules: {
      'utils/droits-evenement': {
        droitsSurEvenement: async () => ({ voir: true, modifier: true, supprimer: true }),
      },
      'utils/evenement-public': { idDepuisLaRoute: async () => ID },
      'utils/utilisateur-de-session': { utilisateurDeSession: (u: unknown) => u },
    },
  }).default

beforeEach(() => {
  racine = mkdtempSync(join(tmpdir(), 'flowvent-fichiers-'))
  vi.stubEnv('NUXT_FILE_STORAGE_MOUNT', racine)
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  vi.spyOn(console, 'error').mockImplementation(() => {})
  suivant = 0
  for (const modele of Object.values(base)) for (const f of Object.values(modele)) f.mockReset()
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
  rmSync(racine, { recursive: true, force: true })
})

describe('Flowvent — l’affiche et l’icône d’un événement', () => {
  const SAISIE = {
    name: 'Essai',
    description: null,
    location: null,
    timezone: 'Europe/Paris',
    debut: null,
    fin: null,
  }
  const enregistrer = charger('server/api/events/[id].put.ts')

  beforeEach(() => {
    deposer('events/3/affiche.png')
    deposer('events/3/icone.png')
    deposer('temp/events/3/depot.png')
    base.event.findUniqueOrThrow.mockResolvedValue({
      imageUrl: '/uploads/events/3/affiche.png',
      appIconUrl: '/uploads/events/3/icone.png',
      addressLine1: null,
      postalCode: null,
      city: null,
      country: null,
      latitude: null,
      longitude: null,
    })
    corps = { ...SAISIE, imageUrl: '/uploads/temp/events/3/depot.png' }
  })

  it('l’ancienne affiche est encore là au moment d’écrire la base, puis disparaît', async () => {
    base.event.update.mockImplementation(async () => {
      expect(contenu('events/3')).toEqual(['affiche.png', 'icone.png', 'nouveau1.png'])
      return { id: 3 }
    })
    await enregistrer({})
    expect(base.event.update.mock.calls[0]![0].data).toMatchObject({
      imageUrl: '/uploads/events/3/nouveau1.png',
    })
    expect(base.event.update.mock.calls[0]![0].data.appIconUrl).toBeUndefined()
    expect(contenu('events/3')).toEqual(['icone.png', 'nouveau1.png'])
    expect(contenu('temp/events/3')).toEqual([])
  })

  it.each([
    ['remplacement', '/uploads/temp/events/3/depot.png'],
    ['retrait', null],
  ])('écriture refusée (%s) : l’affiche reste, et l’on peut réessayer', async (_cas, imageUrl) => {
    corps = { ...SAISIE, imageUrl }
    base.event.update.mockRejectedValue(new Error('base coupée'))
    await expect(enregistrer({})).rejects.toThrow('base coupée')
    expect(contenu('events/3')).toEqual(['affiche.png', 'icone.png'])
    expect(contenu('temp/events/3')).toEqual(['depot.png'])
  })

  it('une icône refusée ne laisse rien de l’affiche déjà rangée', async () => {
    corps.appIconUrl = '/uploads/temp/events/3/disparue.png'
    await expect(enregistrer({})).rejects.toMatchObject({
      status: 400,
      message: expect.stringContaining('introuvable'),
    })
    expect(base.event.update).not.toHaveBeenCalled()
    expect(contenu('events/3')).toEqual(['affiche.png', 'icone.png'])
  })

  it('retire l’affiche demandée, et elle seule', async () => {
    corps = { ...SAISIE, imageUrl: null, appIconUrl: '/uploads/events/3/icone.png' }
    base.event.update.mockResolvedValue({ id: 3 })
    await enregistrer({})
    expect(base.event.update.mock.calls[0]![0].data.imageUrl).toBeNull()
    expect(contenu('events/3')).toEqual(['icone.png'])
  })

  it('refuse l’image d’un autre événement', async () => {
    deposer('events/33/autre.png')
    corps.imageUrl = '/uploads/events/33/autre.png'
    await expect(enregistrer({})).rejects.toMatchObject({
      status: 400,
      message: 'Affiche déposée invalide',
    })
    expect(present('events/33/autre.png')).toBe(true)
  })
})

describe('Flowvent — la photo de profil', () => {
  const enregistrer = charger('server/api/profile/update.put.ts')
  const IDENTITE = { pseudo: 'camille', prenom: 'Camille', nom: 'Martin' }

  beforeEach(() => {
    deposer('profiles/3/ancienne.png')
    deposer('temp/profiles/3/depot.png')
    base.user.findUnique.mockResolvedValue({ profilePicture: 'ancienne.png' })
    base.user.update.mockImplementation(async (a: { data: object }) => ({ id: 3, ...a.data }))
  })

  it('remplace l’ancienne photo après l’écriture', async () => {
    corps = { ...IDENTITE, profilePicture: '/uploads/temp/profiles/3/depot.png' }
    expect((await enregistrer({})).data.profilePicture).toBe('nouveau1.png')
    expect(contenu('profiles/3')).toEqual(['nouveau1.png'])
    expect(contenu('temp/profiles/3')).toEqual([])
  })

  it.each([['/uploads/temp/profiles/3/depot.png'], [null]])(
    'écriture refusée (%s) : la photo reste',
    async (profilePicture) => {
      corps = { ...IDENTITE, profilePicture }
      base.user.update.mockRejectedValue(new Error('base coupée'))
      await expect(enregistrer({})).rejects.toThrow('base coupée')
      expect(contenu('profiles/3')).toEqual(['ancienne.png'])
      expect(contenu('temp/profiles/3')).toEqual(['depot.png'])
    }
  )

  it('garde la photo quand rien n’est demandé, ou la même', async () => {
    for (const saisie of [{}, { profilePicture: 'ancienne.png' }]) {
      corps = { ...IDENTITE, ...saisie }
      await enregistrer({})
    }
    expect(contenu('profiles/3')).toEqual(['ancienne.png'])
  })

  it('refuse une adresse arbitraire', async () => {
    corps = { ...IDENTITE, profilePicture: 'https://ailleurs.example/x.png' }
    await expect(enregistrer({})).rejects.toMatchObject({
      status: 400,
      message: 'Photo de profil invalide',
    })
    expect(contenu('profiles/3')).toEqual(['ancienne.png'])
  })
})

describe('Flowvent — supprimer un événement', () => {
  const supprimer = charger('server/api/events/[id].delete.ts')
  const SIENS = [
    'events/3/affiche.png',
    'conventions/3/editions/3/artists/facture.pdf',
    'conventions/3/editions/3/treasury/ticket.png',
    'shows/7/visuel.png',
  ]
  /** Les voisins : même début de numéro, même numéro dans un autre domaine. */
  const AUTRES = [
    'events/33/affiche.png',
    'events/1/affiche.png',
    'conventions/33/editions/33/treasury/ticket.png',
    'conventions/33/editions/3/treasury/ticket.png',
    'shows/3/visuel.png',
    'shows/77/visuel.png',
    'profiles/3/photo.png',
    'temp/events/3/depot.png',
  ]

  beforeEach(() => {
    ;[...SIENS, ...AUTRES].forEach(deposer)
    base.event.findUniqueOrThrow.mockResolvedValue({ name: 'Essai' })
    base.show.findMany.mockResolvedValue([{ id: 7 }])
    corps = { confirmation: 'Essai' }
  })

  it('efface ses fichiers, après la base, et aucun autre', async () => {
    base.event.delete.mockImplementation(async () => {
      expect(SIENS.every(present)).toBe(true)
    })
    await supprimer({})
    expect(base.show.findMany).toHaveBeenCalledWith({
      where: { editionId: 3 },
      select: { id: true },
    })
    expect(SIENS.filter(present)).toEqual([])
    expect(AUTRES.filter(present)).toEqual(AUTRES)
    expect(present('conventions/3')).toBe(false)
  })

  it('n’efface rien quand la suppression est refusée', async () => {
    base.event.delete.mockRejectedValue(new Error('base coupée'))
    await expect(supprimer({})).rejects.toThrow('base coupée')
    corps = { confirmation: 'Autre' }
    await expect(supprimer({})).rejects.toMatchObject({ status: 400 })
    expect(SIENS.filter(present)).toEqual(SIENS)
  })

  it('laisse le dossier parent s’il contient autre chose', async () => {
    deposer('conventions/3/inconnu.txt')
    await supprimer({})
    expect(present('conventions/3/inconnu.txt')).toBe(true)
    expect(present('conventions/3/editions')).toBe(false)
  })

  it.each([[Number.NaN], [0], [-3], [1.5], [undefined], ['..']])(
    'n’efface rien pour l’identifiant %s',
    async (id) => {
      const { supprimerFichiersDeLEvenement } = chargerFlowvent(
        'server/utils/fichiers-evenement.ts'
      )
      await supprimerFichiersDeLEvenement(id, [])
      await supprimerFichiersDeLEvenement(3, [id])
      expect([...SIENS, ...AUTRES].filter(present)).toEqual([...SIENS, ...AUTRES])
    }
  )

  it('réussit même sans aucun fichier', async () => {
    rmSync(racine, { recursive: true })
    await expect(supprimer({})).resolves.toMatchObject({ success: true })
  })
})
