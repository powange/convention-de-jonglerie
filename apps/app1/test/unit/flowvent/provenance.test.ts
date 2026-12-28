import { beforeEach, describe, expect, it, vi } from 'vitest'

import { chargerFlowvent } from './charger'

/** Flowvent refuse une écriture demandée depuis un autre site (server/middleware/00.provenance.ts). */
const consigner = vi.fn()
const controle = chargerFlowvent('server/middleware/00.provenance.ts', {
  modules: {
    emailService: { getSiteUrl: () => 'https://flowvent.org' },
    signalements: { consignerSignalement: consigner },
    'notification-service': {},
  },
}).default as (event: unknown) => void

const demander = (
  headers: Record<string, string>,
  { method = 'PUT', path = '/api/events/abc' } = {}
) => controle({ method, path, node: { req: { headers: { host: 'flowvent.org', ...headers } } } })

beforeEach(() => {
  vi.resetAllMocks()
  consigner.mockResolvedValue(undefined)
})

describe('Flowvent — provenance des écritures', () => {
  it.each<[string, Record<string, string>]>([
    ['une page de Flowvent', { 'sec-fetch-site': 'same-origin', origin: 'https://flowvent.org' }],
    ['la personne elle-même', { 'sec-fetch-site': 'none' }],
    ['un ancien navigateur', { origin: 'https://flowvent.org' }],
    ['un proxy qui change l’hôte', { origin: 'https://flowvent.org', host: 'app:3000' }],
    ['un serveur, sans en-tête de navigateur', {}],
  ])('laisse écrire %s', (_nom, headers) => {
    expect(() => demander(headers)).not.toThrow()
    expect(consigner).not.toHaveBeenCalled()
  })

  it.each<[string, Record<string, string>]>([
    ['un autre site', { 'sec-fetch-site': 'cross-site', origin: 'https://exemple.net' }],
    ['un sous-domaine voisin', { 'sec-fetch-site': 'same-site' }],
    ['un ancien navigateur, autre site', { origin: 'https://exemple.net' }],
    ['un nom qui ressemble', { origin: 'https://flowvent.org.exemple.net' }],
    ['une origine masquée', { origin: 'null' }],
  ])('refuse %s, et en garde la trace', (_nom, headers) => {
    expect(() => demander(headers)).toThrowError(
      expect.objectContaining({ status: 403 }) as unknown as Error
    )
    expect(consigner).toHaveBeenCalledOnce()
  })

  it.each(['POST', 'PUT', 'PATCH', 'DELETE'])('contrôle %s', (method) => {
    expect(() => demander({ 'sec-fetch-site': 'cross-site' }, { method })).toThrow()
  })

  it.each(['GET', 'HEAD', 'OPTIONS'])(
    'laisse passer %s : un lien vient souvent d’ailleurs',
    (method) => {
      expect(() => demander({ 'sec-fetch-site': 'cross-site' }, { method })).not.toThrow()
    }
  )

  it('laisse le navigateur envoyer ses signalements', () => {
    const options = { method: 'POST', path: '/api/signalements-csp' }
    expect(() => demander({ origin: 'null' }, options)).not.toThrow()
    expect(() =>
      demander({ origin: 'null' }, { method: 'POST', path: '/api/signalements-csp/../events' })
    ).toThrow()
  })

  it('n’enregistre ni jeton ni paramètre', () => {
    const jeton = '0123456789abcdef0123456789abcdef'
    expect(() =>
      demander({ 'sec-fetch-site': 'cross-site' }, { path: `/api/survey/${jeton}/vote?cle=secret` })
    ).toThrow()
    expect(JSON.stringify(consigner.mock.calls)).not.toMatch(/secret|0123456789abcdef/)
  })

  it('refuse même si la trace ne s’écrit pas', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    consigner.mockRejectedValue(new Error('base'))
    expect(() => demander({ 'sec-fetch-site': 'cross-site' })).toThrow('autre site')
  })
})
