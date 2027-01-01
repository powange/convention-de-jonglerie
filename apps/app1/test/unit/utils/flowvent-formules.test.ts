import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import ts from 'typescript'
import { describe, expect, it } from 'vitest'

/*
 * ⚠️ Lu COMME DU TEXTE puis transpilé, et non importé : un fichier TypeScript d'app2 ne se
 * transforme qu'avec le tsconfig que Nuxt génère dans `apps/app2/.nuxt`, absent de la CI d'app1
 * (« Tsconfig not found »). Même raison que offline-cache-flowvent.test.ts.
 */
const APP2 = resolve(__dirname, '../../../../app2')
const lire = (chemin: string) => readFileSync(resolve(APP2, chemin), 'utf8')

const { outputText } = ts.transpileModule(lire('shared/formules.ts'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
})
const f: Record<string, any> = {}
new Function('exports', outputText)(f)

/**
 * Les formules d'abonnement de Flowvent (`apps/app2/shared/formules.ts`) : la grille À LA TAILLE
 * décidée par l'utilisateur le 26/11/2026 (Découverte gratuite, Association, Festival, Grand
 * festival), leurs plafonds, et la règle « alerte à 80 %, tolérance de 10 %, puis plus d'ajout ».
 */
describe('Flowvent — formules à la taille', () => {
  it('tient la grille décidée (centimes TTC)', () => {
    const prix = Object.fromEntries(f.FORMULES.map((x: any) => [x.cle, x.prix]))
    expect(prix).toEqual({
      decouverte: { monthly: 0, annual: 0 },
      association: { monthly: 900, annual: 8400 },
      festival: { monthly: 1900, annual: 18000 },
      grand: { monthly: 3900, annual: 37200 },
    })
    expect(f.prixMensuel('association', 'annual')).toBe(700)
    expect(f.prixMensuel('festival', 'annual')).toBe(1500)
    expect(f.prixMensuel('grand', 'annual')).toBe(3100)
  })

  it('tient les plafonds décidés (null : illimité)', () => {
    const plafonds = Object.fromEntries(f.FORMULES.map((x: any) => [x.cle, x.plafonds]))
    expect(plafonds).toEqual({
      decouverte: { evenements: 1, benevoles: 15, artistes: 5, organisateurs: 2 },
      association: { evenements: 2, benevoles: 75, artistes: 40, organisateurs: 10 },
      festival: { evenements: 5, benevoles: 250, artistes: 100, organisateurs: 25 },
      grand: { evenements: 15, benevoles: 1000, artistes: 200, organisateurs: null },
    })
  })

  it('les plafonds ne baissent jamais en montant de formule', () => {
    for (let i = 1; i < f.FORMULES.length; i++) {
      for (const c of f.COMPTEURS) {
        const avant = f.FORMULES[i - 1].plafonds[c.cle]
        const apres = f.FORMULES[i].plafonds[c.cle]
        expect(
          apres === null || (avant !== null && apres >= avant),
          `${c.cle} en ${f.FORMULES[i].cle}`
        ).toBe(true)
      }
    }
  })

  it('la formule gratuite ne se souscrit pas et ne se remise pas', () => {
    expect(f.CLES_FORMULES).toEqual(['association', 'festival', 'grand'])
    expect(f.estFormulePayante('decouverte')).toBe(false)
    expect(f.estFormulePayante('festival')).toBe(true)
    expect(f.estFormulePayante('integral')).toBe(false)
  })

  it('tolère 10 % au-delà du plafond, arrondi à l’inférieur', () => {
    expect(f.plafondTolere(75)).toBe(82)
    expect(f.plafondTolere(250)).toBe(275)
    expect(f.plafondTolere(3)).toBe(3)
    expect(f.plafondTolere(null)).toBeNull()
  })

  it('accepte un ajout jusqu’à la marge, pas au-delà', () => {
    expect(f.peutAjouter(81, 75)).toBe(true)
    expect(f.peutAjouter(82, 75)).toBe(false)
    expect(f.peutAjouter(80, 75, 3)).toBe(false)
    expect(f.peutAjouter(0, 1)).toBe(true)
    expect(f.peutAjouter(1, 1)).toBe(false)
    expect(f.peutAjouter(10_000, null)).toBe(true)
  })

  it('dit où en est un compteur', () => {
    expect(f.etatQuota(59, 75)).toBe('ok')
    expect(f.etatQuota(60, 75)).toBe('alerte')
    expect(f.etatQuota(75, 75)).toBe('atteint')
    expect(f.etatQuota(78, 75)).toBe('tolerance')
    expect(f.etatQuota(82, 75)).toBe('bloque')
    expect(f.etatQuota(90, 75)).toBe('bloque')
    // Sans marge (petit plafond) : plein, c'est bloqué.
    expect(f.etatQuota(3, 3)).toBe('bloque')
    expect(f.etatQuota(1, null)).toBe('ok')
  })

  it('désigne la plus petite formule payante pour une taille', () => {
    expect(f.formulePourTaille({ benevoles: 40, artistes: 5 })).toBe('association')
    expect(f.formulePourTaille({ benevoles: 40, artistes: 50 })).toBe('festival')
    // Une convention réelle d'app1 : 57 bénévoles, 35 artistes, 9 co-organisateurs.
    expect(f.formulePourTaille({ benevoles: 57, artistes: 35, organisateurs: 9 })).toBe(
      'association'
    )
    expect(f.formulePourTaille({ evenements: 4, benevoles: 50 })).toBe('festival')
    expect(f.formulePourTaille({ benevoles: 600, organisateurs: 15 })).toBe('grand')
    expect(f.formulePourTaille({ benevoles: 5000 })).toBeNull()
  })

  it('désigne la formule supérieure', () => {
    expect(f.formuleSuperieure('decouverte')).toBe('association')
    expect(f.formuleSuperieure('festival')).toBe('grand')
    expect(f.formuleSuperieure('grand')).toBeNull()
  })

  it('propose la formule qui relève vraiment le plafond atteint', () => {
    expect(f.formuleQuiReleve('decouverte', 'evenements')).toBe('association')
    expect(f.formuleQuiReleve('decouverte', 'benevoles')).toBe('association')
    expect(f.formuleQuiReleve('festival', 'organisateurs')).toBe('grand')
    expect(f.formuleQuiReleve('grand', 'benevoles')).toBeNull()
    expect(f.formuleQuiReleve('grand', 'organisateurs')).toBeNull()
  })

  it('dit ce qui ne tient pas dans une formule', () => {
    const plafonds = (cle: string) => f.formule(cle).plafonds
    const grand = { nom: 'Balles', benevoles: 250, artistes: 30, organisateurs: 8 }
    expect(f.depassementsDe(plafonds('festival'), [grand])).toEqual([])
    expect(f.depassementsDe(plafonds('association'), [grand])).toEqual([
      { compteur: 'benevoles', nom: 'Balles', usage: 250, plafond: 75 },
    ])
    // Dans la marge de 10 % : ça tient encore. Au-delà, non.
    expect(f.depassementsDe(plafonds('association'), [{ ...grand, benevoles: 82 }])).toEqual([])
    expect(f.depassementsDe(plafonds('association'), [{ ...grand, benevoles: 83 }])).toHaveLength(1)
    // Le nombre d'événements compte aussi, et l'illimité ne dépasse jamais.
    const petit = { nom: 'Petit', benevoles: 1, artistes: 0, organisateurs: 900 }
    expect(f.depassementsDe(plafonds('grand'), [petit])).toEqual([])
    expect(
      f.depassementsDe(plafonds('decouverte'), [
        { ...petit, organisateurs: 0 },
        { ...petit, organisateurs: 0 },
      ])
    ).toEqual([{ compteur: 'evenements', nom: null, usage: 2, plafond: 1 }])
  })

  it('l’écrit en clair', () => {
    expect(
      f.phraseDepassement({ compteur: 'benevoles', nom: 'Balles', usage: 250, plafond: 75 })
    ).toBe('« Balles » : 250 bénévoles acceptés pour 75 au plus')
    expect(f.phraseDepassement({ compteur: 'evenements', nom: null, usage: 3, plafond: 1 })).toBe(
      '3 événements en cours pour 1 au plus'
    )
  })

  it('laisse la trêve de 2 jours avant le début à 7 jours après la fin', () => {
    const debut = new Date('2027-07-10T10:00:00Z')
    const fin = new Date('2027-07-14T18:00:00Z')
    const le = (d: string) => f.pendantLEvenement(debut, fin, new Date(d))
    expect(le('2027-07-08T09:59:00Z')).toBe(false)
    expect(le('2027-07-08T10:01:00Z')).toBe(true)
    expect(le('2027-07-12T00:00:00Z')).toBe(true)
    expect(le('2027-07-21T17:59:00Z')).toBe(true)
    expect(le('2027-07-21T18:01:00Z')).toBe(false)
    // Sans fin : un jour. Sans début : aucune trêve.
    expect(f.pendantLEvenement(debut, null, new Date('2027-07-18T09:00:00Z'))).toBe(true)
    expect(f.pendantLEvenement(debut, null, new Date('2027-07-18T11:00:00Z'))).toBe(false)
    expect(f.pendantLEvenement(null, fin, new Date('2027-07-12T00:00:00Z'))).toBe(false)
  })

  it('calcule la fin d’une période facturée', () => {
    const debut = new Date('2026-11-27T10:00:00Z')
    expect(f.finDePeriode(debut, 'monthly').toISOString()).toBe('2026-12-27T10:00:00.000Z')
    expect(f.finDePeriode(debut, 'annual').toISOString()).toBe('2027-11-27T10:00:00.000Z')
  })

  it('écrit les prix à la française', () => {
    expect(f.euros(700)).toBe('7\u00a0€')
    expect(f.euros(1250)).toBe('12,50\u00a0€')
  })

  it('la lecture seule repose sur le contexte asynchrone de Nitro', () => {
    // Sans lui, `useEvent()` lève : toute LECTURE d'un événement archivé serait refusée.
    expect(lire('nuxt.config.ts')).toMatch(/asyncContext:\s*true/)
    expect(lire('server/utils/droits-evenement.ts')).toMatch(/useEvent\(\)\.method/)
  })

  it('refuser une formule trop petite et fermer un dépassement sont branchés', () => {
    const paiement = lire('server/api/subscription/checkout.post.ts')
    // Garder sa formule reste possible ; toute autre est vérifiée, avant la moindre écriture.
    expect(paiement).toMatch(/if \(!memeFormule\) await verifierFormuleChoisie\(userId, formule\)/)
    expect(paiement.indexOf('await verifierFormuleChoisie(')).toBeLessThan(
      paiement.indexOf('prisma.$transaction')
    )
    // La trêve se lit avant les deux causes liées à la formule, après l'archivage.
    const droits = lire('server/utils/droits-evenement.ts')
    const ordre = [
      "return 'archive'",
      'if (pendantLEvenement(',
      "return 'surnombre'",
      "? 'depassement'",
    ].map((x) => droits.indexOf(x))
    expect(ordre).not.toContain(-1)
    expect(ordre).toEqual([...ordre].sort((a, b) => a - b))
  })

  it('les quatre points de contrôle des plafonds sont branchés', () => {
    // Un util écrit et testé mais jamais appelé ne limite rien : on vérifie chaque appel. L'alerte,
    // elle, part une fois l'ajout fait.
    expect(lire('server/api/events/index.post.ts')).toMatch(/verifierNouvelEvenement\(/)
    expect(lire('server/api/events/[id]/organizers/index.post.ts')).toMatch(
      /verifierAjout\(eventId, 'organisateurs'[\s\S]*editionOrganizer\.create\([\s\S]*signalerAjout\(eventId, 'organisateurs'/
    )
    expect(lire('server/volunteers/ports/registry.ts')).toMatch(
      /verifierAjout\(eventId, 'benevoles'/
    )
    expect(lire('server/artists/ports/registry.ts')).toMatch(/verifierAjout\(eventId, 'artistes'/)
    const layers = resolve(APP2, '../../layers')
    const benevoles = (c: string) =>
      readFileSync(resolve(layers, 'volunteers/server/api/editions/[id]/volunteers', c), 'utf8')
    for (const c of [
      'add-manually.post.ts',
      'create-user-and-add.post.ts',
      'applications/[applicationId].patch.ts',
    ]) {
      expect(benevoles(c), c).toMatch(
        /quotas\?\.verifierAjoutBenevole\([\s\S]*Application\.(create|update)\([\s\S]*quotas\?\.signalerAjoutBenevole\(/
      )
    }
    const artistes = (c: string) =>
      readFileSync(resolve(layers, 'artists/server/api/editions/[id]', c), 'utf8')
    for (const c of [
      'artists/index.post.ts',
      'shows-call/[showCallId]/applications/[applicationId]/import-performer.post.ts',
    ]) {
      expect(artistes(c), c).toMatch(
        /quotas\?\.verifierAjoutArtiste\([\s\S]*editionArtist\.create\([\s\S]*quotas\?\.signalerAjoutArtiste\(/
      )
    }
  })
})
