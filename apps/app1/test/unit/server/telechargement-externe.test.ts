import { createServer, type RequestListener, type Server } from 'node:http'
import { gzipSync } from 'node:zlib'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { downloadAndStoreImage } from '../../../../../layers/core/server/socle/file-helpers'
import {
  MESSAGE_ADRESSE_NON_PUBLIQUE,
  estAdressePublique,
  telechargerDepuisInternet,
} from '../../../../../layers/core/server/socle/telechargement-externe'

import type { AddressInfo } from 'node:net'

/**
 * Télécharger une image depuis une adresse fournie : destination, durée et taille bornées (SEC-9).
 *
 * Les cas passent par un VRAI serveur local. Il n'est joignable qu'en admettant 127.0.0.1 par
 * `estAdmise`, que les appelants de l'application ne fournissent jamais.
 */
const IMAGE = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4])

let serveur: Server
let port: number
let visites: string[]
let repondre: RequestListener

beforeEach(async () => {
  visites = []
  repondre = (_req, res) => res.writeHead(200, { 'content-type': 'image/jpeg' }).end(IMAGE)
  serveur = createServer((req, res) => {
    visites.push(`${req.headers.host} ${req.url}`)
    repondre(req, res)
  })
  await new Promise<void>((pret) => serveur.listen(0, '127.0.0.1', pret))
  port = (serveur.address() as AddressInfo).port
})

afterEach(async () => {
  serveur.closeAllConnections()
  await new Promise((ferme) => serveur.close(ferme))
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

/** Résolution factice : `interne.test` rend une adresse privée, tout autre nom le serveur local. */
const resoudre = ((nom: string, _options: unknown, rappel: (...args: unknown[]) => void) =>
  rappel(null, [
    { address: nom === 'interne.test' ? '10.0.0.5' : '127.0.0.1', family: 4 },
  ])) as never

const telecharger = (adresse: string, options = {}) =>
  telechargerDepuisInternet(adresse, {
    delaiMs: 2000,
    tailleMax: 1000,
    estAdmise: (ip) => ip === '127.0.0.1',
    resoudre,
    ...options,
  })

describe('les adresses publiques', () => {
  it.each(['8.8.8.8', '188.114.97.6', '172.32.0.1', '100.128.0.1', '2606:4700::1111'])(
    'admet %s',
    (ip) => expect(estAdressePublique(ip)).toBe(true)
  )

  it.each([
    '0.0.0.0',
    '10.1.2.3',
    '100.64.0.1',
    '127.0.0.1',
    '169.254.169.254',
    '172.16.0.1',
    '172.31.255.255',
    '192.168.0.13',
    '224.0.0.1',
    '255.255.255.255',
    '::',
    '::1',
    '::ffff:127.0.0.1',
    '::ffff:c0a8:1',
    '64:ff9b::a00:1',
    'fc00::1',
    'fe80::1',
    'ff02::1',
    '2002:a00:1::',
    '2001:db8::1',
    'pas-une-adresse',
  ])('refuse %s', (ip) => expect(estAdressePublique(ip)).toBe(false))
})

describe('la destination', () => {
  it('rend l’image et son type', async () => {
    repondre = (_req, res) =>
      res.writeHead(200, { 'content-type': 'Image/JPEG; charset=binary' }).end(IMAGE)
    const { contenu, type } = await telecharger(`http://affiches.test:${port}/a.jpg`)
    expect(contenu).toEqual(IMAGE)
    expect(type).toBe('image/jpeg')
  })

  it('refuse un nom qui désigne le réseau interne, sans s’y connecter', async () => {
    await expect(telecharger(`http://interne.test:${port}/`)).rejects.toThrow(
      MESSAGE_ADRESSE_NON_PUBLIQUE
    )
    expect(visites).toEqual([])
  })

  it('refuse un nom dont une seule des adresses est interne', async () => {
    const mixte = ((_n: string, _o: unknown, rappel: (...args: unknown[]) => void) =>
      rappel(null, [
        { address: '127.0.0.1', family: 4 },
        { address: '10.0.0.5', family: 4 },
      ])) as never
    await expect(telecharger(`http://mixte.test:${port}/`, { resoudre: mixte })).rejects.toThrow(
      MESSAGE_ADRESSE_NON_PUBLIQUE
    )
    expect(visites).toEqual([])
  })

  it('suit une redirection, relative comprise', async () => {
    repondre = (req, res) =>
      req.url === '/a'
        ? res.writeHead(302, { location: '/b' }).end()
        : res.writeHead(200, { 'content-type': 'image/png' }).end(IMAGE)
    expect((await telecharger(`http://affiches.test:${port}/a`)).type).toBe('image/png')
    expect(visites.map((v) => v.split(' ')[1])).toEqual(['/a', '/b'])
  })

  it.each([
    ['un nom interne', () => `http://interne.test:${port}/b`, MESSAGE_ADRESSE_NON_PUBLIQUE],
    ['une adresse interne', () => `http://192.168.0.13:${port}/b`, MESSAGE_ADRESSE_NON_PUBLIQUE],
    ['un autre protocole', () => 'file:///etc/hostname', 'Protocole non autorisé'],
  ])('refuse une redirection vers %s', async (_nom, cible, message) => {
    repondre = (_req, res) => res.writeHead(302, { location: cible() }).end()
    await expect(telecharger(`http://affiches.test:${port}/a`)).rejects.toThrow(message)
    expect(visites).toHaveLength(1)
  })

  it('abandonne une boucle de redirections', async () => {
    repondre = (_req, res) => res.writeHead(302, { location: '/encore' }).end()
    await expect(telecharger(`http://affiches.test:${port}/a`)).rejects.toThrow(
      'Trop de redirections'
    )
    expect(visites).toHaveLength(6)
  })
})

describe('la taille et la durée', () => {
  it('s’arrête à la taille annoncée', async () => {
    repondre = (_req, res) => {
      res.writeHead(200, { 'content-type': 'image/jpeg', 'content-length': '5000' })
      res.write(IMAGE)
    }
    await expect(telecharger(`http://affiches.test:${port}/`)).rejects.toThrow('trop volumineuse')
  })

  it('s’arrête à la taille reçue quand le serveur n’annonce rien', async () => {
    // La réponse ne se termine jamais : seule la borne de taille peut rendre la main.
    repondre = (_req, res) => {
      res.writeHead(200, { 'content-type': 'image/jpeg' })
      res.write(Buffer.alloc(1500))
    }
    await expect(telecharger(`http://affiches.test:${port}/`)).rejects.toThrow('trop volumineuse')
  })

  it('compte la taille après décompression', async () => {
    repondre = (_req, res) =>
      res
        .writeHead(200, { 'content-type': 'image/jpeg', 'content-encoding': 'gzip' })
        .end(gzipSync(Buffer.alloc(100_000)))
    await expect(telecharger(`http://affiches.test:${port}/`)).rejects.toThrow('trop volumineuse')
  })

  it('décompresse une image envoyée compressée', async () => {
    repondre = (_req, res) =>
      res
        .writeHead(200, { 'content-type': 'image/jpeg', 'content-encoding': 'gzip' })
        .end(gzipSync(IMAGE))
    expect((await telecharger(`http://affiches.test:${port}/`)).contenu).toEqual(IMAGE)
  })

  it('le délai couvre la lecture du corps', async () => {
    repondre = (_req, res) => {
      res.writeHead(200, { 'content-type': 'image/jpeg' })
      res.write(IMAGE)
    }
    await expect(telecharger(`http://affiches.test:${port}/`, { delaiMs: 300 })).rejects.toThrow(
      'Délai dépassé'
    )
  })
})

describe('le téléchargement d’affiche, tel que les routes l’appellent', () => {
  it.each(['127.0.0.1', 'localhost', '2130706433', '[::1]', '[::ffff:127.0.0.1]'])(
    'ne joint pas la machine elle-même : %s',
    async (hote) => {
      const ranger = vi.fn()
      vi.stubGlobal('storeFileLocally', ranger)
      vi.spyOn(console, 'error').mockImplementation(() => {})

      const resultat = await downloadAndStoreImage(`http://${hote}:${port}/a.jpg`, 7, 'editions')

      expect(resultat).toEqual({
        filename: null,
        success: false,
        error: MESSAGE_ADRESSE_NON_PUBLIQUE,
      })
      expect(visites).toEqual([])
      expect(ranger).not.toHaveBeenCalled()
    }
  )
})
