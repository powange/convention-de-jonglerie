import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'

import ts from 'typescript'

/**
 * Exécute pour de vrai un fichier serveur de Flowvent (apps/app2/server), et ce qu'il importe.
 *
 * Un fichier TypeScript d'app2 ne s'importe pas ici : il se transforme avec le tsconfig que Nuxt
 * génère dans `apps/app2/.nuxt`, absent de la CI d'app1. Il est donc lu, transpilé, puis exécuté.
 *
 * - `globales` : ce que Nitro met à portée sans import (`prisma`, `readBody`…) ;
 * - `modules` : les imports à remplacer, par fin de chemin (`utils/quotas`).
 *
 * ⚠️ Un nom manquant lève `ReferenceError` au moment où le code s'en sert : un oubli fait échouer
 * le test, il ne le rend pas vert.
 */
const DEPOT = resolve(import.meta.dirname, '../../../../..')
const APP2 = join(DEPOT, 'apps/app2')
const ALIAS: [string, string][] = [
  ['#server/', join(APP2, 'server/')],
  ['#shared/', join(APP2, 'shared/')],
  ['#auth/', join(DEPOT, 'layers/auth/')],
  ['#core/', join(DEPOT, 'layers/core/')],
  ['#volunteers/', join(DEPOT, 'layers/volunteers/')],
  ['#artists/', join(DEPOT, 'layers/artists/')],
  ['#ticketing/', join(DEPOT, 'layers/ticketing/')],
]
const paquet = createRequire(join(DEPOT, 'apps/app1/package.json'))

export class ErreurHttp extends Error {
  status: number
  data: unknown
  constructor(e: { status?: number; statusCode?: number; message?: string; data?: unknown }) {
    super(e.message)
    this.status = e.status ?? e.statusCode ?? 500
    this.data = e.data
  }
}

export function chargerFlowvent(
  chemin: string,
  {
    globales = {},
    modules = {},
  }: { globales?: Record<string, unknown>; modules?: Record<string, unknown> } = {}
): Record<string, any> {
  const contexte: Record<string, unknown> = {
    defineEventHandler: (f: unknown) => f,
    createError: (e: ConstructorParameters<typeof ErreurHttp>[0]) => new ErreurHttp(e),
    ...globales,
  }
  const charges = new Map<string, { exports: Record<string, any> }>()

  function charger(fichier: string): Record<string, any> {
    const deja = charges.get(fichier)
    if (deja) return deja.exports
    const module = { exports: {} as Record<string, any> }
    charges.set(fichier, module)
    const { outputText } = ts.transpileModule(
      // `import.meta` n'existe pas dans le CommonJS exécuté ici.
      readFileSync(fichier, 'utf8').replaceAll('import.meta.dev', 'false'),
      {
        compilerOptions: {
          module: ts.ModuleKind.CommonJS,
          target: ts.ScriptTarget.ES2022,
          esModuleInterop: true,
        },
      }
    )
    const importer = (nom: string) => {
      const double = Object.keys(modules).find((m) => nom === m || nom.endsWith(`/${m}`))
      if (double) return modules[double]
      const alias = ALIAS.find(([a]) => nom.startsWith(a))
      const base = alias
        ? alias[1] + nom.slice(alias[0].length)
        : nom.startsWith('.')
          ? resolve(dirname(fichier), nom)
          : null
      if (!base) return paquet(nom)
      const trouve = [`${base}.ts`, join(base, 'index.ts')].find((f) => existsSync(f))
      if (!trouve) throw new Error(`Import introuvable : ${nom} (depuis ${fichier})`)
      return charger(trouve)
    }

    new Function('require', 'module', 'exports', ...Object.keys(contexte), outputText)(
      importer,
      module,
      module.exports,
      ...Object.values(contexte)
    )
    return module.exports
  }
  return charger(resolve(APP2, chemin))
}
