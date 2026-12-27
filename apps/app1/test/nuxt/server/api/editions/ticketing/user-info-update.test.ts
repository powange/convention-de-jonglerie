import { describe, it, expect, vi, beforeEach } from 'vitest'

import { updateUserInfo } from '../../../../../../server/utils/editions/ticketing/user-info-update'

const prismaMock = (globalThis as any).prisma

/**
 * Ce que le guichet écrit sur le compte d'une personne en validant son entrée.
 *
 * Le compte est commun à tous les événements : on ne CORRIGE que celui qui n'a jamais servi et
 * n'est connu que d'ici ; sur les autres, on COMPLÈTE.
 *
 * Le cas qui compte le plus est celui où RIEN ne change : l'écran renvoie tous les champs à chaque
 * validation, et un refus de trop arrêterait la file entière.
 */
describe('updateUserInfo', () => {
  const EVENEMENT = 3
  const JAMAIS_ACTIVE = {
    id: 7,
    email: 'alicee@exemple.fr',
    prenom: 'Alicee',
    nom: 'Durand',
    phone: null,
    password: null,
    isEmailVerified: false,
    googleId: null,
    facebookId: null,
  }
  const EN_USAGE = {
    ...JAMAIS_ACTIVE,
    id: 8,
    email: 'bob@exemple.fr',
    prenom: 'Bob',
    nom: null,
    password: 'empreinte',
    isEmailVerified: true,
  }
  const ecritures = () => prismaMock.user.update.mock.calls.map(([a]: any) => a)

  beforeEach(() => {
    vi.clearAllMocks()
    prismaMock.user.findFirst.mockResolvedValue(null)
    prismaMock.user.update.mockResolvedValue({})
    prismaMock.editionVolunteerApplication.findMany.mockResolvedValue([])
    prismaMock.editionArtist.findMany.mockResolvedValue([])
    prismaMock.editionOrganizer.findMany.mockResolvedValue([])
  })

  it('corrige tout sur un compte jamais activé, connu de ce seul événement', async () => {
    prismaMock.user.findMany.mockResolvedValue([JAMAIS_ACTIVE])

    await updateUserInfo(EVENEMENT, [7], { firstName: 'Alice', email: 'alice@exemple.fr' })

    expect(ecritures()).toHaveLength(1)
    expect(ecritures()[0]).toMatchObject({
      where: { id: 7 },
      data: { prenom: 'Alice', email: 'alice@exemple.fr' },
    })
    // L'empreinte du gravatar suit l'adresse.
    expect(ecritures()[0].data.emailHash).toBeTruthy()
  })

  it('refuse l’adresse, et ne réécrit pas le nom, si un autre événement connaît la personne', async () => {
    prismaMock.user.findMany.mockResolvedValue([JAMAIS_ACTIVE])
    prismaMock.editionOrganizer.findMany.mockResolvedValue([{ organizer: { userId: 7 } }])

    await expect(
      updateUserInfo(EVENEMENT, [7], { email: 'alice@exemple.fr' })
    ).rejects.toMatchObject({ statusCode: 403 })
    await updateUserInfo(EVENEMENT, [7], { firstName: 'Autre' })

    expect(ecritures()).toEqual([])
    // C'est bien ailleurs que dans cet événement qu'on a regardé.
    expect(prismaMock.editionOrganizer.findMany.mock.calls[0][0].where.editionId).toEqual({
      not: EVENEMENT,
    })
  })

  it.each([
    ['vérifiée', { isEmailVerified: true }],
    ['protégée par un mot de passe', { password: 'empreinte' }],
    ['liée à Google', { googleId: 'g' }],
    ['liée à Facebook', { facebookId: 'f' }],
  ])('refuse de changer l’adresse d’un compte %s', async (_nom, marque) => {
    prismaMock.user.findMany.mockResolvedValue([{ ...JAMAIS_ACTIVE, ...marque }])

    await expect(
      updateUserInfo(EVENEMENT, [7], { email: 'autre@exemple.fr' })
    ).rejects.toMatchObject({ statusCode: 403 })
    expect(ecritures()).toEqual([])
  })

  it('complète un compte en usage sans réécrire ce qu’il porte', async () => {
    prismaMock.user.findMany.mockResolvedValue([EN_USAGE])

    await updateUserInfo(EVENEMENT, [8], {
      firstName: 'Robert',
      lastName: 'Martin',
      email: '  BOB@Exemple.FR ',
      phone: '0600000000',
    })

    expect(ecritures()).toEqual([
      { where: { id: 8 }, data: { nom: 'Martin', phone: '0600000000' } },
    ])
  })

  it('laisse passer une validation ordinaire, sans rien écrire ni chercher de doublon', async () => {
    prismaMock.user.findMany.mockResolvedValue([EN_USAGE])

    await updateUserInfo(EVENEMENT, [8], {
      firstName: 'Bob',
      lastName: null,
      email: 'bob@exemple.fr',
      phone: null,
    })

    expect(ecritures()).toEqual([])
    expect(prismaMock.user.findFirst).not.toHaveBeenCalled()
  })

  it('complète chacun selon ce qui lui manque, dans un groupe', async () => {
    prismaMock.user.findMany.mockResolvedValue([EN_USAGE, { ...EN_USAGE, id: 9, nom: 'Petit' }])

    await updateUserInfo(EVENEMENT, [8, 9], { lastName: 'Martin' })

    expect(ecritures()).toEqual([{ where: { id: 8 }, data: { nom: 'Martin' } }])
  })

  it('refuse toujours une adresse déjà prise par quelqu’un d’autre', async () => {
    prismaMock.user.findMany.mockResolvedValue([JAMAIS_ACTIVE])
    prismaMock.user.findFirst.mockResolvedValue({ id: 99 })

    await expect(
      updateUserInfo(EVENEMENT, [7], { email: 'occupe@exemple.fr' })
    ).rejects.toMatchObject({ statusCode: 409 })
  })

  it('bloque le lot entier si UN seul compte refuse l’adresse', async () => {
    prismaMock.user.findMany.mockResolvedValue([JAMAIS_ACTIVE, EN_USAGE])

    await expect(
      updateUserInfo(EVENEMENT, [7, 8], { email: 'autre@exemple.fr' })
    ).rejects.toMatchObject({ statusCode: 403 })
    expect(ecritures()).toEqual([])
  })

  it('ne touche à rien quand le bloc est vide', async () => {
    await updateUserInfo(EVENEMENT, [7], {})
    expect(prismaMock.user.findMany).not.toHaveBeenCalled()
  })
})
