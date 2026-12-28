<template>
  <div>
    <!-- Breadcrumb -->
    <nav class="flex mb-4" :aria-label="$t('navigation.breadcrumb')">
      <ol class="inline-flex items-center space-x-1 md:space-x-3">
        <li class="inline-flex items-center">
          <NuxtLink
            to="/admin"
            class="inline-flex items-center text-sm font-medium text-gray-700 hover:text-blue-600 dark:text-gray-400 dark:hover:text-white"
          >
            <UIcon name="i-heroicons-squares-2x2" class="w-4 h-4 mr-2" />
            {{ $t('admin.dashboard') }}
          </NuxtLink>
        </li>
        <li>
          <div class="flex items-center">
            <UIcon name="i-heroicons-chevron-right" class="w-4 h-4 text-gray-400" />
            <span class="ml-1 text-sm font-medium text-gray-500 md:ml-2 dark:text-gray-400">
              {{ $t('admin.api_tokens.title') }}
            </span>
          </div>
        </li>
      </ol>
    </nav>

    <!-- En-tête -->
    <div class="mb-8 flex items-start justify-between gap-4">
      <div>
        <h1 class="text-3xl font-bold flex items-center gap-3">
          <UIcon name="i-heroicons-key" class="text-indigo-600" />
          {{ $t('admin.api_tokens.title') }}
        </h1>
        <p class="text-gray-600 dark:text-gray-400 mt-2">
          {{ $t('admin.api_tokens.description') }}
        </p>
      </div>
      <UButton color="primary" icon="i-heroicons-plus" @click="openCreateModal">
        {{ $t('admin.api_tokens.create') }}
      </UButton>
    </div>

    <!-- Documentation de l'endpoint -->
    <UCard class="mb-6">
      <div class="flex items-start gap-3">
        <UIcon name="i-heroicons-information-circle" class="h-5 w-5 text-blue-500 mt-0.5" />
        <div class="text-sm">
          <p class="font-medium mb-1">{{ $t('admin.api_tokens.endpoint_label') }}</p>
          <code class="bg-gray-100 dark:bg-gray-800 px-2 py-1 rounded text-xs break-all">
            GET {{ baseUrl }}/api/public/editions?token=&lt;token&gt;
          </code>
          <p class="text-gray-500 mt-2">
            {{ $t('admin.api_tokens.endpoint_hint') }}
          </p>
        </div>
      </div>
    </UCard>

    <!-- Chargement -->
    <div v-if="pending" class="text-center py-12">
      <UIcon
        name="i-heroicons-arrow-path"
        class="h-8 w-8 animate-spin mx-auto mb-4 text-gray-400"
      />
      <p class="text-gray-500">{{ $t('common.loading') }}</p>
    </div>

    <div v-else-if="error" class="text-center py-12">
      <UIcon name="i-heroicons-exclamation-triangle" class="h-12 w-12 mx-auto mb-4 text-red-400" />
      <h3 class="text-lg font-medium text-gray-900 dark:text-white mb-2">
        {{ $t('common.error') }}
      </h3>
      <UButton class="mt-4" color="primary" variant="outline" @click="refresh()">
        {{ $t('common.retry') }}
      </UButton>
    </div>

    <!-- État vide -->
    <UCard v-else-if="tokens.length === 0" class="text-center py-12">
      <UIcon name="i-heroicons-key" class="h-12 w-12 mx-auto mb-4 text-gray-300" />
      <p class="text-gray-500">{{ $t('admin.api_tokens.empty') }}</p>
    </UCard>

    <!-- Liste des tokens -->
    <div v-else class="space-y-4">
      <UCard v-for="token in tokens" :key="token.id">
        <div class="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          <div class="flex-1 min-w-0">
            <div class="flex items-center gap-3 mb-2">
              <h3 class="text-lg font-semibold truncate">{{ token.name }}</h3>
              <UBadge :color="token.isActive ? 'success' : 'neutral'" variant="soft" size="sm">
                {{
                  token.isActive ? $t('admin.api_tokens.active') : $t('admin.api_tokens.revoked')
                }}
              </UBadge>
            </div>

            <div class="mb-2">
              <code class="bg-gray-100 dark:bg-gray-800 px-2 py-1 rounded text-xs font-mono">
                ••••••••{{ token.tokenEnd }}
              </code>
            </div>

            <div class="flex flex-wrap items-center gap-x-6 gap-y-1 text-sm text-gray-500">
              <span class="flex items-center gap-1">
                <UIcon name="i-heroicons-calendar-days" class="h-4 w-4" />
                {{ $t('admin.api_tokens.created_at') }}: {{ formatDate(token.createdAt) }}
              </span>
              <span class="flex items-center gap-1">
                <UIcon name="i-heroicons-clock" class="h-4 w-4" />
                {{ $t('admin.api_tokens.last_used') }}:
                {{ token.lastUsedAt ? formatDate(token.lastUsedAt) : $t('admin.api_tokens.never') }}
              </span>
              <span v-if="token.createdBy" class="flex items-center gap-1">
                <UIcon name="i-heroicons-user" class="h-4 w-4" />
                {{ token.createdBy.pseudo }}
              </span>
            </div>

            <!-- Endpoints autorisés -->
            <div class="flex flex-wrap items-center gap-2 mt-3">
              <span class="text-sm text-gray-500">
                {{ $t('admin.api_tokens.endpoints_label') }}:
              </span>
              <template v-if="tokenScopes(token).length">
                <UBadge
                  v-for="key in tokenScopes(token)"
                  :key="key"
                  color="primary"
                  variant="soft"
                  size="sm"
                >
                  {{ endpointLabel(key) }}
                </UBadge>
              </template>
              <UBadge v-else color="neutral" variant="soft" size="sm">
                {{ $t('admin.api_tokens.no_endpoints') }}
              </UBadge>
            </div>
          </div>

          <div class="flex items-center gap-2 shrink-0">
            <UButton
              color="neutral"
              variant="soft"
              size="sm"
              icon="i-heroicons-adjustments-horizontal"
              @click="openEditModal(token)"
            >
              {{ $t('admin.api_tokens.edit_endpoints') }}
            </UButton>
            <UButton
              :color="token.isActive ? 'warning' : 'success'"
              variant="soft"
              size="sm"
              :loading="isToggling(token.id)"
              @click="toggleToken(token.id)"
            >
              {{
                token.isActive ? $t('admin.api_tokens.revoke') : $t('admin.api_tokens.reactivate')
              }}
            </UButton>
            <UButton
              color="error"
              variant="soft"
              size="sm"
              icon="i-heroicons-trash"
              :loading="isDeleting(token.id)"
              :aria-label="$t('common.delete')"
              @click="confirmDelete(token)"
            />
          </div>
        </div>
      </UCard>
    </div>

    <!-- Modal de création -->
    <UModal v-model:open="showCreateModal">
      <template #header>
        <h3 class="text-lg font-semibold">{{ $t('admin.api_tokens.create') }}</h3>
      </template>
      <template #body>
        <div class="space-y-4">
          <UFormField :label="$t('admin.api_tokens.name')" required>
            <UInput
              v-model="createForm.name"
              size="lg"
              class="w-full"
              :placeholder="$t('admin.api_tokens.name_placeholder')"
              @keyup.enter="submitCreate"
            />
          </UFormField>

          <UFormField :label="$t('admin.api_tokens.endpoints_label')">
            <p class="text-xs text-gray-500 mb-2">{{ $t('admin.api_tokens.endpoints_hint') }}</p>
            <div class="space-y-2">
              <label
                v-for="endpoint in availableEndpoints"
                :key="endpoint.key"
                class="flex items-start gap-2 cursor-pointer"
              >
                <UCheckbox
                  :model-value="createForm.scopes.includes(endpoint.key)"
                  @update:model-value="(v) => toggleScope(createForm.scopes, endpoint.key, !!v)"
                />
                <span class="text-sm">
                  <span class="font-medium">{{ endpointLabel(endpoint.key) }}</span>
                  <code class="ml-2 text-xs text-gray-500">
                    {{ endpoint.method }} {{ endpoint.path }}
                  </code>
                </span>
              </label>
            </div>
          </UFormField>
        </div>
      </template>
      <template #footer>
        <div class="flex justify-end gap-3">
          <UButton color="neutral" variant="ghost" @click="showCreateModal = false">
            {{ $t('common.cancel') }}
          </UButton>
          <UButton
            color="primary"
            :loading="creating"
            :disabled="!createForm.name.trim()"
            @click="submitCreate"
          >
            {{ $t('common.create') }}
          </UButton>
        </div>
      </template>
    </UModal>

    <!-- Le token créé n'est montré qu'ici : un clic à côté ne doit pas le faire disparaître. -->
    <UModal v-model:open="showCreatedModal" :dismissible="false" :close="false">
      <template #header>
        <h3 class="text-lg font-semibold">{{ $t('admin.api_tokens.created') }}</h3>
      </template>
      <template #body>
        <div class="space-y-4">
          <UAlert
            color="warning"
            variant="soft"
            icon="i-heroicons-exclamation-triangle"
            :title="$t('admin.api_tokens.copy_now_title')"
            :description="$t('admin.api_tokens.copy_now_description')"
          />
          <div class="flex items-center gap-2">
            <code
              class="flex-1 bg-gray-100 dark:bg-gray-800 px-2 py-1 rounded text-sm break-all font-mono"
            >
              {{ valeurCreee }}
            </code>
            <UButton
              color="neutral"
              variant="soft"
              icon="i-heroicons-clipboard-document"
              :aria-label="$t('admin.api_tokens.copy')"
              @click="copyToken(valeurCreee)"
            />
          </div>
        </div>
      </template>
      <template #footer>
        <div class="flex justify-end">
          <UButton color="primary" @click="fermerJetonCree">
            {{ $t('admin.api_tokens.copy_done') }}
          </UButton>
        </div>
      </template>
    </UModal>

    <!-- Modal d'édition des endpoints -->
    <UModal v-model:open="showEditModal">
      <template #header>
        <h3 class="text-lg font-semibold">{{ $t('admin.api_tokens.edit_endpoints') }}</h3>
      </template>
      <template #body>
        <UFormField :label="$t('admin.api_tokens.endpoints_label')">
          <p class="text-xs text-gray-500 mb-2">{{ $t('admin.api_tokens.endpoints_hint') }}</p>
          <div class="space-y-2">
            <label
              v-for="endpoint in availableEndpoints"
              :key="endpoint.key"
              class="flex items-start gap-2 cursor-pointer"
            >
              <UCheckbox
                :model-value="editForm.scopes.includes(endpoint.key)"
                @update:model-value="(v) => toggleScope(editForm.scopes, endpoint.key, !!v)"
              />
              <span class="text-sm">
                <span class="font-medium">{{ endpointLabel(endpoint.key) }}</span>
                <code class="ml-2 text-xs text-gray-500">
                  {{ endpoint.method }} {{ endpoint.path }}
                </code>
              </span>
            </label>
          </div>
        </UFormField>
      </template>
      <template #footer>
        <div class="flex justify-end gap-3">
          <UButton color="neutral" variant="ghost" @click="showEditModal = false">
            {{ $t('common.cancel') }}
          </UButton>
          <UButton color="primary" :loading="isEditing(editForm.id)" @click="submitEditScopes">
            {{ $t('common.save') }}
          </UButton>
        </div>
      </template>
    </UModal>

    <!-- Supprimer un jeton d'API coupe aussitôt les appels qui s'en servent : `confirm()`, qu'un
         navigateur peut avoir désactivé, le faisait partir sans question. -->
    <UiConfirmationDemandee :confirmation="confirmation" />
  </div>
</template>

<script setup lang="ts">
definePageMeta({
  middleware: ['auth-protected', 'super-admin'],
})

interface ApiTokenItem {
  id: number
  name: string
  tokenEnd: string | null
  isActive: boolean
  scopes: string[] | null
  lastUsedAt: string | null
  createdAt: string
  createdBy: { id: number; pseudo: string } | null
}

interface ApiEndpoint {
  key: string
  method: string
  path: string
}

const { t } = useI18n()
const toast = useToast()
const { copy } = useClipboard()

const baseUrl = computed(() => (import.meta.client ? window.location.origin : ''))

// Liste des tokens + registre des endpoints publics disponibles
const { data, pending, error, refresh } = await useFetch<{
  tokens: ApiTokenItem[]
  endpoints: ApiEndpoint[]
}>('/api/admin/api-tokens')
const tokens = computed(() => data.value?.tokens ?? [])
const availableEndpoints = computed(() => data.value?.endpoints ?? [])

// Libellé i18n d'un endpoint à partir de sa clé
const endpointLabel = (key: string) => t(`admin.api_tokens.endpoints.${key}`)

// Endpoints autorisés pour un token (scopes null = accès à tous les endpoints)
const tokenScopes = (token: ApiTokenItem): string[] =>
  token.scopes ?? availableEndpoints.value.map((endpoint) => endpoint.key)

// Coche/décoche une clé d'endpoint dans une liste réactive
const toggleScope = (list: string[], key: string, checked: boolean) => {
  const index = list.indexOf(key)
  if (checked && index === -1) list.push(key)
  else if (!checked && index !== -1) list.splice(index, 1)
}

// Création
const showCreateModal = ref(false)
const createForm = reactive<{ name: string; scopes: string[] }>({ name: '', scopes: [] })

const openCreateModal = () => {
  createForm.name = ''
  // Par défaut, le token a accès à tous les endpoints
  createForm.scopes = availableEndpoints.value.map((endpoint) => endpoint.key)
  showCreateModal.value = true
}

// Valeur du token qui vient d'être créé : le serveur ne la rend qu'une fois.
const showCreatedModal = ref(false)
const valeurCreee = ref('')

const fermerJetonCree = () => {
  showCreatedModal.value = false
  valeurCreee.value = ''
}

const { execute: doCreate, loading: creating } = useApiAction<
  unknown,
  { token: ApiTokenItem; valeur: string }
>('/api/admin/api-tokens', {
  method: 'POST',
  body: () => ({ name: createForm.name.trim(), scopes: createForm.scopes }),
  silentSuccess: true,
  errorMessages: { default: t('admin.api_tokens.create_error') },
  onSuccess: async ({ valeur }) => {
    showCreateModal.value = false
    valeurCreee.value = valeur
    showCreatedModal.value = true
    await refresh()
  },
})

const submitCreate = () => {
  if (!createForm.name.trim()) return
  doCreate()
}

// Édition des endpoints autorisés
const showEditModal = ref(false)
const editForm = reactive<{ id: number; scopes: string[] }>({ id: 0, scopes: [] })

const openEditModal = (token: ApiTokenItem) => {
  editForm.id = token.id
  editForm.scopes = [...tokenScopes(token)]
  showEditModal.value = true
}

const { execute: doEditScopes, isLoading: isEditing } = useApiActionById(
  (id) => `/api/admin/api-tokens/${id}`,
  {
    method: 'PATCH',
    body: () => ({ scopes: editForm.scopes }),
    successMessage: { title: t('admin.api_tokens.endpoints_updated') },
    errorMessages: { default: t('admin.api_tokens.toggle_error') },
    onSuccess: async () => {
      showEditModal.value = false
      await refresh()
    },
  }
)

const submitEditScopes = () => doEditScopes(editForm.id)

// Activation / révocation
const { execute: doToggle, isLoading: isToggling } = useApiActionById(
  (id) => `/api/admin/api-tokens/${id}`,
  {
    method: 'PATCH',
    body: (id) => ({ isActive: !tokens.value.find((tk) => tk.id === id)?.isActive }),
    silentSuccess: true,
    errorMessages: { default: t('admin.api_tokens.toggle_error') },
    onSuccess: async () => {
      await refresh()
    },
  }
)
const toggleToken = (id: number) => doToggle(id)

// Suppression
const { execute: doDelete, isLoading: isDeleting } = useApiActionById(
  (id) => `/api/admin/api-tokens/${id}`,
  {
    method: 'DELETE',
    successMessage: { title: t('admin.api_tokens.deleted') },
    errorMessages: { default: t('admin.api_tokens.delete_error') },
    onSuccess: async () => {
      await refresh()
    },
  }
)

const confirmation = useConfirmation()

const confirmDelete = (token: ApiTokenItem) => {
  confirmation.demanderConfirmation({
    titre: t('common.delete'),
    description: t('admin.api_tokens.delete_confirm', { name: token.name }),
    libelleConfirmer: t('common.delete'),
    agir: () => doDelete(token.id),
  })
}

// Copie du token
const copyToken = async (token: string) => {
  await copy(token)
  toast.add({
    title: t('admin.api_tokens.copied'),
    icon: 'i-heroicons-check-circle',
    color: 'success',
  })
}

const formatDate = (value: string) =>
  new Date(value).toLocaleString('fr-FR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })

useSeoMeta({
  title: t('admin.api_tokens.title'),
  description: t('admin.api_tokens.description'),
})
</script>
