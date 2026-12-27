import { BlockList, isIP } from 'node:net'

import type { H3Event } from 'h3'

/** Les machines de Cloudflare (https://www.cloudflare.com/ips/), relais de tous nos sites. */
const CLOUDFLARE = [
  '173.245.48.0/20',
  '103.21.244.0/22',
  '103.22.200.0/22',
  '103.31.4.0/22',
  '141.101.64.0/18',
  '108.162.192.0/18',
  '190.93.240.0/20',
  '188.114.96.0/20',
  '197.234.240.0/22',
  '198.41.128.0/17',
  '162.158.0.0/15',
  '104.16.0.0/13',
  '104.24.0.0/14',
  '172.64.0.0/13',
  '131.0.72.0/22',
  '2400:cb00::/32',
  '2606:4700::/32',
  '2803:f800::/32',
  '2405:b500::/32',
  '2405:8100::/32',
  '2a06:98c0::/29',
  '2c0f:f248::/32',
]

/** Le réseau de l'hôte : notre proxy inverse, Docker, la machine elle-même. */
const RESEAU_INTERNE = [
  '10.0.0.0/8',
  '172.16.0.0/12',
  '192.168.0.0/16',
  '127.0.0.0/8',
  '169.254.0.0/16',
  '::1/128',
  'fc00::/7',
  'fe80::/10',
]

function plages(liste: string[]): BlockList {
  const bloc = new BlockList()
  for (const plage of liste) {
    const [reseau, taille] = plage.split('/') as [string, string]
    bloc.addSubnet(reseau, Number(taille), isIP(reseau) === 6 ? 'ipv6' : 'ipv4')
  }
  return bloc
}

const cloudflare = plages(CLOUDFLARE)
const interne = plages(RESEAU_INTERNE)
const dans = (bloc: BlockList, ip: string) => bloc.check(ip, isIP(ip) === 6 ? 'ipv6' : 'ipv4')

/** « ::ffff:10.0.0.1 » est l'IPv4 10.0.0.1. */
const nettoyer = (ip: string) => ip.trim().replace(/^::ffff:(?=\d+\.)/i, '')

/**
 * L'adresse du client, derrière nos relais.
 *
 * ⚠️ `x-forwarded-for` SE LIT DE DROITE À GAUCHE. Chaque relais ajoute à la fin l'adresse qu'il a
 * vue ; le début, lui, est écrit par le client, qui y met ce qu'il veut. On remonte donc la chaîne
 * depuis la connexion, en passant les machines que nous connaissons, et la première inconnue est
 * le client.
 *
 * Quand un relais de Cloudflare apparaît, c'est `cf-connecting-ip` qui fait foi : Cloudflare
 * l'écrase toujours. Il n'est lu que dans ce cas (ou derrière un tunnel, où toute la chaîne est
 * interne) : venu d'ailleurs, cet en-tête est lui aussi écrit par le client.
 */
export function adresseDuClient(event: H3Event): string {
  const { headers, socket } = event.node.req
  const parCloudflare = nettoyer(String(headers['cf-connecting-ip'] ?? ''))
  const chaine = [
    ...String(headers['x-forwarded-for'] ?? '').split(','),
    socket?.remoteAddress ?? '',
  ]
    .map(nettoyer)
    .filter(Boolean)

  for (const ip of [...chaine].reverse()) {
    if (!isIP(ip)) return ip
    if (dans(cloudflare, ip)) return isIP(parCloudflare) ? parCloudflare : ip
    if (!dans(interne, ip)) return ip
  }
  return isIP(parCloudflare) ? parCloudflare : (chaine[0] ?? 'unknown')
}
