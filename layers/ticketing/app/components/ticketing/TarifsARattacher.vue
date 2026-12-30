<template>
  <div>
    <UAlert
      v-if="paires.length > 0"
      class="mb-4"
      icon="i-heroicons-link"
      color="info"
      variant="soft"
      :title="$t('ticketing.tiers.attach.alert_title', paires.length)"
      :description="$t('ticketing.tiers.attach.alert_description')"
      :actions="[{ label: $t('ticketing.tiers.attach.alert_action'), onClick: ouvrir }]"
    />

    <UModal
      v-model:open="ouverte"
      :title="$t('ticketing.tiers.attach.title')"
      :description="$t('ticketing.tiers.attach.explanation')"
    >
      <template #body>
        <ul class="space-y-3">
          <li
            v-for="{ manuel, importe } in paires"
            :key="manuel.id"
            class="rounded-lg border border-default p-3"
          >
            <UCheckbox
              :model-value="choisis.includes(manuel.id)"
              :label="importe.name"
              @update:model-value="(coche) => choisir(manuel.id, coche === true)"
            >
              <template #description>
                <span class="block">
                  {{ $t('ticketing.tiers.attach.manual') }} : {{ resume(manuel) }}
                </span>
                <span class="block">
                  {{ $t('ticketing.tiers.attach.imported') }} : {{ resume(importe) }}
                </span>
                <UBadge
                  v-if="!memePrix(manuel, importe)"
                  class="mt-1"
                  color="warning"
                  variant="soft"
                  size="sm"
                >
                  {{ $t('ticketing.tiers.attach.price_differs') }}
                </UBadge>
              </template>
            </UCheckbox>
          </li>
        </ul>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton color="neutral" variant="ghost" :disabled="loading" @click="ouverte = false">
            {{ $t('common.cancel') }}
          </UButton>
          <UButton
            icon="i-heroicons-link"
            :disabled="choisis.length === 0"
            :loading="loading"
            @click="execute()"
          >
            {{ $t('ticketing.tiers.attach.confirm') }}
          </UButton>
        </div>
      </template>
    </UModal>
  </div>
</template>

<script setup lang="ts">
import { isFreePrice, type TicketingTier } from '../../utils/ticketing/tiers'

import { tarifsARattacher } from '#ticketing/shared/utils/tarifs-a-rattacher'

/** Propose de réunir les tarifs saisis à la main et leurs doubles importés de HelloAsso. */
const props = defineProps<{ tiers: TicketingTier[]; editionId: number }>()
const emit = defineEmits<{ rattaches: [] }>()

const { t } = useI18n()
const { money } = useEditionCurrency()

const paires = computed(() => tarifsARattacher(props.tiers))
const ouverte = ref(false)
const choisis = ref<number[]>([])

const memePrix = (a: TicketingTier, b: TicketingTier) =>
  a.price === b.price && a.minAmount === b.minAmount && a.maxAmount === b.maxAmount

const resume = (tarif: TicketingTier) => {
  const prix = isFreePrice(tarif) ? t('ticketing.tiers.attach.free_price') : money(tarif.price)
  return `${prix}, ${t('ticketing.tiers.attach.sold', tarif.soldCount ?? 0)}`
}

/** Un prix différent n'est pas coché d'avance : ce sont peut-être deux tarifs distincts. */
const ouvrir = () => {
  choisis.value = paires.value
    .filter(({ manuel, importe }) => memePrix(manuel, importe))
    .map(({ manuel }) => manuel.id)
  ouverte.value = true
}

const choisir = (id: number, coche: boolean) => {
  choisis.value = coche ? [...choisis.value, id] : choisis.value.filter((autre) => autre !== id)
}

const { execute, loading } = useApiAction<unknown, { rattaches: number }>(
  `/api/editions/${props.editionId}/ticketing/tiers/rattacher`,
  {
    method: 'POST',
    body: () => ({
      paires: paires.value
        .filter(({ manuel }) => choisis.value.includes(manuel.id))
        .map(({ manuel, importe }) => ({ manuelId: manuel.id, importeId: importe.id })),
    }),
    successMessage: ({ rattaches }) => ({
      title: t('ticketing.tiers.attach.done', rattaches),
    }),
    errorMessages: { default: t('ticketing.tiers.attach.error') },
    onSuccess: () => {
      ouverte.value = false
      emit('rattaches')
    },
  }
)
</script>
