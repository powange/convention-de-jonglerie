import type { Prisma } from '#server/types/prisma'

import { decalerDate, type ChoixDuplication } from '~~/shared/utils/duplication-edition'

type Tx = Prisma.TransactionClient

/**
 * Ce qu'il faut pour recopier les sections d'une édition dans sa copie.
 *
 * `jours` décale tout ce qui est daté (créneaux, repas, validité des tarifs, programme) ; 0 garde
 * les dates de l'original.
 */
export interface ContexteCopieEdition {
  tx: Tx
  sourceId: number
  copieId: number
  jours: number
  fuseau: string
  choix: ChoixDuplication
}

/** Ancien identifiant → nouvel identifiant, pour rebrancher les liens dans la copie. */
type Correspondance<K> = Map<K, K>

/**
 * Ne garde que les liens dont les DEUX bouts ont été recopiés.
 *
 * Un lien vers un tarif HelloAsso (jamais recopié) ou vers une équipe dont on n'a pas voulu ne
 * doit pas survivre en pointant vers la source : il désignerait un objet d'une autre édition.
 */
function rebrancher<L, A, B>(
  liens: L[],
  gauche: (lien: L) => A,
  droite: (lien: L) => B,
  mapGauche: Correspondance<A>,
  mapDroite: Correspondance<B>
): Array<{ lien: L; a: A; b: B }> {
  const resultat: Array<{ lien: L; a: A; b: B }> = []
  for (const lien of liens) {
    const a = mapGauche.get(gauche(lien))
    const b = mapDroite.get(droite(lien))
    if (a !== undefined && b !== undefined) resultat.push({ lien, a, b })
  }
  return resultat
}

/**
 * Une cible facultative (`null` = « tous ») : `null` reste `null`, un identifiant n'est gardé que
 * s'il a été recopié. Renvoie `undefined` quand le lien doit être abandonné.
 */
function cibleFacultative<K>(id: K | null, map: Correspondance<K>): K | null | undefined {
  if (id === null) return null
  return map.get(id)
}

/**
 * Recopie, dans la transaction, chaque section cochée de l'édition source vers sa copie.
 *
 * L'ordre compte : la carte avant le programme et les lieux d'ateliers qui y renvoient ; les
 * équipes, les repas et les organisateurs avant la billetterie, dont les quotas et les articles
 * à remettre les désignent.
 *
 * ⚠️ RIEN de ce qui appartient aux PERSONNES n'est recopié — bénévoles inscrits, affectations,
 * commandes, artistes, choix de repas, validations d'entrée. Ce sont les données d'une édition
 * qui a eu lieu ; la copie en prépare une autre.
 */
export async function copierSectionsEdition(ctx: ContexteCopieEdition): Promise<void> {
  const { tx, sourceId, copieId, jours, fuseau, choix } = ctx
  const decaler = <T extends Date | null>(d: T) => decalerDate(d, jours, fuseau) as T

  // ── Carte ────────────────────────────────────────────────────────────────────────────────
  const zones: Correspondance<number> = new Map()
  const marqueurs: Correspondance<number> = new Map()
  if (choix.carte) {
    const [sourceZones, sourceMarqueurs] = await Promise.all([
      tx.editionZone.findMany({
        where: { editionId: sourceId },
        select: {
          id: true,
          name: true,
          description: true,
          color: true,
          coordinates: true,
          zoneTypes: true,
          order: true,
        },
      }),
      tx.editionMarker.findMany({
        where: { editionId: sourceId },
        select: {
          id: true,
          name: true,
          description: true,
          color: true,
          latitude: true,
          longitude: true,
          markerTypes: true,
          order: true,
        },
      }),
    ])
    for (const { id, ...zone } of sourceZones) {
      const creee = await tx.editionZone.create({
        data: {
          ...zone,
          coordinates: zone.coordinates as Prisma.InputJsonValue,
          zoneTypes: zone.zoneTypes as Prisma.InputJsonValue,
          editionId: copieId,
        },
        select: { id: true },
      })
      zones.set(id, creee.id)
    }
    for (const { id, ...marqueur } of sourceMarqueurs) {
      const cree = await tx.editionMarker.create({
        data: {
          ...marqueur,
          markerTypes: marqueur.markerTypes as Prisma.InputJsonValue,
          editionId: copieId,
        },
        select: { id: true },
      })
      marqueurs.set(id, cree.id)
    }
  }

  // ── Programme ────────────────────────────────────────────────────────────────────────────
  if (choix.programme) {
    const elements = await tx.editionProgramItem.findMany({
      where: { editionId: sourceId },
      select: {
        title: true,
        description: true,
        startDateTime: true,
        endDateTime: true,
        locationName: true,
        zoneId: true,
        markerId: true,
        isPublic: true,
      },
    })
    if (elements.length) {
      await tx.editionProgramItem.createMany({
        data: elements.map((e) => ({
          ...e,
          editionId: copieId,
          startDateTime: decaler(e.startDateTime),
          endDateTime: decaler(e.endDateTime),
          // Sans la carte, le lieu nommé reste ; le rattachement à une zone disparaît.
          zoneId: e.zoneId === null ? null : (zones.get(e.zoneId) ?? null),
          markerId: e.markerId === null ? null : (marqueurs.get(e.markerId) ?? null),
        })),
      })
    }
  }

  // ── Lieux d'ateliers ─────────────────────────────────────────────────────────────────────
  if (choix.ateliers) {
    const lieux = await tx.workshopLocation.findMany({
      where: { editionId: sourceId },
      select: { name: true, zoneId: true, markerId: true },
    })
    if (lieux.length) {
      await tx.workshopLocation.createMany({
        data: lieux.map((l) => ({
          name: l.name,
          editionId: copieId,
          zoneId: l.zoneId === null ? null : (zones.get(l.zoneId) ?? null),
          markerId: l.markerId === null ? null : (marqueurs.get(l.markerId) ?? null),
        })),
      })
    }
  }

  // ── FAQ ──────────────────────────────────────────────────────────────────────────────────
  if (choix.faq) {
    const questions = await tx.faqEntry.findMany({
      where: { editionId: sourceId },
      select: { question: true, answer: true, isPublic: true, displayOrder: true },
    })
    if (questions.length) {
      await tx.faqEntry.createMany({
        data: questions.map((q) => ({ ...q, editionId: copieId })),
      })
    }
  }

  // ── Stock : groupes et étiquettes, sans le matériel ──────────────────────────────────────
  if (choix.stock) {
    const [groupes, etiquettes] = await Promise.all([
      tx.stockGroup.findMany({
        where: { editionId: sourceId },
        select: { name: true, description: true, reservationsEnabled: true, displayOrder: true },
      }),
      tx.stockTag.findMany({
        where: { editionId: sourceId },
        select: { name: true, color: true, displayOrder: true },
      }),
    ])
    if (groupes.length) {
      await tx.stockGroup.createMany({ data: groupes.map((g) => ({ ...g, editionId: copieId })) })
    }
    if (etiquettes.length) {
      await tx.stockTag.createMany({ data: etiquettes.map((e) => ({ ...e, editionId: copieId })) })
    }
  }

  // ── Tâches : les groupes, sans les tâches ────────────────────────────────────────────────
  if (choix.taches) {
    const groupes = await tx.taskGroup.findMany({
      where: { editionId: sourceId },
      select: { name: true, description: true, displayOrder: true },
    })
    if (groupes.length) {
      await tx.taskGroup.createMany({ data: groupes.map((g) => ({ ...g, editionId: copieId })) })
    }
  }

  // ── Trésorerie : codes et bénéficiaires, sans les écritures ──────────────────────────────
  if (choix.tresorerie) {
    const [codes, beneficiaires] = await Promise.all([
      tx.treasurySourceCode.findMany({
        where: { editionId: sourceId },
        select: { source: true, codeId: true },
      }),
      tx.treasuryPayee.findMany({
        where: { editionId: sourceId },
        select: { label: true, iban: true, bic: true, notes: true },
      }),
    ])
    // Les codes appartiennent à la CONVENTION : la copie, de la même convention, y renvoie tels
    // quels.
    if (codes.length) {
      await tx.treasurySourceCode.createMany({
        data: codes.map((c) => ({ ...c, editionId: copieId })),
      })
    }
    if (beneficiaires.length) {
      await tx.treasuryPayee.createMany({
        data: beneficiaires.map((b) => ({ ...b, editionId: copieId })),
      })
    }
  }

  // ── Organisateurs et leurs droits ────────────────────────────────────────────────────────
  const organisateurs: Correspondance<number> = new Map()
  if (choix.organisateurs) {
    const [rattachements, droits] = await Promise.all([
      tx.editionOrganizer.findMany({
        where: { editionId: sourceId },
        select: { id: true, organizerId: true },
      }),
      tx.editionOrganizerPermission.findMany({
        where: { editionId: sourceId },
        omit: { id: true, editionId: true },
      }),
    ])
    // Ni dates d'arrivée et de départ, ni QR code, ni validation d'entrée : elles décrivent la
    // présence de quelqu'un à l'édition passée.
    for (const r of rattachements) {
      const cree = await tx.editionOrganizer.create({
        data: { editionId: copieId, organizerId: r.organizerId },
        select: { id: true },
      })
      organisateurs.set(r.id, cree.id)
    }
    if (droits.length) {
      await tx.editionOrganizerPermission.createMany({
        data: droits.map((d) => ({ ...d, editionId: copieId })),
      })
    }
  }

  // ── Équipes et créneaux de bénévoles, sans les bénévoles ─────────────────────────────────
  const equipes: Correspondance<string> = new Map()
  if (choix.equipesBenevoles) {
    const sourceEquipes = await tx.volunteerTeam.findMany({
      where: { eventId: sourceId },
      omit: { eventId: true, createdAt: true, updatedAt: true },
    })
    for (const { id, ...equipe } of sourceEquipes) {
      const creee = await tx.volunteerTeam.create({
        data: { ...equipe, eventId: copieId },
        select: { id: true },
      })
      equipes.set(id, creee.id)
    }
    const creneaux = await tx.volunteerTimeSlot.findMany({
      where: { eventId: sourceId },
      select: {
        teamId: true,
        title: true,
        description: true,
        startDateTime: true,
        endDateTime: true,
        maxVolunteers: true,
      },
    })
    if (creneaux.length) {
      await tx.volunteerTimeSlot.createMany({
        data: creneaux.map((c) => ({
          ...c,
          eventId: copieId,
          teamId: c.teamId === null ? null : (equipes.get(c.teamId) ?? null),
          startDateTime: decaler(c.startDateTime),
          endDateTime: decaler(c.endDateTime),
          // `delayMinutes` n'est pas recopié : c'est un retard constaté le jour même.
        })),
      })
    }
  }

  // ── Repas ────────────────────────────────────────────────────────────────────────────────
  const repas: Correspondance<number> = new Map()
  if (choix.repas) {
    const sourceRepas = await tx.volunteerMeal.findMany({
      where: { editionId: sourceId },
      select: { id: true, date: true, mealType: true, enabled: true, phases: true },
    })
    for (const { id, ...r } of sourceRepas) {
      const cree = await tx.volunteerMeal.create({
        data: {
          ...r,
          phases: r.phases as Prisma.InputJsonValue,
          editionId: copieId,
          // Colonne `@db.Date` : minuit UTC, à décaler en UTC pour ne pas changer de jour.
          date: decalerDate(r.date, jours, 'UTC'),
        },
        select: { id: true },
      })
      repas.set(id, cree.id)
    }
  }

  if (choix.billetterie) {
    await copierBilletterie(ctx, { equipes, repas, organisateurs })
  }
}

/**
 * La billetterie : articles à remettre, quotas, champs personnalisés, tarifs et options, puis
 * tous les liens qui les relient entre eux et aux équipes, repas et organisateurs recopiés.
 *
 * ⚠️ Seuls les tarifs, options et champs SAISIS ICI partent. Ceux importés de HelloAsso
 * appartiennent au formulaire de l'édition source : la copie les réimportera du sien.
 */
async function copierBilletterie(
  { tx, sourceId, copieId, jours, fuseau }: ContexteCopieEdition,
  liees: {
    equipes: Correspondance<string>
    repas: Correspondance<number>
    organisateurs: Correspondance<number>
  }
): Promise<void> {
  const decaler = <T extends Date | null>(d: T) => decalerDate(d, jours, fuseau) as T

  const [articlesSource, quotasSource, champsSource, tarifsSource, optionsSource] =
    await Promise.all([
      tx.ticketingHandoutItem.findMany({
        where: { editionId: sourceId },
        select: { id: true, name: true, cumulative: true },
      }),
      tx.ticketingQuota.findMany({
        where: { editionId: sourceId },
        select: { id: true, title: true, description: true, quantity: true, position: true },
      }),
      tx.ticketingTierCustomField.findMany({
        where: { editionId: sourceId, helloAssoCustomFieldId: null },
        select: { id: true, label: true, type: true, isRequired: true, values: true },
      }),
      tx.ticketingTier.findMany({
        where: { editionId: sourceId, helloAssoTierId: null },
        omit: {
          editionId: true,
          externalTicketingId: true,
          helloAssoTierId: true,
          createdAt: true,
          updatedAt: true,
        },
      }),
      tx.ticketingOption.findMany({
        where: { editionId: sourceId, helloAssoOptionId: null },
        select: {
          id: true,
          name: true,
          description: true,
          type: true,
          isRequired: true,
          choices: true,
          price: true,
          position: true,
        },
      }),
    ])

  const articles: Correspondance<number> = new Map()
  for (const { id, ...a } of articlesSource) {
    const cree = await tx.ticketingHandoutItem.create({
      data: { ...a, editionId: copieId },
      select: { id: true },
    })
    articles.set(id, cree.id)
  }

  const quotas: Correspondance<number> = new Map()
  for (const { id, ...q } of quotasSource) {
    const cree = await tx.ticketingQuota.create({
      data: { ...q, editionId: copieId },
      select: { id: true },
    })
    quotas.set(id, cree.id)
  }

  const champs: Correspondance<number> = new Map()
  for (const { id, ...c } of champsSource) {
    const cree = await tx.ticketingTierCustomField.create({
      data: {
        ...c,
        values: c.values === null ? undefined : (c.values as Prisma.InputJsonValue),
        editionId: copieId,
      },
      select: { id: true },
    })
    champs.set(id, cree.id)
  }

  const tarifs: Correspondance<number> = new Map()
  for (const { id, ...t } of tarifsSource) {
    const cree = await tx.ticketingTier.create({
      data: {
        ...t,
        editionId: copieId,
        validFrom: decaler(t.validFrom),
        validUntil: decaler(t.validUntil),
        presenceFrom: decaler(t.presenceFrom),
        presenceUntil: decaler(t.presenceUntil),
      },
      select: { id: true },
    })
    tarifs.set(id, cree.id)
  }

  const options: Correspondance<number> = new Map()
  for (const { id, ...o } of optionsSource) {
    const cree = await tx.ticketingOption.create({
      data: {
        ...o,
        choices: o.choices === null ? undefined : (o.choices as Prisma.InputJsonValue),
        editionId: copieId,
        // Une option manuelle de la source est rattachée à SA configuration HelloAsso
        // (cf. `createOption`) ; la copie n'en a pas, l'option reste donc détachée.
        externalTicketingId: null,
      },
      select: { id: true },
    })
    options.set(id, cree.id)
  }

  const tarifIds = [...tarifs.keys()]
  const optionIds = [...options.keys()]
  const champIds = [...champs.keys()]
  const repasIds = [...liees.repas.keys()]

  const [
    tarifQuotas,
    optionQuotas,
    champQuotas,
    tarifArticles,
    optionArticles,
    champArticles,
    tarifChamps,
    tarifOptions,
    tarifRepas,
    optionRepas,
    repasArticles,
    benevoleQuotas,
    benevoleArticles,
    organisateurQuotas,
    organisateurArticles,
  ] = await Promise.all([
    tx.ticketingTierQuota.findMany({ where: { tierId: { in: tarifIds } } }),
    tx.ticketingOptionQuota.findMany({ where: { optionId: { in: optionIds } } }),
    tx.ticketingTierCustomFieldQuota.findMany({ where: { customFieldId: { in: champIds } } }),
    tx.ticketingTierHandoutItem.findMany({ where: { tierId: { in: tarifIds } } }),
    tx.ticketingOptionHandoutItem.findMany({ where: { optionId: { in: optionIds } } }),
    tx.ticketingTierCustomFieldHandoutItem.findMany({
      where: { customFieldId: { in: champIds } },
    }),
    tx.ticketingTierCustomFieldAssociation.findMany({ where: { tierId: { in: tarifIds } } }),
    tx.ticketingTierOption.findMany({ where: { tierId: { in: tarifIds } } }),
    tx.ticketingTierMeal.findMany({ where: { tierId: { in: tarifIds } } }),
    tx.ticketingOptionMeal.findMany({ where: { optionId: { in: optionIds } } }),
    tx.volunteerMealHandoutItem.findMany({ where: { mealId: { in: repasIds } } }),
    tx.editionVolunteerQuota.findMany({ where: { editionId: sourceId } }),
    tx.editionVolunteerHandoutItem.findMany({ where: { editionId: sourceId } }),
    tx.editionOrganizerQuota.findMany({ where: { editionId: sourceId } }),
    tx.editionOrganizerHandoutItem.findMany({ where: { editionId: sourceId } }),
  ])

  const creer = async <T>(lignes: T[], ecrire: (data: T[]) => Promise<unknown>) => {
    if (lignes.length) await ecrire(lignes)
  }

  await creer(
    rebrancher(
      tarifQuotas,
      (l) => l.tierId,
      (l) => l.quotaId,
      tarifs,
      quotas
    ).map(({ a, b }) => ({ tierId: a, quotaId: b })),
    (data) => tx.ticketingTierQuota.createMany({ data })
  )
  await creer(
    rebrancher(
      optionQuotas,
      (l) => l.optionId,
      (l) => l.quotaId,
      options,
      quotas
    ).map(({ a, b }) => ({ optionId: a, quotaId: b })),
    (data) => tx.ticketingOptionQuota.createMany({ data })
  )
  await creer(
    rebrancher(
      champQuotas,
      (l) => l.customFieldId,
      (l) => l.quotaId,
      champs,
      quotas
    ).map(({ lien, a, b }) => ({ customFieldId: a, quotaId: b, choiceValue: lien.choiceValue })),
    (data) => tx.ticketingTierCustomFieldQuota.createMany({ data })
  )
  await creer(
    rebrancher(
      tarifArticles,
      (l) => l.tierId,
      (l) => l.handoutItemId,
      tarifs,
      articles
    ).map(({ lien, a, b }) => ({ tierId: a, handoutItemId: b, quantity: lien.quantity })),
    (data) => tx.ticketingTierHandoutItem.createMany({ data })
  )
  await creer(
    rebrancher(
      optionArticles,
      (l) => l.optionId,
      (l) => l.handoutItemId,
      options,
      articles
    ).map(({ lien, a, b }) => ({ optionId: a, handoutItemId: b, quantity: lien.quantity })),
    (data) => tx.ticketingOptionHandoutItem.createMany({ data })
  )
  await creer(
    rebrancher(
      champArticles,
      (l) => l.customFieldId,
      (l) => l.handoutItemId,
      champs,
      articles
    ).map(({ lien, a, b }) => ({
      customFieldId: a,
      handoutItemId: b,
      quantity: lien.quantity,
      choiceValue: lien.choiceValue,
    })),
    (data) => tx.ticketingTierCustomFieldHandoutItem.createMany({ data })
  )
  await creer(
    rebrancher(
      tarifChamps,
      (l) => l.tierId,
      (l) => l.customFieldId,
      tarifs,
      champs
    ).map(({ a, b }) => ({ tierId: a, customFieldId: b })),
    (data) => tx.ticketingTierCustomFieldAssociation.createMany({ data })
  )
  await creer(
    rebrancher(
      tarifOptions,
      (l) => l.tierId,
      (l) => l.optionId,
      tarifs,
      options
    ).map(({ a, b }) => ({ tierId: a, optionId: b })),
    (data) => tx.ticketingTierOption.createMany({ data })
  )
  await creer(
    rebrancher(
      tarifRepas,
      (l) => l.tierId,
      (l) => l.mealId,
      tarifs,
      liees.repas
    ).map(({ a, b }) => ({ tierId: a, mealId: b })),
    (data) => tx.ticketingTierMeal.createMany({ data })
  )
  await creer(
    rebrancher(
      optionRepas,
      (l) => l.optionId,
      (l) => l.mealId,
      options,
      liees.repas
    ).map(({ a, b }) => ({ optionId: a, mealId: b })),
    (data) => tx.ticketingOptionMeal.createMany({ data })
  )
  await creer(
    rebrancher(
      repasArticles,
      (l) => l.mealId,
      (l) => l.handoutItemId,
      liees.repas,
      articles
    ).map(({ lien, a, b }) => ({ mealId: a, handoutItemId: b, quantity: lien.quantity })),
    (data) => tx.volunteerMealHandoutItem.createMany({ data })
  )

  // Quotas et articles des bénévoles et des organisateurs : `null` vise « tous », et part toujours ;
  // une équipe ou un organisateur précis ne part que s'il a été recopié.
  const quotasBenevoles = benevoleQuotas.flatMap((l) => {
    const quotaId = quotas.get(l.quotaId)
    const teamId = cibleFacultative(l.teamId, liees.equipes)
    return quotaId === undefined || teamId === undefined
      ? []
      : [{ editionId: copieId, quotaId, teamId }]
  })
  await creer(quotasBenevoles, (data) => tx.editionVolunteerQuota.createMany({ data }))

  const articlesBenevoles = benevoleArticles.flatMap((l) => {
    const handoutItemId = articles.get(l.handoutItemId)
    const teamId = cibleFacultative(l.teamId, liees.equipes)
    return handoutItemId === undefined || teamId === undefined
      ? []
      : [
          {
            editionId: copieId,
            handoutItemId,
            teamId,
            quantity: l.quantity,
            phases: l.phases as Prisma.InputJsonValue,
          },
        ]
  })
  await creer(articlesBenevoles, (data) => tx.editionVolunteerHandoutItem.createMany({ data }))

  const quotasOrganisateurs = organisateurQuotas.flatMap((l) => {
    const quotaId = quotas.get(l.quotaId)
    const organizerId = cibleFacultative(l.organizerId, liees.organisateurs)
    return quotaId === undefined || organizerId === undefined
      ? []
      : [{ editionId: copieId, quotaId, organizerId }]
  })
  await creer(quotasOrganisateurs, (data) => tx.editionOrganizerQuota.createMany({ data }))

  const articlesOrganisateurs = organisateurArticles.flatMap((l) => {
    const handoutItemId = articles.get(l.handoutItemId)
    const organizerId = cibleFacultative(l.organizerId, liees.organisateurs)
    return handoutItemId === undefined || organizerId === undefined
      ? []
      : [{ editionId: copieId, handoutItemId, organizerId, quantity: l.quantity }]
  })
  await creer(articlesOrganisateurs, (data) => tx.editionOrganizerHandoutItem.createMany({ data }))
}
