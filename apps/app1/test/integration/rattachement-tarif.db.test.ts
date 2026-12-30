import bcrypt from 'bcryptjs'
import { beforeAll, describe, expect, it } from 'vitest'

import { rattacherTarif } from '../../../../layers/ticketing/server/utils/editions/ticketing/rattachement-tarif'
import { getEmailHash } from '../../server/utils/email-hash'
import { prismaTest } from '../setup-db'

/**
 * Le rattachement d'un tarif manuel, contre une VRAIE base : seule elle montre les index uniques et
 * les suppressions en cascade, qui décident de ce qui survit au tarif supprimé.
 */
describe.skipIf(!process.env.TEST_WITH_DB)('Rattachement d’un tarif manuel', () => {
  const t = Date.now()
  let editionId: number
  let numeroHelloAsso = 0

  const rattacher = (manuelId: number, importeId: number, edition = editionId) =>
    prismaTest.$transaction((tx) => rattacherTarif(tx as any, edition, manuelId, importeId))

  const creerTarif = (donnees: Record<string, unknown> = {}) =>
    prismaTest.ticketingTier.create({
      data: { editionId, name: 'Pass', price: 2500, ...donnees } as any,
    })
  const creerImporte = (donnees: Record<string, unknown> = {}) =>
    creerTarif({ helloAssoTierId: ++numeroHelloAsso, price: 3000, ...donnees })
  const creerQuota = (title: string) =>
    prismaTest.ticketingQuota.create({ data: { editionId, title, quantity: 10 } })
  const creerLigne = (tierId: number) =>
    prismaTest.treasuryEntry.create({
      data: {
        editionId,
        kind: 'INCOME',
        title: 'Entrées',
        amount: 0,
        tiers: { create: { tierId } },
      } as any,
    })

  beforeAll(async () => {
    const email = `rattachement-${t}@example.com`
    const auteur = await prismaTest.user.create({
      data: {
        email,
        emailHash: getEmailHash(email),
        password: await bcrypt.hash('Password123!', 4),
        pseudo: `rattachement-${t}`,
        isEmailVerified: true,
      },
    })
    const convention = await prismaTest.convention.create({
      data: { name: `Convention rattachement ${t}`, authorId: auteur.id },
    })
    const evenement = await prismaTest.event.create({ data: {} })
    editionId = evenement.id
    await prismaTest.edition.create({
      data: {
        id: evenement.id,
        eventId: evenement.id,
        conventionId: convention.id,
        name: 'Rattachement',
        startDate: new Date('2027-06-05T08:00:00Z'),
        endDate: new Date('2027-06-07T20:00:00Z'),
        addressLine1: '1 rue des Massues',
        city: 'Lyon',
        country: 'France',
        postalCode: '69000',
      },
    })
  })

  it('passe billets et réglages au tarif HelloAsso, sans toucher à ce qu’il porte déjà', async () => {
    const [commun, propre] = [await creerQuota('Commun'), await creerQuota('Propre')]
    const article = await prismaTest.ticketingHandoutItem.create({
      data: { editionId, name: `Bracelet ${t}` },
    })
    const repas = await prismaTest.volunteerMeal.create({
      data: {
        editionId,
        date: new Date('2027-06-05'),
        mealType: 'LUNCH',
        phases: ['EVENT'],
      } as any,
    })
    const debut = new Date('2027-06-05T10:00:00Z')
    const manuel = await creerTarif({
      validFrom: debut,
      countAsParticipant: false,
      position: 3,
      quotas: { create: [{ quotaId: commun.id }, { quotaId: propre.id }] },
      handoutItems: { create: { handoutItemId: article.id, quantity: 5 } },
      meals: { create: { mealId: repas.id } },
    })
    const importe = await creerImporte({
      quotas: { create: { quotaId: commun.id } },
      handoutItems: { create: { handoutItemId: article.id, quantity: 2 } },
    })
    await creerLigne(manuel.id)
    const commande = await prismaTest.ticketingOrder.create({
      data: {
        editionId,
        payerFirstName: 'A',
        payerLastName: 'B',
        payerEmail: 'a@example.com',
        amount: 2500,
        status: 'Processed',
        orderDate: new Date(),
        items: { create: { tierId: manuel.id, amount: 2500, state: 'Processed' } },
      },
      include: { items: true },
    })

    await rattacher(manuel.id, importe.id)

    expect(await prismaTest.ticketingTier.findUnique({ where: { id: manuel.id } })).toBeNull()
    const apres = await prismaTest.ticketingTier.findUniqueOrThrow({
      where: { id: importe.id },
      include: { quotas: true, handoutItems: true, meals: true, treasuryEntries: true },
    })
    expect(apres).toMatchObject({
      price: 3000,
      helloAssoTierId: importe.helloAssoTierId,
      validFrom: debut,
      countAsParticipant: false,
      position: 3,
    })
    expect(apres.quotas.map((q) => q.quotaId).sort()).toEqual([commun.id, propre.id].sort())
    expect(apres.handoutItems.map((h) => h.quantity)).toEqual([2])
    expect(apres.meals).toHaveLength(1)
    expect(apres.treasuryEntries).toHaveLength(1)

    const billet = await prismaTest.ticketingOrderItem.findUniqueOrThrow({
      where: { id: commande.items[0]!.id },
    })
    expect(billet).toMatchObject({ tierId: importe.id, amount: 2500 })
  })

  it('refuse deux lignes de trésorerie différentes, et ne change rien', async () => {
    const [manuel, importe] = [await creerTarif(), await creerImporte()]
    await creerLigne(manuel.id)
    await creerLigne(importe.id)

    await expect(rattacher(manuel.id, importe.id)).rejects.toMatchObject({ statusCode: 409 })
    expect(await prismaTest.ticketingTier.count({ where: { id: manuel.id } })).toBe(1)
  })

  it('refuse un tarif d’un autre événement, et deux tarifs de même origine', async () => {
    const [manuel, autre, importe] = [await creerTarif(), await creerTarif(), await creerImporte()]
    await expect(rattacher(manuel.id, importe.id, editionId + 1)).rejects.toMatchObject({
      statusCode: 404,
    })
    await expect(rattacher(manuel.id, autre.id)).rejects.toMatchObject({ statusCode: 400 })
    await expect(rattacher(importe.id, manuel.id)).rejects.toMatchObject({ statusCode: 400 })
  })
})
