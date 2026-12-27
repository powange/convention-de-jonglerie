import { beforeEach, describe, expect, it, vi } from 'vitest'

import { chargerFlowvent } from './charger'

/** La politique de contenu de Flowvent : ce qu'elle autorise, où va son jeton, et ses signalements. */
const politique = chargerFlowvent('server/utils/politique-de-contenu.ts')
const directives = (nonce = 'abc') =>
  Object.fromEntries(
    (politique.politiqueDeContenu(nonce) as string).split('; ').map((d) => {
      const [nom, ...valeurs] = d.split(' ')
      return [nom, valeurs]
    })
  )

describe('Flowvent — politique de contenu', () => {
  it('signale sans bloquer', () => {
    expect(politique.EN_TETE_POLITIQUE).toBe('Content-Security-Policy-Report-Only')
    expect(directives()['report-uri']).toEqual(['/api/signalements-csp'])
  })

  it('n’ouvre les scripts qu’au site, au jeton et à des fichiers précis', () => {
    const scripts = directives('xyz')['script-src']!
    expect(scripts).toContain("'nonce-xyz'")
    for (const s of scripts.filter((v) => v.startsWith('http'))) expect(s).toMatch(/\.js$/)
    expect(scripts.join(' ')).not.toMatch(/unsafe|\*|strict-dynamic/)
  })

  it('tire un jeton neuf à chaque page', () => {
    expect(politique.nouveauNonce()).not.toBe(politique.nouveauNonce())
  })

  it('pose le jeton sur les scripts de Nuxt, jamais dans le rendu des composants', () => {
    const hook = vi.fn()
    const entetes: Record<string, string> = {}
    chargerFlowvent('server/plugins/politique-de-contenu.ts', {
      globales: { defineNitroPlugin: (f: (app: unknown) => void) => f({ hooks: { hook } }) },
      modules: {
        h3: { setResponseHeader: (_e: unknown, n: string, v: string) => (entetes[n] = v) },
      },
    })
    const html = {
      head: ['<script>a</script><script type="module" src="/x.js"></script>'],
      bodyPrepend: [],
      body: ['<div><script>saisi()</script></div>'],
      bodyAppend: ['<script>b</script>'],
    }
    expect(hook.mock.calls[0]![0]).toBe('render:html')
    hook.mock.calls[0]![1](html, { event: {} })
    const nonce = /'nonce-([^']+)'/.exec(entetes['Content-Security-Policy-Report-Only']!)![1]
    expect(html.head[0]).toBe(
      `<script nonce="${nonce}">a</script><script nonce="${nonce}" type="module" src="/x.js"></script>`
    )
    expect(html.bodyAppend[0]).toBe(`<script nonce="${nonce}">b</script>`)
    expect(html.body[0]).not.toContain('nonce')
  })
})

describe('Flowvent — réception des signalements', () => {
  const creer = vi.fn()
  const trouver = vi.fn()
  const compter = vi.fn()
  let taille: string | undefined
  const recevoir = (rapport: unknown) =>
    (
      chargerFlowvent('server/api/signalements-csp.post.ts', {
        globales: {
          prisma: { apiErrorLog: { create: creer, findFirst: trouver, count: compter } },
          readBody: async () => rapport,
          setResponseStatus: () => {},
        },
        modules: {
          h3: {
            getRequestHeader: (_e: unknown, n: string) => (n === 'content-length' ? taille : 'UA'),
          },
          'rate-limiter': { createRateLimiter: () => async () => {} },
          'notification-service': {},
        },
      }) as unknown as { default: (e: unknown) => Promise<unknown> }
    ).default({})
  const rapport = (r: Record<string, string>) => ({
    'csp-report': {
      'document-uri': 'https://flowvent.org/auth/invitation?token=0123456789abcdef0123456789abcdef',
      'effective-directive': 'script-src-elem',
      'blocked-uri': 'https://exemple.net/a.js?cle=secret',
      ...r,
    },
  })

  beforeEach(() => {
    vi.resetAllMocks()
    trouver.mockResolvedValue(null)
    compter.mockResolvedValue(0)
    taille = '500'
  })

  it('enregistre ce qui serait bloqué, sans les paramètres des adresses', async () => {
    await recevoir(rapport({}))
    expect(creer.mock.calls[0]![0].data).toMatchObject({
      message: 'Politique de contenu : script-src-elem bloquerait https://exemple.net/a.js',
      errorType: 'PolitiqueDeContenu',
      path: '/auth/invitation',
    })
    expect(JSON.stringify(creer.mock.calls)).not.toMatch(/secret|0123456789abcdef/)
  })

  it.each([
    ['inline', 'inline'],
    ['data', 'data'],
    ['data:text/html,Jean', 'data'],
    ['', 'inconnu'],
  ])('réduit « %s » à « %s »', async (bloque, attendu) => {
    await recevoir(rapport({ 'blocked-uri': bloque }))
    expect(creer.mock.calls[0]![0].data.message).toMatch(new RegExp(`bloquerait ${attendu}$`))
  })

  it.each([
    ['une extension', rapport({ 'blocked-uri': 'chrome-extension' })],
    ['un script d’extension', rapport({ 'source-file': 'moz-extension://a-b/x.js' })],
    ['une directive inventée', rapport({ 'effective-directive': '<script>' })],
    ['un corps illisible', null],
    ['un corps sans rapport', { autre: 1 }],
  ])('ignore %s', async (_nom, corps) => {
    await recevoir(corps)
    expect(creer).not.toHaveBeenCalled()
  })

  it('n’écrit qu’une ligne par blocage, et s’arrête à cent lignes ouvertes', async () => {
    trouver.mockResolvedValueOnce({ id: 'a' })
    await recevoir(rapport({}))
    compter.mockResolvedValueOnce(100)
    await recevoir(rapport({}))
    expect(creer).not.toHaveBeenCalled()
  })

  it.each([undefined, '20000'])('refuse un envoi de taille %s', async (t) => {
    taille = t
    await expect(recevoir(rapport({}))).rejects.toMatchObject({ status: 413 })
  })
})
