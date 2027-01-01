import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'

import ts from 'typescript'
import { beforeEach, describe, expect, it } from 'vitest'

/*
 * ⚠️ Lu COMME DU TEXTE puis transpilé, et non importé : un fichier TypeScript d'app2 ne se
 * transforme qu'avec le tsconfig que Nuxt génère dans `apps/app2/.nuxt`, absent de la CI d'app1.
 * Ici, les modules d'app2 se chargent entre eux ; seuls la base, les courriels et Nitro sont
 * remplacés.
 */
const APP2 = resolve(__dirname, '../../../../app2')

const etat = {
  methode: 'POST',
  admin: false,
  evenement: {} as Record<string, any>,
  /** Taille de l'événement 1. */
  taille: { benevoles: 0, artistes: 0, organisateurs: 0 },
  enCours: 1,
}

const prisma = {
  event: {
    findUnique: async () => etat.evenement,
    count: async () => etat.enCours,
    findMany: async () =>
      Array.from({ length: etat.enCours }, () => ({
        name: 'Balles',
        _count: {
          volunteerApplications: etat.taille.benevoles,
          artists: etat.taille.artistes,
          editionOrganizers: etat.taille.organisateurs,
        },
      })),
  },
  user: { findUnique: async () => ({ isGlobalAdmin: etat.admin }) },
  editionOrganizer: { findFirst: async () => null, count: async () => etat.taille.organisateurs },
  editionVolunteerApplication: { count: async () => etat.taille.benevoles },
  editionArtist: { count: async () => etat.taille.artistes },
}

const remplaces: Record<string, unknown> = {
  h3: { createError: (e: any) => Object.assign(new Error(e.message), e) },
  'nitropack/runtime': { useEvent: () => ({ method: etat.methode }) },
  './prisma': { __esModule: true, default: prisma },
  './emailService': { getSiteUrl: () => '', sendEmail: async () => true },
}
const charges: Record<string, any> = {}
function charger(chemin: string): any {
  if (charges[chemin]) return charges[chemin]
  const { outputText } = ts.transpileModule(readFileSync(`${chemin}.ts`, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  })
  const exports: any = (charges[chemin] = {})
  // `prisma` : Nitro l'importe d'office, certains fichiers ne le déclarent donc pas.
  new Function('exports', 'require', 'prisma', outputText)(
    exports,
    (m: string) => remplaces[m] ?? charger(resolve(dirname(chemin), m)),
    prisma
  )
  return exports
}
const droits = charger(resolve(APP2, 'server/utils/droits-evenement'))
const quotas = charger(resolve(APP2, 'server/utils/quotas'))

const dansJours = (n: number) => new Date(Date.now() + n * 24 * 60 * 60 * 1000)
const abonne = (formule: string, fin = dansJours(20)) => ({
  subscription: { status: 'active', formule, currentPeriodEnd: fin },
})

/**
 * Ce que devient la gestion d'un événement Flowvent quand il dépasse la formule de son
 * propriétaire (décision du 27/12/2026) : lecture seule, sauf pendant l'événement.
 */
describe('Flowvent — dépassement de la formule', () => {
  beforeEach(() => {
    etat.methode = 'POST'
    etat.admin = false
    etat.enCours = 1
    etat.taille = { benevoles: 250, artistes: 30, organisateurs: 8 }
    etat.evenement = {
      ownerId: 7,
      archivedAt: null,
      startDate: dansJours(60),
      endDate: dansJours(63),
      owner: abonne('festival'),
    }
  })
  const raison = () => droits.lectureSeuleDeLEvenement(1)

  it('reste ouverte tant que l’abonnement couvre l’événement', async () => {
    expect(await raison()).toBeNull()
  })

  it('passe en lecture seule quand l’abonnement est terminé', async () => {
    etat.evenement.owner = abonne('festival', dansJours(-1))
    expect(await raison()).toBe('depassement')
    // Le propriétaire n'écrit plus, mais il lit toujours, et peut toujours archiver ou supprimer.
    const enEcriture = await droits.droitsSurEvenement(1, 7)
    expect(enEcriture).toMatchObject({ benevoles: false, voir: true, supprimer: true })
    etat.methode = 'GET'
    expect((await droits.droitsSurEvenement(1, 7)).benevoles).toBe(true)
  })

  it('ne gêne pas un petit événement en formule gratuite', async () => {
    etat.evenement.owner = { subscription: null }
    etat.taille = { benevoles: 15, artistes: 5, organisateurs: 2 }
    expect(await raison()).toBeNull()
  })

  it('ne bloque jamais en plein événement, ni pour le nombre d’événements', async () => {
    etat.evenement.owner = { subscription: null }
    etat.evenement.startDate = dansJours(-1)
    etat.evenement.endDate = dansJours(2)
    expect(await raison()).toBeNull()
    etat.enCours = 3
    expect(await raison()).toBeNull()
    // L'archivage, lui, est un choix : il tient toujours.
    etat.evenement.archivedAt = new Date()
    expect(await raison()).toBe('archive')
  })

  it('refuse une formule trop petite, et accepte celle qui convient', async () => {
    await expect(quotas.verifierFormuleChoisie(7, 'association')).rejects.toMatchObject({
      status: 409,
      message:
        'La formule Association est trop petite pour vos événements en cours. « Balles » : 250 bénévoles acceptés pour 75 au plus.',
    })
    await expect(quotas.verifierFormuleChoisie(7, 'festival')).resolves.toBeUndefined()
  })

  it('laisse passer un administrateur', async () => {
    etat.admin = true
    await expect(quotas.verifierFormuleChoisie(7, 'association')).resolves.toBeUndefined()
  })
})
