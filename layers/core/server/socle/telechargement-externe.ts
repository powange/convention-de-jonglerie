import { lookup as resoudreNom } from 'node:dns'
import { request as requeteHttp } from 'node:http'
import { request as requeteHttps } from 'node:https'
import { BlockList, isIP } from 'node:net'
import { createBrotliDecompress, createGunzip, createInflate } from 'node:zlib'

import type { LookupAddress } from 'node:dns'
import type { IncomingMessage } from 'node:http'
import type { LookupFunction } from 'node:net'
import type { Readable } from 'node:stream'

/**
 * Télécharger un fichier depuis une adresse fournie par quelqu'un, sans sortir de l'internet public.
 *
 * Trois bornes, valables pour toute la durée de l'appel :
 *
 * - **la destination** : seules les adresses publiques sont jointes. Le contrôle est fait par la
 *   résolution de nom de la connexion elle-même, et non avant elle : l'adresse contrôlée est donc
 *   toujours celle qui est jointe. Il est rejoué à chaque redirection ;
 * - **la durée** : le délai couvre aussi la lecture du corps ;
 * - **la taille** : la lecture s'arrête au dépassement, sans garder le reste en mémoire.
 *
 * `fetch` n'est pas employé : il ne laisse pas fournir sa propre résolution de nom.
 */

const REDIRECTIONS_MAX = 5
const STATUTS_DE_REDIRECTION = [301, 302, 303, 307, 308]

export const MESSAGE_ADRESSE_NON_PUBLIQUE = 'Adresse non autorisée : elle n’est pas publique'

/** Plages IPv4 qui ne sont pas des destinations publiques (registre IANA des usages spéciaux). */
const ipv4Reservees = new BlockList()
for (const [reseau, prefixe] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
] as const) {
  ipv4Reservees.addSubnet(reseau, prefixe, 'ipv4')
}

/**
 * En IPv6, l'inverse : seule la plage mondiale est admise, moins ses sous-plages réservées. Les
 * adresses locales, ou qui en enveloppent une en IPv4, tombent ainsi d'elles-mêmes.
 */
const ipv6Mondiale = new BlockList()
ipv6Mondiale.addSubnet('2000::', 3, 'ipv6')
const ipv6Reservees = new BlockList()
for (const [reseau, prefixe] of [
  ['2001::', 23],
  ['2001:db8::', 32],
  ['2002::', 16],
  ['3fff::', 20],
] as const) {
  ipv6Reservees.addSubnet(reseau, prefixe, 'ipv6')
}

/** Vrai si l'adresse IP désigne une machine de l'internet public. */
export function estAdressePublique(ip: string): boolean {
  const famille = isIP(ip)
  if (famille === 4) return !ipv4Reservees.check(ip, 'ipv4')
  if (famille === 6) return ipv6Mondiale.check(ip, 'ipv6') && !ipv6Reservees.check(ip, 'ipv6')
  return false
}

export interface OptionsTelechargementExterne {
  delaiMs: number
  tailleMax: number
  headers?: Record<string, string>
  /** Refuse la réponse avant d'en lire le corps, en levant une erreur. */
  verifierType?: (type: string) => void
  /** Réservé aux tests, qui servent leurs fichiers depuis la machine locale. */
  estAdmise?: (ip: string) => boolean
  /** Réservé aux tests. */
  resoudre?: typeof resoudreNom
}

export interface FichierTelecharge {
  contenu: Buffer
  /** Type annoncé par le serveur, sans ses paramètres. */
  type: string
}

export async function telechargerDepuisInternet(
  adresse: string,
  options: OptionsTelechargementExterne
): Promise<FichierTelecharge> {
  const signal = AbortSignal.timeout(options.delaiMs)
  try {
    let url = new URL(adresse)
    for (let saut = 0; saut <= REDIRECTIONS_MAX; saut++) {
      const reponse = await ouvrir(url, signal, options)
      const statut = reponse.statusCode ?? 0

      if (STATUTS_DE_REDIRECTION.includes(statut) && reponse.headers.location) {
        reponse.destroy()
        url = new URL(reponse.headers.location, url)
        continue
      }
      return await lire(reponse, statut, options)
    }
    throw new Error('Trop de redirections')
  } catch (error) {
    if (signal.aborted) {
      throw new Error(`Délai dépassé (${Math.round(options.delaiMs / 1000)} s)`, { cause: error })
    }
    throw error
  }
}

function ouvrir(
  url: URL,
  signal: AbortSignal,
  options: OptionsTelechargementExterne
): Promise<IncomingMessage> {
  const estAdmise = options.estAdmise ?? estAdressePublique
  const resoudre = options.resoudre ?? resoudreNom

  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return Promise.reject(new Error(`Protocole non autorisé : ${url.protocol}`))
  }
  // Une adresse IP écrite telle quelle ne passe par aucune résolution : elle se contrôle ici.
  const hote = url.hostname.replace(/^\[|\]$/g, '')
  if (isIP(hote) && !estAdmise(hote)) {
    return Promise.reject(new Error(MESSAGE_ADRESSE_NON_PUBLIQUE))
  }

  const lookup: LookupFunction = (nom, demande, rappel) => {
    resoudre(nom, { ...demande, all: true }, (erreur, adresses: LookupAddress[]) => {
      if (erreur) return rappel(erreur, '')
      const premiere = adresses[0]
      if (!premiere || !adresses.every((a) => estAdmise(a.address))) {
        return rappel(new Error(MESSAGE_ADRESSE_NON_PUBLIQUE), '')
      }
      if (demande.all) return rappel(null, adresses)
      rappel(null, premiere.address, premiere.family)
    })
  }

  return new Promise((resoudrePromesse, rejeter) => {
    const requete = (url.protocol === 'https:' ? requeteHttps : requeteHttp)(
      url,
      // `agent: false` : une connexion déjà ouverte par un autre appel échapperait au contrôle.
      { headers: options.headers, signal, lookup, agent: false },
      resoudrePromesse
    )
    requete.on('error', rejeter)
    requete.end()
  })
}

async function lire(
  reponse: IncomingMessage,
  statut: number,
  { tailleMax, verifierType }: OptionsTelechargementExterne
): Promise<FichierTelecharge> {
  try {
    if (statut < 200 || statut >= 300) {
      throw new Error(`HTTP ${statut}: ${reponse.statusMessage ?? ''}`)
    }
    const type = reponse.headers['content-type']?.split(';')[0]?.trim().toLowerCase() ?? ''
    verifierType?.(type)
    if (Number(reponse.headers['content-length']) > tailleMax) throw erreurDeTaille(tailleMax)

    const morceaux: Buffer[] = []
    let taille = 0
    for await (const morceau of decompresser(reponse)) {
      taille += morceau.length
      if (taille > tailleMax) throw erreurDeTaille(tailleMax)
      morceaux.push(morceau)
    }
    return { contenu: Buffer.concat(morceaux), type }
  } finally {
    reponse.destroy()
  }
}

/** Certains serveurs compressent sans qu'on l'ait demandé. */
function decompresser(reponse: IncomingMessage): Readable {
  const decodeur = {
    gzip: createGunzip,
    'x-gzip': createGunzip,
    deflate: createInflate,
    br: createBrotliDecompress,
  }[reponse.headers['content-encoding']?.trim().toLowerCase() ?? '']
  if (!decodeur) return reponse

  const sortie = decodeur()
  // `pipe` ne transmet pas les erreurs : une coupure laisserait la lecture en attente.
  reponse.on('error', (erreur) => sortie.destroy(erreur))
  return reponse.pipe(sortie)
}

function erreurDeTaille(tailleMax: number): Error {
  return new Error(`Image trop volumineuse (max: ${Math.round(tailleMax / 1024 / 1024)}MB)`)
}
