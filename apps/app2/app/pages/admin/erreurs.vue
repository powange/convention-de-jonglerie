<template>
  <UContainer class="py-10">
    <AdminNav />
    <div class="mb-4 flex flex-wrap items-center gap-3">
      <UInput
        v-model="recherche"
        icon="i-heroicons-magnifying-glass"
        placeholder="Message, adresse"
        class="w-full sm:w-80"
      />
      <USelect v-model="etat" :items="ETATS" aria-label="État" class="w-full sm:w-44" />
      <span class="text-sm text-muted">{{ data?.total ?? 0 }} erreur(s)</span>
    </div>

    <UAlert
      v-if="error"
      color="error"
      variant="subtle"
      icon="i-heroicons-exclamation-triangle"
      title="Le journal n'a pas pu être chargé"
      class="mb-4"
    />

    <UTable
      :data="data?.erreurs ?? []"
      :columns="colonnes"
      :loading="pending"
      empty="Aucune erreur"
      @select="ouvrir"
    >
      <template #date-cell="{ row }">{{ dateHeure(row.original.createdAt) }}</template>
      <!-- 0 : un signalement de la politique de contenu, qui n'est pas une réponse HTTP. -->
      <template #statusCode-cell="{ row }">{{ row.original.statusCode || '—' }}</template>
      <template #erreur-cell="{ row }">
        <p class="max-w-xl truncate font-medium">{{ row.original.message }}</p>
        <p class="max-w-xl truncate font-mono text-xs text-muted">
          {{ row.original.method }} {{ row.original.path }}
        </p>
      </template>
      <template #etat-cell="{ row }">
        <UBadge
          :color="row.original.resolved ? 'success' : 'error'"
          variant="subtle"
          :label="row.original.resolved ? 'Traitée' : 'À traiter'"
        />
      </template>
    </UTable>

    <div v-if="(data?.total ?? 0) > (data?.parPage ?? 25)" class="mt-4 flex justify-center">
      <UPagination
        v-model:page="page"
        :total="data?.total ?? 0"
        :items-per-page="data?.parPage ?? 25"
      />
    </div>

    <UModal
      v-model:open="detailOuvert"
      title="Détail de l'erreur"
      description="Le contenu saisi par la personne n'est jamais enregistré, seulement le nom des champs."
      :ui="{ content: 'sm:max-w-3xl' }"
    >
      <template #body>
        <USkeleton v-if="!detail" class="h-48 w-full" />
        <div v-else class="space-y-4 text-sm">
          <p class="font-medium break-words">{{ detail.erreur.message }}</p>
          <dl class="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
            <template v-for="ligne in lignesDuDetail" :key="ligne.libelle">
              <dt class="text-muted">{{ ligne.libelle }}</dt>
              <dd class="min-w-0 break-words">{{ ligne.valeur }}</dd>
            </template>
          </dl>
          <pre
            v-if="detail.erreur.stack"
            class="max-h-72 overflow-auto rounded-md bg-elevated p-3 text-xs"
            >{{ detail.erreur.stack }}</pre
          >
        </div>
      </template>
      <template #footer>
        <UButton
          v-if="detail && !detail.erreur.resolved"
          icon="i-heroicons-check"
          :label="
            detail.identiques > 1
              ? `Marquer comme traitées (${detail.identiques} identiques)`
              : 'Marquer comme traitée'
          "
          :loading="enregistrement"
          @click="classer"
        />
        <UButton
          v-else-if="detail"
          color="neutral"
          variant="outline"
          icon="i-heroicons-arrow-uturn-left"
          label="Remettre à traiter"
          :loading="enregistrement"
          @click="classer"
        />
      </template>
    </UModal>
  </UContainer>
</template>

<script setup lang="ts">
import type { TableColumn, TableRow } from '@nuxt/ui'

definePageMeta({ middleware: ['admin'] })
useSeoMeta({ title: 'Erreurs — Administration Flowvent' })

interface Erreur {
  id: string
  message: string
  statusCode: number
  errorType: string | null
  method: string
  path: string
  resolved: boolean
  createdAt: string
}
interface Detail {
  erreur: Erreur & {
    stack: string | null
    userAgent: string | null
    referer: string | null
    body: { champs?: string[] } | null
    queryParams: { champs?: string[] } | null
    prismaDetails: Record<string, unknown> | null
    user: { id: number; pseudo: string } | null
  }
  identiques: number
}

const ETATS = [
  { label: 'À traiter', value: 'a-traiter' },
  { label: 'Traitées', value: 'traitees' },
  { label: 'Toutes', value: 'toutes' },
]

const recherche = ref('')
const rechercheEnvoyee = useDebounce(recherche, 300)
const etat = ref('a-traiter')
const page = ref(1)
watch([rechercheEnvoyee, etat], () => (page.value = 1))

const { data, pending, error, refresh } = await useFetch<{
  total: number
  parPage: number
  erreurs: Erreur[]
}>('/api/admin/error-logs', { query: { q: rechercheEnvoyee, etat, page } })

const colonnes: TableColumn<Erreur>[] = [
  { id: 'date', header: 'Date' },
  { accessorKey: 'statusCode', header: 'Code' },
  { id: 'erreur', header: 'Erreur' },
  { id: 'etat', header: 'État' },
]

// Fuseau fixe : le serveur, en UTC, et le navigateur doivent écrire la même heure.
const dateHeure = (d: string) =>
  new Date(d).toLocaleString('fr-FR', {
    dateStyle: 'short',
    timeStyle: 'medium',
    timeZone: 'Europe/Paris',
  })

const detailOuvert = ref(false)
const detail = ref<Detail | null>(null)
const idOuvert = ref('')
const { execute: charger } = useApiAction<unknown, Detail>(
  () => `/api/admin/error-logs/${idOuvert.value}`,
  {
    method: 'GET',
    errorMessages: { default: "Le détail n'a pas pu être chargé" },
    // Une réponse arrivée après l'ouverture d'une autre ligne ne la remplace pas.
    onSuccess: (recu) => {
      if (recu.erreur.id === idOuvert.value) detail.value = recu
    },
    onError: () => {
      detailOuvert.value = false
    },
  }
)
function ouvrir(_e: Event, row: TableRow<Erreur>) {
  detail.value = null
  idOuvert.value = row.original.id
  detailOuvert.value = true
  return charger()
}

const lignesDuDetail = computed(() => {
  const e = detail.value?.erreur
  if (!e) return []
  return [
    { libelle: 'Date', valeur: dateHeure(e.createdAt) },
    { libelle: 'Adresse', valeur: `${e.method} ${e.path}` },
    { libelle: 'Code', valeur: String(e.statusCode || '—') },
    { libelle: 'Type', valeur: e.errorType },
    { libelle: 'Compte', valeur: e.user?.pseudo },
    { libelle: 'Page', valeur: e.referer },
    { libelle: 'Champs envoyés', valeur: e.body?.champs?.join(', ') },
    { libelle: 'Paramètres', valeur: e.queryParams?.champs?.join(', ') },
    {
      libelle: 'Base de données',
      valeur: Object.values(e.prismaDetails ?? {})
        .filter((v) => typeof v === 'string' || typeof v === 'number')
        .join(' · '),
    },
    { libelle: 'Navigateur', valeur: e.userAgent },
  ].filter((ligne) => ligne.valeur)
})

const { execute: classer, loading: enregistrement } = useApiAction(
  () => `/api/admin/error-logs/${idOuvert.value}`,
  {
    method: 'PATCH',
    body: () => ({ traitee: !detail.value?.erreur.resolved }),
    successMessage: { title: 'Journal mis à jour' },
    errorMessages: { default: "Le journal n'a pas pu être mis à jour" },
    onSuccess: async () => {
      detailOuvert.value = false
      await refresh()
    },
  }
)
</script>
