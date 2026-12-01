import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import ts from 'typescript'
import { describe, expect, it } from 'vitest'

/*
 * ⚠️ Lu COMME DU TEXTE puis transpilé, et non importé : un fichier TypeScript d'app2 ne se
 * transforme qu'avec le tsconfig que Nuxt génère dans `apps/app2/.nuxt`, absent de la CI d'app1.
 */
const APP2 = resolve(__dirname, '../../../../app2')
const { outputText } = ts.transpileModule(
  readFileSync(resolve(APP2, 'app/utils/sections-evenement.ts'), 'utf8'),
  { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }
)
const g: Record<string, any> = {}
new Function('exports', outputText)(g)

/**
 * Les sections publiques d'un événement Flowvent, partagées par les onglets du navigateur et le
 * menu latéral de l'application installée (`sectionsEvenement`,
 * apps/app2/app/utils/sections-evenement.ts).
 */
describe('Flowvent — sections publiques d’un événement', () => {
  it('ne propose que les informations quand rien d’autre n’est publié', () => {
    expect(g.sectionsEvenement('Az-CoZ7B6H', {})).toEqual([
      {
        label: 'Informations',
        icon: 'i-heroicons-information-circle',
        to: '/events/Az-CoZ7B6H',
        exact: true,
      },
    ])
  })

  it('ajoute chaque section publiée, dans l’ordre, à l’adresse de l’événement', () => {
    const sections = g.sectionsEvenement('Az-CoZ7B6H', {
      programme: true,
      carte: true,
      faq: true,
      benevoles: true,
    })
    expect(sections.map((s: { label: string; to: string }) => [s.label, s.to])).toEqual([
      ['Informations', '/events/Az-CoZ7B6H'],
      ['Programme', '/events/Az-CoZ7B6H/program'],
      ['Carte du site', '/events/Az-CoZ7B6H/map'],
      ['FAQ', '/events/Az-CoZ7B6H/faq'],
      ['Bénévoles', '/events/Az-CoZ7B6H/volunteers'],
    ])
  })

  it('omet une section non publiée', () => {
    const labels = g
      .sectionsEvenement('Az-CoZ7B6H', { programme: false, carte: true, faq: false })
      .map((s: { label: string }) => s.label)
    expect(labels).toEqual(['Informations', 'Carte du site'])
  })
})
