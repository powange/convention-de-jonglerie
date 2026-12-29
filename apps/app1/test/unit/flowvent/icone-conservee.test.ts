import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import sharp from 'sharp'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { chargerFlowvent } from './charger'

/** L'icône d'un événement n'est fabriquée qu'une fois, et suit l'image dès qu'elle change. */
const ROUTE = 'server/api/events/[id]/application/icone.get.ts'
let dossier: string
let requete: Record<string, string>
let fabrications: number
const evenement = { id: 3, appIconUrl: '/uploads/events/3/icone.png', imageUrl: null }
const findUnique = vi.fn()

const charger = () =>
  chargerFlowvent(ROUTE, {
    globales: {
      prisma: { event: { findUnique } },
      getRouterParam: () => 'abcDEF123',
      getQuery: () => requete,
      setHeader: () => {},
      sendRedirect: (_e: unknown, vers: string) => ({ redirection: vers }),
      getFileLocally: (nom: string) => join(dossier, nom),
    },
    modules: {
      'utils/evenement-public': { estUnNumero: (ref: string) => /^\d+$/.test(ref) },
      sharp: (chemin: string) => {
        fabrications++
        return sharp(chemin)
      },
    },
  }).default as (event: unknown) => Promise<any>

const couleur = async (nom: string, background: string) =>
  writeFileSync(
    join(dossier, nom),
    await sharp({ create: { width: 40, height: 20, channels: 3, background } })
      .png()
      .toBuffer()
  )
const premierPixel = async (png: Buffer) => [
  ...(await sharp(png).removeAlpha().raw().toBuffer()).subarray(0, 3),
]

describe('icône de l’application d’un événement', () => {
  let icone: ReturnType<typeof charger>

  beforeEach(async () => {
    dossier = mkdtempSync(join(tmpdir(), 'icone-'))
    requete = { taille: '192' }
    fabrications = 0
    findUnique.mockReset().mockResolvedValue(evenement)
    await couleur('icone.png', '#ff0000')
    icone = charger()
  })
  afterEach(() => {
    vi.restoreAllMocks()
    rmSync(dossier, { recursive: true, force: true })
  })

  it('n’est fabriquée qu’une fois, demandes simultanées comprises', async () => {
    const [a, b] = await Promise.all([icone({}), icone({})])
    const c = await icone({})

    expect(fabrications).toBe(1)
    expect(b).toEqual(a)
    expect(c).toEqual(a)
    expect(await sharp(a).metadata()).toMatchObject({ format: 'png', width: 192, height: 192 })
  })

  it('garde chaque taille et la version masquable à part', async () => {
    const simple = await icone({})
    requete = { taille: '512' }
    const grande = await icone({})
    requete = { taille: '192', masquable: '1' }
    const masquable = await icone({})

    expect(fabrications).toBe(3)
    expect((await sharp(grande).metadata()).width).toBe(512)
    expect(await premierPixel(simple)).toEqual([255, 0, 0])
    expect(await premierPixel(masquable)).toEqual([255, 255, 255])
  })

  it('suit une nouvelle image tout de suite', async () => {
    await icone({})
    await couleur('autre.png', '#0000ff')
    findUnique.mockResolvedValue({ ...evenement, appIconUrl: '/uploads/events/3/autre.png' })

    expect(await premierPixel(await icone({}))).toEqual([0, 0, 255])
  })

  it('suit aussi un fichier réécrit sous le même nom', async () => {
    await icone({})
    await couleur('icone.png', '#00ff00')

    expect(await premierPixel(await icone({}))).toEqual([0, 255, 0])
  })

  it('une image illisible renvoie vers Flowvent, et repart dès qu’elle est réparée', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    writeFileSync(join(dossier, 'icone.png'), 'pas une image')
    expect((await icone({})).redirection).toContain('/favicons/')

    await couleur('icone.png', '#ff0000')
    expect(await premierPixel(await icone({}))).toEqual([255, 0, 0])
  })

  it('n’accumule pas les images sans limite', async () => {
    for (let i = 0; i < 70; i++) {
      await couleur(`i${i}.png`, '#ff0000')
      findUnique.mockResolvedValue({ ...evenement, appIconUrl: `/uploads/events/3/i${i}.png` })
      await icone({})
    }
    fabrications = 0
    await icone({}) // la dernière servie : toujours là
    expect(fabrications).toBe(0)
    findUnique.mockResolvedValue({ ...evenement, appIconUrl: '/uploads/events/3/i0.png' })
    await icone({}) // la première : oubliée
    expect(fabrications).toBe(1)
  })
})
