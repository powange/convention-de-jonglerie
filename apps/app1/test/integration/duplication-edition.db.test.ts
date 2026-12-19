import bcrypt from 'bcryptjs'
import { describe, it, expect, beforeAll } from 'vitest'

import { copierSectionsEdition } from '../../server/utils/copie-des-sections-d-edition'
import { getEmailHash } from '../../server/utils/email-hash'
import { SECTIONS_DUPLICATION, type ChoixDuplication } from '../../shared/utils/duplication-edition'
import { prismaTest } from '../setup-db'

/**
 * La duplication d'une édition, contre une VRAIE base : les sections cochées partent, chaque lien
 * est rebranché sur les nouveaux identifiants, et ce qui est daté glisse du décalage choisi.
 *
 * Un mock de Prisma ne prouverait rien ici : la difficulté est précisément que chaque copie reçoit
 * un identifiant neuf, et que les liens (tarif → quota, quota → équipe, repas → tarif…) doivent
 * viser CES identifiants et non ceux de la source. Seule une base le montre.
 */
describe.skipIf(!process.env.TEST_WITH_DB)('Duplication d’une édition, au choix', () => {
  const t = Date.now()
  const tout = Object.fromEntries(SECTIONS_DUPLICATION.map((s) => [s, true])) as ChoixDuplication
  // 364 jours : un an, au même jour de la semaine.
  const JOURS = 364

  let sourceId: number
  let ids: {
    zone: number
    equipe: string
    repas: number
    tarif: number
    tarifHelloAsso: number
    quota: number
    article: number
  }

  /** Crée une édition dont l'identifiant est celui de son `Event`, comme le fait l'application. */
  async function creerEdition(conventionId: number, nom: string) {
    const evenement = await prismaTest.event.create({ data: {} })
    return prismaTest.edition.create({
      data: {
        id: evenement.id,
        eventId: evenement.id,
        conventionId,
        name: nom,
        startDate: new Date('2026-06-05T08:00:00Z'),
        endDate: new Date('2026-06-07T20:00:00Z'),
        timezone: 'Europe/Paris',
        addressLine1: '1 rue des Massues',
        city: 'Lyon',
        country: 'France',
        postalCode: '69000',
      },
    })
  }

  beforeAll(async () => {
    const email = `duplication-${t}@example.com`
    const utilisateur = await prismaTest.user.create({
      data: {
        email,
        emailHash: getEmailHash(email),
        password: await bcrypt.hash('Password123!', 10),
        pseudo: `duplication-${t}`,
        isEmailVerified: true,
      },
    })
    const convention = await prismaTest.convention.create({
      data: { name: `Convention duplication ${t}`, authorId: utilisateur.id },
    })
    const source = await creerEdition(convention.id, `Source ${t}`)
    sourceId = source.id

    const zone = await prismaTest.editionZone.create({
      data: {
        editionId: sourceId,
        name: 'Chapiteau',
        color: '#ff0000',
        coordinates: [[45, 4]],
        zoneTypes: [],
      },
    })
    await prismaTest.editionProgramItem.create({
      data: {
        editionId: sourceId,
        title: 'Gala',
        startDateTime: new Date('2026-06-06T19:00:00Z'),
        zoneId: zone.id,
      },
    })
    await prismaTest.workshopLocation.create({
      data: { editionId: sourceId, name: 'Salle A', zoneId: zone.id },
    })

    const equipe = await prismaTest.volunteerTeam.create({
      data: { eventId: sourceId, name: 'Accueil' },
    })
    await prismaTest.volunteerTimeSlot.create({
      data: {
        eventId: sourceId,
        teamId: equipe.id,
        startDateTime: new Date('2026-06-05T07:00:00Z'),
        endDateTime: new Date('2026-06-05T09:00:00Z'),
        delayMinutes: 15,
      },
    })
    const repas = await prismaTest.volunteerMeal.create({
      data: { editionId: sourceId, date: new Date('2026-06-05T00:00:00Z'), mealType: 'LUNCH' },
    })

    const article = await prismaTest.ticketingHandoutItem.create({
      data: { editionId: sourceId, name: 'Bracelet' },
    })
    const quota = await prismaTest.ticketingQuota.create({
      data: { editionId: sourceId, title: 'Places', quantity: 300 },
    })
    const tarif = await prismaTest.ticketingTier.create({
      data: {
        editionId: sourceId,
        name: 'Pass week-end',
        price: 3000,
        validUntil: new Date('2026-06-07T20:00:00Z'),
        quotas: { create: { quotaId: quota.id } },
        handoutItems: { create: { handoutItemId: article.id, quantity: 2 } },
        meals: { create: { mealId: repas.id } },
      },
    })
    const tarifHelloAsso = await prismaTest.ticketingTier.create({
      data: { editionId: sourceId, name: 'Importé', price: 1000, helloAssoTierId: 4242 },
    })
    await prismaTest.editionVolunteerQuota.create({
      data: { editionId: sourceId, quotaId: quota.id, teamId: equipe.id },
    })
    await prismaTest.editionVolunteerHandoutItem.create({
      data: { editionId: sourceId, handoutItemId: article.id, teamId: null },
    })
    await prismaTest.faqEntry.create({
      data: { editionId: sourceId, question: 'Chiens ?', answer: 'En laisse.' },
    })

    ids = {
      zone: zone.id,
      equipe: equipe.id,
      repas: repas.id,
      tarif: tarif.id,
      tarifHelloAsso: tarifHelloAsso.id,
      quota: quota.id,
      article: article.id,
    }
  })

  /** Duplique la source avec `choix`, et rend l'identifiant de la copie. */
  async function dupliquer(choix: ChoixDuplication, jours = JOURS): Promise<number> {
    const source = await prismaTest.edition.findUniqueOrThrow({ where: { id: sourceId } })
    const copie = await creerEdition(source.conventionId, `Copie ${Date.now()}`)
    await prismaTest.$transaction(
      (tx) =>
        copierSectionsEdition({
          tx,
          sourceId,
          copieId: copie.id,
          jours,
          fuseau: 'Europe/Paris',
          choix,
        }),
      { timeout: 60_000 }
    )
    return copie.id
  }

  it('rebranche les liens de la billetterie sur les NOUVEAUX identifiants', async () => {
    const copieId = await dupliquer(tout)

    const tarifs = await prismaTest.ticketingTier.findMany({
      where: { editionId: copieId },
      include: {
        quotas: { include: { quota: true } },
        handoutItems: { include: { handoutItem: true } },
        meals: { include: { meal: true } },
      },
    })
    expect(tarifs).toHaveLength(1)
    const [tarif] = tarifs
    expect(tarif!.id).not.toBe(ids.tarif)
    // Chaque lien vise un objet de la COPIE, pas celui de la source.
    expect(tarif!.quotas[0]!.quota.editionId).toBe(copieId)
    expect(tarif!.handoutItems[0]!.handoutItem.editionId).toBe(copieId)
    expect(tarif!.handoutItems[0]!.quantity).toBe(2)
    expect(tarif!.meals[0]!.meal.editionId).toBe(copieId)
  })

  it('ne recopie pas un tarif importé de HelloAsso', async () => {
    const copieId = await dupliquer(tout)
    const importes = await prismaTest.ticketingTier.count({
      where: { editionId: copieId, name: 'Importé' },
    })
    expect(importes).toBe(0)
  })

  it('décale ce qui est daté, à heure murale constante', async () => {
    const copieId = await dupliquer(tout)

    const creneau = await prismaTest.volunteerTimeSlot.findFirstOrThrow({
      where: { eventId: copieId },
    })
    // 07:00 UTC le 5 juin 2026 (9 h à Paris, heure d'été) → 4 juin 2027, toujours 9 h à Paris.
    expect(creneau.startDateTime.toISOString()).toBe('2027-06-04T07:00:00.000Z')
    // Le retard constaté le jour même ne suit pas.
    expect(creneau.delayMinutes).toBeNull()

    const repas = await prismaTest.volunteerMeal.findFirstOrThrow({ where: { editionId: copieId } })
    expect(repas.date.toISOString()).toBe('2027-06-04T00:00:00.000Z')

    const tarif = await prismaTest.ticketingTier.findFirstOrThrow({ where: { editionId: copieId } })
    expect(tarif.validUntil!.toISOString()).toBe('2027-06-06T20:00:00.000Z')
  })

  it('garde les dates quand le décalage est nul', async () => {
    const copieId = await dupliquer(tout, 0)
    const creneau = await prismaTest.volunteerTimeSlot.findFirstOrThrow({
      where: { eventId: copieId },
    })
    expect(creneau.startDateTime.toISOString()).toBe('2026-06-05T07:00:00.000Z')
  })

  it('rattache le créneau, le quota d’équipe et le programme aux objets de la copie', async () => {
    const copieId = await dupliquer(tout)

    const equipe = await prismaTest.volunteerTeam.findFirstOrThrow({ where: { eventId: copieId } })
    expect(equipe.id).not.toBe(ids.equipe)
    const creneau = await prismaTest.volunteerTimeSlot.findFirstOrThrow({
      where: { eventId: copieId },
    })
    expect(creneau.teamId).toBe(equipe.id)

    const quotaEquipe = await prismaTest.editionVolunteerQuota.findFirstOrThrow({
      where: { editionId: copieId },
    })
    expect(quotaEquipe.teamId).toBe(equipe.id)

    const zone = await prismaTest.editionZone.findFirstOrThrow({ where: { editionId: copieId } })
    const element = await prismaTest.editionProgramItem.findFirstOrThrow({
      where: { editionId: copieId },
    })
    expect(element.zoneId).toBe(zone.id)
    const lieu = await prismaTest.workshopLocation.findFirstOrThrow({
      where: { editionId: copieId },
    })
    expect(lieu.zoneId).toBe(zone.id)
  })

  it('sans les équipes, abandonne le quota D’ÉQUIPE mais garde l’article « pour tous »', async () => {
    const copieId = await dupliquer({ ...tout, equipesBenevoles: false })

    expect(await prismaTest.volunteerTeam.count({ where: { eventId: copieId } })).toBe(0)
    // Le quota visait une équipe précise, absente de la copie : il ne doit pas viser celle de la
    // source.
    expect(await prismaTest.editionVolunteerQuota.count({ where: { editionId: copieId } })).toBe(0)
    // L'article « pour tous les bénévoles » (`teamId` nul) ne dépend d'aucune équipe.
    expect(
      await prismaTest.editionVolunteerHandoutItem.count({
        where: { editionId: copieId, teamId: null },
      })
    ).toBe(1)
  })

  it('sans la carte, le programme garde ses éléments mais perd leur zone', async () => {
    const copieId = await dupliquer({ ...tout, carte: false })

    expect(await prismaTest.editionZone.count({ where: { editionId: copieId } })).toBe(0)
    const element = await prismaTest.editionProgramItem.findFirstOrThrow({
      where: { editionId: copieId },
    })
    expect(element.zoneId).toBeNull()
  })

  it('ne recopie RIEN d’une section décochée', async () => {
    const aucune = Object.fromEntries(
      SECTIONS_DUPLICATION.map((s) => [s, false])
    ) as ChoixDuplication
    const copieId = await dupliquer(aucune)

    const [tarifs, faq, equipes, zones] = await Promise.all([
      prismaTest.ticketingTier.count({ where: { editionId: copieId } }),
      prismaTest.faqEntry.count({ where: { editionId: copieId } }),
      prismaTest.volunteerTeam.count({ where: { eventId: copieId } }),
      prismaTest.editionZone.count({ where: { editionId: copieId } }),
    ])
    expect({ tarifs, faq, equipes, zones }).toEqual({ tarifs: 0, faq: 0, equipes: 0, zones: 0 })
  })

  it('laisse la source intacte', async () => {
    await dupliquer(tout)
    expect(await prismaTest.ticketingTier.count({ where: { editionId: sourceId } })).toBe(2)
    expect(await prismaTest.volunteerTimeSlot.count({ where: { eventId: sourceId } })).toBe(1)
  })
})
