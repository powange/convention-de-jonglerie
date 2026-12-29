import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

import ts from 'typescript'
import { describe, expect, it } from 'vitest'

/**
 * Deux fichiers auto-importés qui exportent le même nom : Nuxt en garde un seul, et l'annonce à
 * peine. L'écran qui comptait sur l'autre reçoit la mauvaise valeur, sans erreur.
 *
 * C'est arrivé à `TRI_PAR_DEFAUT` : le tableau des candidatures (layer bénévoles) recevait celui du
 * journal d'erreurs d'app1, et s'ouvrait sur les candidatures les plus anciennes.
 *
 * Un homonyme reste permis tant que chaque fichier qui s'en sert dit lequel, par un import de
 * chemin. Un simple relais (`export … from`) n'est pas un homonyme : il mène au même code.
 */
const RACINE = resolve(import.meta.dirname, '../../../../..')

/** Contrats d'hôte : l'application remplace VOLONTAIREMENT la version du layer. */
const REMPLACEMENTS_VOULUS = ['getEditionDisplayName']

const DOSSIERS = {
  serveur: ['server/utils', 'server/types', 'shared/utils', 'shared/types'],
  navigateur: ['app/composables', 'app/utils', 'app/stores', 'shared/utils', 'shared/types'],
}
const CONSOMMATEURS = { serveur: ['server'], navigateur: ['app'] }

function fichiers(dossier: string): string[] {
  const absolu = join(RACINE, dossier)
  if (!existsSync(absolu)) return []
  return readdirSync(absolu, { recursive: true, encoding: 'utf8' })
    .filter((f) => /\.(ts|vue)$/.test(f) && !f.endsWith('.d.ts') && !f.includes('generated/'))
    .map((f) => `${dossier}/${f}`)
}

const lire = (fichier: string) => readFileSync(join(RACINE, fichier), 'utf8')
const analyser = (nom: string, code: string) =>
  ts.createSourceFile(nom, code, ts.ScriptTarget.Latest, true)

function racines(application: string): string[] {
  const config = lire(`apps/${application}/nuxt.config.ts`)
  const layers = config.match(/extends:\s*\[([\s\S]*?)\]/)![1]!
  return [
    `apps/${application}`,
    ...[...layers.matchAll(/layers\/([\w-]+)/g)].map((m) => `layers/${m[1]}`),
  ]
}

/** Les valeurs (pas les types : ils s'importent toujours) que le fichier définit lui-même. */
function valeursExportees(fichier: string): string[] {
  return analyser(fichier, lire(fichier)).statements.flatMap((instruction) => {
    if (
      !ts.canHaveModifiers(instruction) ||
      !ts.getModifiers(instruction)?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)
    ) {
      return []
    }
    if (ts.isVariableStatement(instruction)) {
      return instruction.declarationList.declarations.map((d) => d.name.getText())
    }
    return (ts.isFunctionDeclaration(instruction) || ts.isClassDeclaration(instruction)) &&
      instruction.name
      ? [instruction.name.text]
      : []
  })
}

/** Le fichier se sert-il de ce nom sans le déclarer ni l'importer d'un chemin précis ? */
export function sEnRemetALAutoImport(nomDeFichier: string, contenu: string, nom: string): boolean {
  if (!contenu.includes(nom)) return false
  const vue = nomDeFichier.endsWith('.vue')
  const script = vue
    ? [...contenu.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)].map((m) => m[1]).join('\n')
    : contenu
  let declare = false
  let utilise = vue && new RegExp(`\\b${nom}\\b`).test(contenu.split('<script')[0]!)
  const visiter = (noeud: ts.Node) => {
    if (ts.isIdentifier(noeud) && noeud.text === nom) {
      const parent = noeud.parent
      if (ts.isImportSpecifier(parent)) {
        const source = parent.parent.parent.parent.moduleSpecifier.getText().slice(1, -1)
        if (source !== '#imports') declare = true
        else utilise = true
      } else if (
        (ts.isVariableDeclaration(parent) ||
          ts.isFunctionDeclaration(parent) ||
          ts.isBindingElement(parent) ||
          ts.isParameter(parent)) &&
        parent.name === noeud
      ) {
        declare = true
      } else if (
        !(ts.isPropertyAccessExpression(parent) && parent.name === noeud) &&
        !(ts.isPropertyAssignment(parent) && parent.name === noeud) &&
        !ts.isExportSpecifier(parent)
      ) {
        utilise = true
      }
    }
    ts.forEachChild(noeud, visiter)
  }
  visiter(analyser(nomDeFichier, script))
  return utilise && !declare
}

describe.each(['app1', 'app2'])('auto-imports homonymes de %s', (application) => {
  it.each(['serveur', 'navigateur'] as const)('côté %s, chaque usage dit lequel', (cote) => {
    const definitions = new Map<string, string[]>()
    for (const racine of racines(application)) {
      for (const dossier of DOSSIERS[cote]) {
        for (const fichier of fichiers(`${racine}/${dossier}`)) {
          for (const nom of new Set(valeursExportees(fichier))) {
            definitions.set(nom, [...(definitions.get(nom) ?? []), fichier])
          }
        }
      }
    }
    // Le témoin : une erreur de chemin rendrait la suite vide, donc verte.
    expect(definitions.size).toBeGreaterThan(200)

    const homonymes = [...definitions]
      .filter(([nom, ou]) => ou.length > 1 && !REMPLACEMENTS_VOULUS.includes(nom))
      .map(([nom]) => nom)
    const ambigus = racines(application)
      .flatMap((racine) => CONSOMMATEURS[cote].flatMap((d) => fichiers(`${racine}/${d}`)))
      .flatMap((fichier) => {
        const contenu = lire(fichier)
        return homonymes
          .filter((nom) => sEnRemetALAutoImport(fichier, contenu, nom))
          .map((nom) => `${fichier} : ${nom} (${definitions.get(nom)!.join(', ')})`)
      })
    expect(ambigus, 'importer ce nom depuis son fichier').toEqual([])
  })
})

describe('sEnRemetALAutoImport', () => {
  it.each([
    ['usage nu', 'const a = TRI.champ', true],
    ['import de #imports', "import { TRI } from '#imports'\nTRI()", true],
    ['import de chemin', "import { TRI } from './tri'\nTRI()", false],
    ['déclaration locale', 'const TRI = 1\nTRI + 1', false],
    ['simple propriété', 'a.TRI = { TRI: 1 }', false],
    ['commentaire', '// TRI', false],
  ])('%s', (_cas, code, attendu) => {
    expect(sEnRemetALAutoImport('a.ts', code, 'TRI')).toBe(attendu)
  })

  it('voit un usage dans le gabarit', () => {
    const page = '<template><p>{{ TRI }}</p></template>\n<script setup lang="ts">\n</script>'
    expect(sEnRemetALAutoImport('a.vue', page, 'TRI')).toBe(true)
  })
})
