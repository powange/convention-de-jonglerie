<template>
  <UModal
    v-model:open="ouvert"
    :title="$t('conventions.duplication.title')"
    :ui="{ content: 'sm:max-w-2xl' }"
  >
    <template #body>
      <div v-if="pending" class="space-y-3">
        <USkeleton class="h-10 w-full" />
        <USkeleton class="h-48 w-full" />
      </div>

      <UAlert
        v-else-if="error"
        color="error"
        variant="soft"
        icon="i-heroicons-exclamation-triangle"
        :title="$t('conventions.duplication.load_error')"
      />

      <div v-else-if="apercu" class="space-y-6">
        <!-- Date de début de la copie : tout ce qui est daté glisse d'autant. -->
        <UFormField
          :label="$t('conventions.duplication.start_date')"
          :description="descriptionDecalage"
        >
          <UPopover>
            <UButton
              color="neutral"
              variant="outline"
              icon="i-heroicons-calendar-days"
              :label="libelleDebut"
              block
            />
            <template #content>
              <UCalendar v-model="debut" :week-starts-on="debutDeSemaine" class="p-2" />
            </template>
          </UPopover>
        </UFormField>

        <!-- Ce qui part : une case par section, avec ce qu'elle emporte. -->
        <div class="space-y-2">
          <div class="flex items-center justify-between gap-2">
            <h3 class="text-sm font-semibold text-highlighted">
              {{ $t('conventions.duplication.what_to_copy') }}
            </h3>
            <div class="flex gap-1">
              <UButton size="xs" variant="ghost" color="neutral" @click="toutCocher(true)">
                {{ $t('conventions.duplication.select_all') }}
              </UButton>
              <UButton size="xs" variant="ghost" color="neutral" @click="toutCocher(false)">
                {{ $t('conventions.duplication.select_none') }}
              </UButton>
            </div>
          </div>
          <p class="text-xs text-muted">{{ $t('conventions.duplication.always_copied') }}</p>

          <ul class="divide-y divide-default rounded-lg border border-default">
            <li v-for="section in sectionsAffichees" :key="section.cle" class="px-3 py-2">
              <UCheckbox
                v-model="choix[section.cle]"
                :disabled="section.vide"
                :label="$t(`conventions.duplication.sections.${section.cle}`)"
                :description="section.detail"
              />
              <p
                v-if="choix[section.cle] && section.manquantes.length"
                class="mt-1 ml-6 text-xs text-warning"
              >
                {{
                  $t('conventions.duplication.needs', {
                    sections: section.manquantes
                      .map((m) => $t(`conventions.duplication.sections.${m}`))
                      .join(', '),
                  })
                }}
              </p>
            </li>
          </ul>
        </div>

        <!-- Ce qui ne part jamais : les données des personnes de l'édition passée. -->
        <UAlert
          v-if="nonCopies.length"
          color="neutral"
          variant="subtle"
          icon="i-heroicons-information-circle"
          :title="$t('conventions.duplication.not_copied_title')"
        >
          <template #description>
            <ul class="mt-1 list-disc space-y-0.5 pl-4">
              <li v-for="element in nonCopies" :key="element.cle">
                {{ $t(`conventions.duplication.not_copied.${element.cle}`, { n: element.nombre }) }}
              </li>
            </ul>
          </template>
        </UAlert>
      </div>
    </template>

    <template #footer>
      <div class="flex w-full justify-end gap-2">
        <UButton color="neutral" variant="soft" @click="ouvert = false">
          {{ $t('common.cancel') }}
        </UButton>
        <UButton
          icon="i-heroicons-document-duplicate"
          :loading="loading"
          :disabled="pending || !apercu || !debut"
          @click="execute"
        >
          {{ $t('conventions.duplication.submit') }}
        </UButton>
      </div>
    </template>
  </UModal>
</template>

<script setup lang="ts">
/**
 * La fenêtre de duplication d'une édition : la date de début de la copie, ce qu'on veut
 * recopier, et ce qui ne le sera jamais.
 *
 * Les nombres viennent de GET /api/editions/:id/duplicate ; la copie, de POST sur la même
 * adresse, avec la date et les cases cochées.
 */
import { CalendarDate } from '@internationalized/date'

import { premierJourDeSemaine } from '#core/shared/utils/semaine'
import {
  DEPENDANCES_DUPLICATION,
  SECTIONS_DUPLICATION,
  type ChoixDuplication,
  type SectionDuplication,
} from '~~/shared/utils/duplication-edition'

const props = defineProps<{ editionId: number | null }>()
const ouvert = defineModel<boolean>('open', { default: false })

const { t, locale } = useI18n()
const debutDeSemaine = computed(() => premierJourDeSemaine(locale.value))

interface Apercu {
  edition: { name: string | null; startDate: string; endDate: string; timezone: string | null }
  sections: Record<SectionDuplication, Record<string, number>>
  nonCopie: Record<string, number>
}

const {
  data,
  pending,
  error,
  execute: charger,
} = useFetch<{ data: Apercu }>(() => `/api/editions/${props.editionId}/duplicate`, {
  immediate: false,
  watch: false,
  server: false,
})
const apercu = computed(() => data.value?.data ?? null)

const choix = reactive(
  Object.fromEntries(SECTIONS_DUPLICATION.map((s) => [s, true])) as ChoixDuplication
)
// `shallowRef` : `CalendarDate` est une classe, que la réactivité profonde recopierait.
const debut = shallowRef<CalendarDate | null>(null)

/** Le jour, dans le fuseau de l'édition, d'un instant renvoyé par l'API. */
function jourDans(iso: string, fuseau: string): CalendarDate {
  const [annee, mois, jour] = new Intl.DateTimeFormat('en-CA', {
    timeZone: fuseau,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  })
    .format(new Date(iso))
    .split('-')
    .map(Number)
  return new CalendarDate(annee!, mois!, jour!)
}

const fuseau = computed(() => apercu.value?.edition.timezone || 'Europe/Paris')
const debutSource = computed(() =>
  apercu.value ? jourDans(apercu.value.edition.startDate, fuseau.value) : null
)

/*
 * À chaque ouverture : on recharge l'aperçu, on recoche tout ce qui a quelque chose à recopier, et
 * on propose la même édition un an plus tard, LE MÊME JOUR DE LA SEMAINE (52 semaines) — une
 * convention qui commence un samedi recommence un samedi.
 */
watch(ouvert, async (estOuvert) => {
  if (!estOuvert || !props.editionId) return
  // L'aperçu et la date de l'édition ouverte AVANT ne doivent pas servir à celle-ci.
  debut.value = null
  await charger()
  if (!apercu.value || !debutSource.value) return
  for (const s of SECTIONS_DUPLICATION) {
    choix[s] = Object.values(apercu.value.sections[s]).some((n) => n > 0)
  }
  debut.value = debutSource.value.add({ weeks: 52 })
})

const formatJour = computed(
  () => new Intl.DateTimeFormat(locale.value, { dateStyle: 'full', timeZone: 'UTC' })
)
const libelleDebut = computed(() =>
  debut.value ? formatJour.value.format(debut.value.toDate('UTC')) : t('common.select')
)

const ecart = computed(() =>
  debut.value && debutSource.value
    ? Math.round(
        (debut.value.toDate('UTC').getTime() - debutSource.value.toDate('UTC').getTime()) /
          86_400_000
      )
    : 0
)
const descriptionDecalage = computed(() =>
  ecart.value === 0
    ? t('conventions.duplication.same_dates')
    : t('conventions.duplication.shift', { n: Math.abs(ecart.value) }, Math.abs(ecart.value)) +
      ' ' +
      (ecart.value > 0 ? t('conventions.duplication.later') : t('conventions.duplication.earlier'))
)

/** « 6 tarifs · 2 options » : ce qu'emporte une case, sans les zéros. */
function detailDe(section: SectionDuplication): string {
  const nombres = apercu.value?.sections[section] ?? {}
  return Object.entries(nombres)
    .filter(([, n]) => n > 0)
    .map(([cle, n]) => t(`conventions.duplication.counts.${cle}`, { n }, n))
    .join(' · ')
}

const sectionsAffichees = computed(() =>
  SECTIONS_DUPLICATION.map((cle) => {
    const detail = detailDe(cle)
    return {
      cle,
      detail: detail || t('conventions.duplication.nothing'),
      vide: !detail,
      // Une dépendance non cochée ET non vide : sans elle, les liens de la section se perdent.
      manquantes: (DEPENDANCES_DUPLICATION[cle] ?? []).filter((d) => !choix[d] && detailDe(d)),
    }
  })
)

function toutCocher(valeur: boolean) {
  for (const s of sectionsAffichees.value) choix[s.cle] = valeur && !s.vide
}

const nonCopies = computed(() =>
  Object.entries(apercu.value?.nonCopie ?? {})
    .filter(([, n]) => n > 0)
    .map(([cle, nombre]) => ({ cle, nombre }))
)

const { execute, loading } = useApiAction(() => `/api/editions/${props.editionId}/duplicate`, {
  method: 'POST',
  body: () => ({
    startDate: debut.value?.toString(),
    sections: { ...choix },
  }),
  successMessage: {
    title: t('conventions.edition_duplicated'),
    description: t('conventions.edition_duplicated_desc'),
  },
  errorMessages: { default: t('conventions.duplication_error') },
  onSuccess: async (copie: { id: number }) => {
    ouvert.value = false
    await navigateTo(`/editions/${copie.id}/gestion`)
  },
})
</script>
