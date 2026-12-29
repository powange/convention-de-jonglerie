<template>
  <div class="flex flex-col flex-1 w-full">
    <div
      class="flex justify-between items-center gap-3 px-4 py-3.5 border border-accented border-b-0 bg-elevated rounded-t-lg"
    >
      <div class="flex gap-2 overflow-x-auto">
        <UButton
          size="md"
          variant="soft"
          color="neutral"
          icon="i-heroicons-arrow-path"
          :loading="applicationsLoading"
          class="whitespace-nowrap sm:!text-sm sm:!px-3 sm:!py-2"
          @click="refreshApplications"
        >
          <span class="hidden sm:inline">{{ t('common.refresh') }}</span>
        </UButton>

        <!-- Bouton filtres (mobile uniquement) -->
        <UModal class="xl:hidden">
          <UButton
            color="neutral"
            variant="subtle"
            icon="i-heroicons-funnel"
            size="md"
            class="whitespace-nowrap sm:!text-sm sm:!px-3 sm:!py-2"
          >
            <span class="hidden sm:inline">{{ t('common.filters') }}</span>
          </UButton>

          <template #header>
            <div class="flex items-center justify-between">
              <h3 class="text-base font-semibold text-gray-900 dark:text-white">
                {{ t('common.filters') }}
              </h3>
              <UButton
                size="sm"
                variant="ghost"
                icon="i-heroicons-arrow-uturn-left"
                :label="t('common.reset')"
                @click="resetApplicationsFilters"
              />
            </div>
          </template>

          <template #body>
            <div class="space-y-4">
              <UFormField :label="t('volunteers.search')">
                <UInput
                  v-model="globalFilter"
                  :placeholder="t('volunteers.search_placeholder')"
                  icon="i-heroicons-magnifying-glass"
                  size="lg"
                  class="w-full"
                  @keydown.enter.prevent="applySearch"
                />
              </UFormField>

              <UFormField :label="t('volunteers.filter_status')">
                <USelect
                  v-model="applicationsFilterStatus"
                  :items="volunteerStatusItems"
                  :placeholder="t('volunteers.status_all')"
                  icon="i-heroicons-funnel"
                  size="lg"
                  variant="soft"
                  class="w-full"
                  @change="onStatusFilterChange"
                />
              </UFormField>

              <UFormField :label="t('volunteers.filter_source')">
                <USelect
                  v-model="applicationsFilterSource"
                  :items="volunteerSourceItems"
                  :placeholder="t('volunteers.source_all')"
                  icon="i-heroicons-inbox-arrow-down"
                  size="lg"
                  variant="soft"
                  class="w-full"
                  @change="onStatusFilterChange"
                />
              </UFormField>

              <UFormField :label="t('volunteers.filter_presence')">
                <USelect
                  v-model="applicationsFilterPresence"
                  :items="volunteerPresenceItems"
                  :placeholder="t('volunteers.presence_all')"
                  icon="i-heroicons-clock"
                  size="lg"
                  variant="soft"
                  class="w-full"
                  multiple
                  @change="onPresenceFilterChange"
                />

                <USelect
                  v-if="billetterieDisponible"
                  v-model="applicationsFilterBillet"
                  :items="volunteerBilletItems"
                  :placeholder="t('volunteers.ticket_all')"
                  icon="i-heroicons-ticket"
                  size="md"
                  variant="soft"
                  class="w-full"
                  :ui="{ content: 'min-w-fit' }"
                  multiple
                  @change="onBilletFilterChange"
                />
              </UFormField>

              <UFormField
                v-if="volunteersInfo?.askTeamPreferences && volunteerTeamItems.length > 0"
                :label="t('volunteers.table_team_preferences')"
              >
                <USelect
                  v-model="applicationsFilterTeams"
                  :items="volunteerTeamItems"
                  :placeholder="t('volunteers.teams_empty')"
                  icon="i-heroicons-user-group"
                  size="lg"
                  variant="soft"
                  class="w-full"
                  multiple
                  @change="onTeamsFilterChange"
                />
              </UFormField>

              <UFormField
                v-if="assignedTeamItems.length > 1"
                :label="t('volunteers.filter_assigned_teams')"
              >
                <USelect
                  v-model="applicationsFilterAssignedTeams"
                  :items="assignedTeamItems"
                  :placeholder="t('volunteers.assigned_teams_all')"
                  icon="i-heroicons-users"
                  size="lg"
                  variant="soft"
                  class="w-full"
                  multiple
                  @change="onAssignedTeamsFilterChange"
                />
              </UFormField>
            </div>
          </template>
        </UModal>

        <!-- Filtres directs (desktop uniquement) -->
        <div class="hidden xl:flex xl:items-center xl:gap-2 xl:flex-1">
          <UInput
            v-model="globalFilter"
            :placeholder="t('volunteers.search_placeholder')"
            icon="i-heroicons-magnifying-glass"
            size="md"
            class="w-48"
            @keydown.enter.prevent="applySearch"
          />

          <USelect
            v-model="applicationsFilterStatus"
            :items="volunteerStatusItems"
            :placeholder="t('volunteers.status_all')"
            icon="i-heroicons-funnel"
            size="md"
            variant="soft"
            class="w-36"
            :ui="{ content: 'min-w-fit' }"
            @change="onStatusFilterChange"
          />

          <USelect
            v-model="applicationsFilterSource"
            :items="volunteerSourceItems"
            :placeholder="t('volunteers.source_all')"
            icon="i-heroicons-inbox-arrow-down"
            size="md"
            variant="soft"
            class="w-40"
            :ui="{ content: 'min-w-fit' }"
            @change="onStatusFilterChange"
          />

          <USelect
            v-model="applicationsFilterPresence"
            :items="volunteerPresenceItems"
            :placeholder="t('volunteers.presence_all')"
            icon="i-heroicons-clock"
            size="md"
            variant="soft"
            class="w-40"
            :ui="{ content: 'min-w-fit' }"
            multiple
            @change="onPresenceFilterChange"
          />

          <USelect
            v-if="billetterieDisponible"
            v-model="applicationsFilterBillet"
            :items="volunteerBilletItems"
            :placeholder="t('volunteers.ticket_all')"
            icon="i-heroicons-ticket"
            size="md"
            variant="soft"
            class="w-40"
            :ui="{ content: 'min-w-fit' }"
            multiple
            @change="onBilletFilterChange"
          />

          <USelect
            v-if="volunteersInfo?.askTeamPreferences && volunteerTeamItems.length > 0"
            v-model="applicationsFilterTeams"
            :items="volunteerTeamItems"
            :placeholder="t('volunteers.teams_empty')"
            icon="i-heroicons-user-group"
            size="md"
            variant="soft"
            class="w-40"
            :ui="{ content: 'min-w-fit' }"
            multiple
            @change="onTeamsFilterChange"
          />

          <USelect
            v-if="assignedTeamItems.length > 1"
            v-model="applicationsFilterAssignedTeams"
            :items="assignedTeamItems"
            :placeholder="t('volunteers.assigned_teams_all')"
            icon="i-heroicons-users"
            size="md"
            variant="soft"
            class="w-40"
            :ui="{ content: 'min-w-fit' }"
            multiple
            @change="onAssignedTeamsFilterChange"
          />

          <UButton
            size="md"
            variant="ghost"
            icon="i-heroicons-arrow-uturn-left"
            :title="t('common.reset')"
            @click="resetApplicationsFilters"
          />
        </div>
      </div>
    </div>
    <div
      class="flex justify-between items-center gap-2 border border-accented border-b-0 px-4 py-2 bg-elevated"
    >
      <span class="text-xs text-gray-500 italic">{{ $t('common.sort_tip') }}</span>
      <div class="flex items-center gap-2">
        <!-- Le choix des colonnes vient de la barre de filtres, où il vivait jusqu'ici. Il se
             place à côté de l'export parce que les deux répondent à la même question : ce tableau
             montre plus — ou moins — que ce dont j'ai besoin. Choisir, puis emporter. -->
        <UiColumnsMenu
          size="md"
          variant="soft"
          :label="t('volunteers.columns')"
          :table-api="tableRef?.tableApi"
          :libelle="getColumnLabel"
        />

        <UiExportMenu
          size="md"
          variant="soft"
          :label="t('volunteers.export')"
          :on-csv="() => exportApplications('csv')"
          :on-pdf="() => exportApplications('pdf')"
        />
      </div>
    </div>

    <UContextMenu :items="items">
      <UTable
        ref="tableRef"
        v-model:sorting="sorting"
        v-model:column-visibility="columnVisibility"
        :data="tableData"
        :columns="columns"
        :loading="applicationsLoading"
        class="border border-accented"
        sticky
        @contextmenu="onContextmenu"
      >
        <template #pseudo-cell="{ row }">
          <div class="flex flex-col">
            <div class="flex items-center gap-1.5">
              <span class="font-medium">{{ row.original.user.pseudo }}</span>
              <UPopover v-if="row.original.user.volunteerComments?.length > 0" placement="top">
                <UIcon
                  name="i-heroicons-exclamation-triangle"
                  class="text-yellow-600 dark:text-yellow-400 cursor-help flex-shrink-0"
                  size="16"
                />
                <template #content>
                  <div class="p-3 max-w-sm space-y-3">
                    <div
                      v-for="(comment, index) in row.original.user.volunteerComments"
                      :key="index"
                      :class="index > 0 ? 'border-t border-gray-200 dark:border-gray-700 pt-3' : ''"
                    >
                      <div class="flex items-center gap-2 mb-1.5">
                        <div class="flex flex-col gap-0.5">
                          <div class="flex items-center gap-2">
                            <span class="text-xs font-semibold text-gray-700 dark:text-gray-300">
                              {{ comment.event?.name || `Édition #${comment.eventId}` }}
                            </span>
                            <span
                              v-if="comment.eventId === editionId"
                              class="text-xs px-1.5 py-0.5 bg-blue-100 dark:bg-blue-900 text-blue-700 dark:text-blue-300 rounded font-medium"
                            >
                              Actuelle
                            </span>
                          </div>
                          <span
                            v-if="comment.event?.startDate && comment.event?.endDate"
                            class="text-xs text-gray-500 dark:text-gray-400"
                          >
                            {{
                              formatDateRange(comment.event.startDate, comment.event.endDate, {
                                fuseau: comment.event.timezone,
                              })
                            }}
                          </span>
                        </div>
                      </div>
                      <div class="text-sm text-gray-700 dark:text-gray-300 whitespace-pre-wrap">
                        <blockquote>{{ comment.content }}</blockquote>
                      </div>
                    </div>
                  </div>
                </template>
              </UPopover>
            </div>
            <span class="text-xs text-gray-500">{{ row.original.user.email }}</span>
            <UiLienTelephone
              v-if="row.original.user.phone"
              :numero="row.original.user.phone"
              classe-du-lien="text-xs text-primary-600 dark:text-primary-400 hover:underline"
            />
          </div>
        </template>
        <template #actions-cell="{ row }">
          <div v-if="props.canManageVolunteers">
            <!-- Bouton Éditer disponible pour tous les statuts -->
            <div class="flex flex-col items-start gap-1 mb-2">
              <UButton
                :label="t('common.edit')"
                size="xs"
                color="neutral"
                variant="soft"
                icon="i-heroicons-pencil-square"
                @click="openEditApplicationModal(row.original)"
              />
            </div>

            <!-- Actions selon le statut -->
            <div v-if="row.original.status === 'PENDING'" class="flex flex-col items-start gap-1">
              <UButton
                :label="t('volunteers.action_accept')"
                size="xs"
                color="success"
                variant="solid"
                :loading="applicationsActingId === row.original.id && actingAction === 'ACCEPTED'"
                @click="decideApplication(row.original, 'ACCEPTED')"
              />
              <UButton
                :label="t('volunteers.action_reject')"
                size="xs"
                color="error"
                variant="solid"
                :loading="applicationsActingId === row.original.id && actingAction === 'REJECTED'"
                @click="decideApplication(row.original, 'REJECTED')"
              />
              <UButton
                v-if="row.original.source === 'MANUAL'"
                :label="t('volunteers.action_delete')"
                size="xs"
                color="error"
                variant="soft"
                icon="i-heroicons-trash"
                @click="confirmDeleteApplication(row.original)"
              />
            </div>

            <div
              v-else-if="row.original.status === 'ACCEPTED'"
              class="flex flex-col items-start gap-1"
            >
              <UButton
                :label="t('volunteers.action_edit_teams')"
                size="xs"
                color="primary"
                variant="solid"
                icon="i-heroicons-user-group"
                @click="openEditTeamsModal(row.original)"
              />
              <UButton
                :label="t('gestion.volunteers.action_add_comment')"
                size="xs"
                color="warning"
                variant="soft"
                icon="i-heroicons-chat-bubble-left-right"
                @click="openCommentModal(row.original)"
              />
              <UButton
                :label="t('volunteers.action_back_pending')"
                size="xs"
                color="warning"
                variant="soft"
                :loading="applicationsActingId === row.original.id && actingAction === 'PENDING'"
                @click="confirmBackToPending(row.original)"
              />
              <UButton
                v-if="row.original.source === 'MANUAL'"
                :label="t('volunteers.action_delete')"
                size="xs"
                color="error"
                variant="soft"
                icon="i-heroicons-trash"
                @click="confirmDeleteApplication(row.original)"
              />
            </div>

            <div
              v-else-if="row.original.status === 'REJECTED'"
              class="flex flex-col items-start gap-1"
            >
              <UButton
                :label="t('volunteers.action_back_pending')"
                size="xs"
                color="warning"
                variant="soft"
                :loading="applicationsActingId === row.original.id && actingAction === 'PENDING'"
                @click="confirmBackToPending(row.original)"
              />
              <UButton
                v-if="row.original.source === 'MANUAL'"
                :label="t('volunteers.action_delete')"
                size="xs"
                color="error"
                variant="soft"
                icon="i-heroicons-trash"
                @click="confirmDeleteApplication(row.original)"
              />
            </div>
          </div>

          <span v-else class="text-xs text-gray-500 italic">
            {{ t('common.no_permission') }}
          </span>
        </template>
      </UTable>
    </UContextMenu>
    <div v-if="tableData.length === 0 && !applicationsLoading" class="text-xs text-gray-500 py-2">
      {{ t('volunteers.no_applications') }}
    </div>
  </div>

  <div class="flex flex-wrap items-center justify-between gap-3 text-xs">
    <span>{{ filteredCountLabel }}</span>
    <UPagination
      v-if="serverPagination.totalPages > 1"
      v-model:page="serverPagination.page"
      :total="serverPagination.total"
      :items-per-page="serverPagination.pageSize"
      :disabled="applicationsLoading"
      size="xs"
      show-edges
      :sibling-count="1"
      @update:page="refreshApplications"
    />
  </div>

  <!-- Choix des équipes d'un bénévole accepté, partagé avec la répartition par équipes. -->
  <VolunteersAssignTeamsModal
    v-model="assignTeamsModalOpen"
    :edition-id="props.editionId"
    :volunteer="benevolePourEquipes"
    @saved="handleTeamsAssigned"
  />

  <!-- Modal d'acceptation d'une candidature, où l'on choisit ses premières équipes -->
  <UModal v-model:open="teamsModalOpen">
    <template #header>
      <div class="flex items-center gap-2">
        <UIcon
          :name="modalMode === 'accept' ? 'i-heroicons-user-plus' : 'i-heroicons-user-group'"
          :class="modalMode === 'accept' ? 'text-green-600' : 'text-blue-600'"
        />
        <h3 class="font-semibold">
          {{
            modalMode === 'accept'
              ? t('volunteers.accept_modal_title')
              : t('volunteers.edit_teams_title')
          }}
        </h3>
      </div>
    </template>
    <template #body>
      <div v-if="currentApplication" class="space-y-4">
        <!-- Info du bénévole -->
        <div class="bg-gray-50 dark:bg-gray-800 rounded-lg p-3">
          <div class="flex items-center gap-3">
            <UIcon name="i-heroicons-user-circle" class="text-2xl text-gray-600" />
            <div>
              <div class="font-medium">{{ currentApplication.user.pseudo }}</div>
              <div class="text-sm text-gray-500">{{ currentApplication.user.email }}</div>
            </div>
          </div>
        </div>

        <!-- Sélection des équipes -->
        <div v-if="availableTeamsForModal.length > 0">
          <label class="block text-sm font-medium mb-2">
            {{ t('volunteers.assign_to_teams') }}
          </label>
          <div class="space-y-2 max-h-60 overflow-y-auto">
            <div
              v-for="team in availableTeamsForModal"
              :key="team.id"
              class="flex items-center gap-3 p-2 rounded hover:bg-gray-50 dark:hover:bg-gray-800"
            >
              <UCheckbox
                :model-value="selectedTeams.includes(team.id)"
                :label="team.name"
                @update:model-value="toggleTeamSelection(team.id)"
              />
            </div>
          </div>
          <p class="text-xs text-gray-500 mt-2">
            {{ t('volunteers.teams_selection_hint') }}
          </p>
        </div>

        <!-- Note optionnelle (seulement pour l'acceptation) -->
        <div v-if="modalMode === 'accept'">
          <label class="block text-sm font-medium mb-2">
            {{ t('volunteers.accept_note_label') }}
          </label>
          <UTextarea
            v-model="acceptNote"
            :placeholder="t('volunteers.accept_note_placeholder')"
            :rows="3"
            class="w-full"
          />
        </div>
      </div>
    </template>
    <template #footer>
      <div class="flex justify-end gap-3">
        <UButton variant="ghost" @click="closeTeamsModal">
          {{ t('common.cancel') }}
        </UButton>
        <UButton
          :color="modalMode === 'accept' ? 'success' : 'primary'"
          :loading="teamsModalLoading"
          @click="confirmTeamsModal"
        >
          {{ modalMode === 'accept' ? t('volunteers.confirm_accept') : t('volunteers.save_teams') }}
        </UButton>
      </div>
    </template>
  </UModal>

  <!-- Modal d'édition des candidatures -->
  <EditionVolunteerApplicationModal
    v-model="editModalOpen"
    :volunteers-info="volunteersInfo"
    :edition="props.edition || { id: editionId }"
    :user="currentEditApplication?.user ?? null"
    :applying="false"
    :is-editing="true"
    :existing-application="currentEditApplication"
    :can-manage-edition="true"
    @close="closeEditApplicationModal"
    @update="handleEditApplicationUpdate"
  />

  <!-- Modal de confirmation pour remettre en attente -->
  <UiConfirmModal
    v-model="showBackToPendingModal"
    :title="t('volunteers.confirm_action')"
    :description="t('volunteers.confirm_back_pending')"
    :confirm-label="t('volunteers.set_pending')"
    :cancel-label="t('common.cancel')"
    confirm-color="warning"
    icon-name="i-heroicons-arrow-path"
    icon-color="text-yellow-500"
    @confirm="executeBackToPending"
    @cancel="showBackToPendingModal = false"
  />

  <!-- Modal de confirmation pour supprimer une candidature ajoutée manuellement -->
  <UiConfirmModal
    v-model="showDeleteModal"
    :title="t('volunteers.confirm_delete_title')"
    :description="t('volunteers.confirm_delete_description')"
    :confirm-label="t('volunteers.delete_application')"
    :cancel-label="t('common.cancel')"
    confirm-color="error"
    icon-name="i-heroicons-trash"
    icon-color="text-red-500"
    @confirm="executeDeleteApplication"
    @cancel="showDeleteModal = false"
  />

  <!-- Modal de commentaire sur le bénévole -->
  <VolunteersCommentModal
    v-model:open="commentModalOpen"
    :volunteer="currentCommentVolunteer"
    :edition-id="props.edition?.id || 0"
    @comment-saved="handleCommentSaved"
  />
</template>

<script setup lang="ts">
import { h, resolveComponent, watch, onMounted, nextTick } from 'vue'

import {
  candidaturesEnCsv,
  colonnesCandidaturesVisibles,
  type CandidatureExportable,
} from '../../../utils/export-candidatures'
import {
  filtresDepuisUrl,
  pageDepuisUrl,
  requeteCandidatures,
  TRI_PAR_DEFAUT,
} from '../../../utils/filtres-candidatures-url'
import {
  chaineDeRequete,
  parametresDesCandidatures,
  type FiltresCandidatures,
} from '../../../utils/parametres-candidatures'

import type { ContextMenuItem, TableColumn, TableRow } from '@nuxt/ui'

import {
  getAllergySeverityInfo,
  getAllergySeverityBadgeClasses,
  requiresEmergencyContact,
} from '#core/app/utils/allergy-severity'
import { formatDateRange } from '#core/app/utils/date'
import { exporterTableauEnPdf } from '#core/app/utils/export-pdf-tableau'
import { telechargerFichier } from '#core/app/utils/telechargement'
import { nomDeFichierCsv } from '#core/shared/utils/csv'
import {
  updateVolunteerApplication,
  updateVolunteerApplicationStatus,
  assignVolunteerTeams,
} from '#volunteers/app/utils/volunteer-application-api'

interface Props {
  volunteersInfo: any
  editionId: number
  edition?: any
  canManageVolunteers: boolean
}

const emit = defineEmits<{
  refreshVolunteersInfo: []
  refreshTeamAssignments: []
  'open-meals-modal': [volunteer: any]
}>()

const props = defineProps<Props>()

const { t, locale } = useI18n()
const toast = useToast()
const { formatDateTimeWithGranularity } = useDateFormat()
const { teams: volunteerTeams } = useVolunteerTeams(props.editionId)

// Variables d'état internes du tableau
const applications = ref<any[]>([])
const applicationsLoading = ref(false)
const exportingApplications = ref(false)
// Filtres conservés dans l'URL — même règle que le planning, cf. `filtres-candidatures-url.ts`.
const route = useRoute()
const router = useRouter()
const serverPagination = ref({
  page: pageDepuisUrl(route.query.page),
  pageSize: 20,
  total: 0,
  totalPages: 1,
})
const filtresInitiaux = filtresDepuisUrl(route.query)

const applicationsFilterStatus = ref<string>(filtresInitiaux.statut)
const applicationsFilterSource = ref<string>(filtresInitiaux.source)
const applicationsFilterTeams = ref<string[]>(filtresInitiaux.equipesSouhaitees)
const applicationsFilterPresence = ref<string[]>(filtresInitiaux.presence)
const applicationsFilterBillet = ref<string[]>(filtresInitiaux.billet)
const applicationsFilterAssignedTeams = ref<string[]>(filtresInitiaux.equipesAssignees)
const globalFilter = ref(filtresInitiaux.recherche)

// `replace` et non `push` : cocher un filtre n'est pas un pas de navigation à revenir en arrière.
watch(
  [
    applicationsFilterStatus,
    applicationsFilterSource,
    applicationsFilterTeams,
    applicationsFilterPresence,
    applicationsFilterBillet,
    applicationsFilterAssignedTeams,
    globalFilter,
    // La page suit les filtres : un lien filtré qui ramène à la première page ne règle que la
    // moitié du problème quand la liste en compte dix.
    () => serverPagination.value.page,
  ],
  () => {
    router.replace({
      query: requeteCandidatures(
        route.query,
        {
          statut: applicationsFilterStatus.value,
          source: applicationsFilterSource.value,
          equipesSouhaitees: applicationsFilterTeams.value,
          presence: applicationsFilterPresence.value,
          billet: applicationsFilterBillet.value,
          equipesAssignees: applicationsFilterAssignedTeams.value,
          recherche: globalFilter.value,
        },
        serverPagination.value.page
      ),
    })
  }
)
/**
 * Le classement, retenu dans l'URL comme les filtres et la page.
 *
 * ⚠️ IL ÉTAIT LE SEUL RÉGLAGE DE CET ÉCRAN À NE PAS L'ÊTRE. Statut, provenance, équipes,
 * présence, recherche, page et colonnes masquées survivaient déjà à un rechargement ; le tri
 * repartait sur « les plus récentes ». Or la liste est paginée PAR LE SERVEUR : reclasser par nom
 * puis recharger ne remettait pas seulement l'ordre d'avant, cela changeait QUELLES candidatures
 * s'affichent sur la page courante. On croyait revenir à ce qu'on regardait, et l'on regardait
 * autre chose.
 *
 * ⚠️ ON PASSE PAR `triDepuisUrl`/`triVersUrl` DU SOCLE PARTAGÉ (`shared/utils/filtres-url.ts`),
 * qui écrit le tri en UNE clé signée — `tri=nom` croissant, `tri=-nom` décroissant. Une première
 * version employait deux clés (`tri` + `triDir`) dans un util maison : elle A SILENCIEUSEMENT
 * ÉCLIPSÉ la fonction du socle, homonyme, et le tableau partait alors sur la colonne par défaut
 * avec le bon SENS — un classement faux mais plausible, que seule une sonde sur la requête
 * réellement envoyée a révélé.
 *
 * Le champ est VALIDÉ contre `COLONNES_TRIABLES` : le serveur retombe sur son défaut sans rien
 * dire, si bien qu'une adresse citant une colonne inconnue afficherait l'ordre par défaut sous un
 * en-tête pourtant fléché.
 */
const triDeLUrl = triDepuisUrl(route.query.tri).filter((colonne) =>
  (COLONNES_TRIABLES as readonly string[]).includes(colonne.id)
)
const sorting = ref<{ id: string; desc: boolean }[]>(
  triDeLUrl.length ? triDeLUrl : [{ id: TRI_PAR_DEFAUT.champ, desc: TRI_PAR_DEFAUT.descendant }]
)

watch(
  sorting,
  (colonnes) => {
    // Seul l'écart au classement d'arrivée est écrit, comme pour les filtres : trier par date
    // décroissante, c'est déjà ce que fait l'ouverture de l'écran.
    const estLeDefaut =
      colonnes.length === 1 &&
      colonnes[0]?.id === TRI_PAR_DEFAUT.champ &&
      colonnes[0]?.desc === TRI_PAR_DEFAUT.descendant
    const voulu = estLeDefaut ? '' : triVersUrl(colonnes)
    // Même précaution que pour les filtres : ne naviguer que si l'adresse change vraiment. Le
    // tableau réaffecte `sorting` au montage et à chaque remise à zéro, avec la même valeur.
    if ((route.query.tri ?? '') === voulu) return
    router.replace({ query: requeteAvec(route.query, { tri: voulu }) })
  },
  { deep: true }
)
const applicationsActingId = ref<number | null>(null)
const actingAction = ref<'ACCEPTED' | 'REJECTED' | 'PENDING' | null>(null)

// Variables pour la modal unifiée
const teamsModalOpen = ref(false)
const currentApplication = ref<any>(null)
const selectedTeams = ref<string[]>([])
const acceptNote = ref('')
const teamsModalLoading = ref(false)
const modalMode = ref<'accept' | 'edit'>('accept')

// Variables pour la modal d'édition des candidatures
const editModalOpen = ref(false)
const currentEditApplication = ref<any>(null)

// Variables pour la modal de commentaire
const commentModalOpen = ref(false)
const currentCommentVolunteer = ref<any>(null)

// Référence pour le tableau
const tableRef = ref()

// Items pour les selects
const volunteerStatusItems = computed(() => [
  { label: t('volunteers.status_all'), value: 'ALL' },
  { label: t('volunteers.status_pending'), value: 'PENDING' },
  { label: t('volunteers.status_accepted'), value: 'ACCEPTED' },
  { label: t('volunteers.status_rejected'), value: 'REJECTED' },
])

/**
 * Les provenances possibles d'une candidature.
 *
 * Mêmes libellés que la colonne « Source » du tableau : le filtre et la cellule doivent nommer la
 * même chose, sans quoi on cherche « Ajout manuel » dans une liste qui dit « Manuel ».
 */
const volunteerSourceItems = computed(() => [
  { label: t('volunteers.source_all'), value: 'ALL' },
  { label: t('volunteers.source_application'), value: 'APPLICATION' },
  { label: t('volunteers.source_manual'), value: 'MANUAL' },
])

const volunteerTeamItems = computed(() => {
  if (!props.volunteersInfo?.askTeamPreferences || !volunteerTeams.value.length) {
    return []
  }
  return volunteerTeams.value.map((team: any) => ({
    label: team.name,
    value: team.id,
  }))
})

const volunteerPresenceItems = computed(() => [
  { label: t('volunteers.presence_setup'), value: 'setup' },
  { label: t('volunteers.presence_event'), value: 'event' },
  { label: t('volunteers.presence_teardown'), value: 'teardown' },
])

/**
 * Les trois états possibles du billet.
 *
 * ⚠️ TROIS ET NON DEUX. « validé » et « non validé » ne couvrent pas tout : un bénévole présent à
 * aucune des trois périodes n'a pas de billet du tout — il n'est pas « non validé », il n'a rien à
 * valider. Les confondre ferait chercher un oubli là où il n'y en a pas.
 */
const volunteerBilletItems = computed(() => [
  { label: t('volunteers.ticket_validated'), value: 'validated' },
  { label: t('volunteers.ticket_not_validated'), value: 'not_validated' },
  { label: t('volunteers.ticket_none'), value: 'no_ticket' },
])

const assignedTeamItems = computed(() => {
  const items = []

  // Option pour "Sans équipe"
  items.push({
    label: t('volunteers.filter_no_team'),
    value: 'NO_TEAM',
  })

  // Ajouter toutes les équipes disponibles
  if (volunteerTeams.value.length) {
    items.push(
      ...volunteerTeams.value.map((team: any) => ({
        label: team.name,
        value: team.id.toString(),
      }))
    )
  }

  return items
})

// Équipes disponibles pour la modal (utilise le nouveau système VolunteerTeam)
const availableTeamsForModal = computed(() => {
  if (!volunteerTeams.value.length || !currentApplication.value) {
    return []
  }

  const allTeams = volunteerTeams.value
  const preferredTeams = currentApplication.value.teamPreferences || []

  // Si le bénévole a des préférences d'équipes, on ne montre que celles-ci
  if (preferredTeams.length > 0) {
    return allTeams.filter((team: any) => preferredTeams.includes(team.id))
  }

  // Sinon on montre toutes les équipes
  return allTeams
})

// Computed pour les données du tableau
const tableData = computed(() =>
  applications.value.map((app) => ({
    ...app,
    pseudo: app.user.pseudo,
    email: app.user.email,
    phone: app.user.phone,
    prenom: app.user.prenom,
    nom: app.user.nom,
    dietaryPreference: (app as any).dietaryPreference,
    allergies: (app as any).allergies,
    allergySeverity: (app as any).allergySeverity,
    emergencyContactName: (app as any).emergencyContactName,
    emergencyContactPhone: (app as any).emergencyContactPhone,
    hasPets: (app as any).hasPets,
    petsDetails: (app as any).petsDetails,
    hasMinors: (app as any).hasMinors,
    minorsDetails: (app as any).minorsDetails,
    hasVehicle: (app as any).hasVehicle,
    vehicleDetails: (app as any).vehicleDetails,
    companionName: (app as any).companionName,
    avoidList: (app as any).avoidList,
  }))
)

const filteredCountLabel = computed(() => {
  const filtered = serverPagination.value.total
  const total = props.volunteersInfo?.counts?.total ?? filtered
  const page = serverPagination.value.page
  const pageSize = serverPagination.value.pageSize
  const start = applications.value.length === 0 ? 0 : (page - 1) * pageSize + 1
  const end = (page - 1) * pageSize + applications.value.length
  const boundedEnd = Math.min(end, filtered)
  const boundedStart = Math.min(start, filtered === 0 ? 0 : filtered)
  return `${t('volunteers.filtered_count', { filtered, total })} (${boundedStart}–${boundedEnd})`
})

// Fonctions de gestion du tableau
const applySearch = () => {
  serverPagination.value.page = 1
  refreshApplications()
}

const onStatusFilterChange = () => {
  serverPagination.value.page = 1
  refreshApplications()
}

const onTeamsFilterChange = () => {
  serverPagination.value.page = 1
  refreshApplications()
}

const onPresenceFilterChange = () => {
  serverPagination.value.page = 1
  refreshApplications()
}

const onBilletFilterChange = () => {
  serverPagination.value.page = 1
  refreshApplications()
}

const onAssignedTeamsFilterChange = () => {
  serverPagination.value.page = 1
  refreshApplications()
}

const resetApplicationsFilters = () => {
  applicationsFilterStatus.value = 'ALL'
  applicationsFilterSource.value = 'ALL'
  applicationsFilterTeams.value = []
  applicationsFilterPresence.value = []
  applicationsFilterBillet.value = []
  applicationsFilterAssignedTeams.value = []
  globalFilter.value = ''
  sorting.value = [{ id: TRI_PAR_DEFAUT.champ, desc: TRI_PAR_DEFAUT.descendant }]
  serverPagination.value.page = 1
  refreshApplications()
}

/**
 * Les filtres de l'écran, rassemblés sous la forme que l'util attend.
 *
 * Un seul endroit à compléter quand un filtre s'ajoute : la liste et l'export le prendront tous
 * deux, au lieu qu'on doive y penser deux fois.
 */
const filtresCourants = (): FiltresCandidatures => ({
  statut: applicationsFilterStatus.value,
  equipesSouhaitees: applicationsFilterTeams.value,
  presence: applicationsFilterPresence.value,
  billet: applicationsFilterBillet.value,
  equipesAssignees: applicationsFilterAssignedTeams.value,
  recherche: globalFilter.value,
})

const refreshApplications = async () => {
  applicationsLoading.value = true
  try {
    const res: any = await $fetch(`/api/editions/${props.editionId}/volunteers/applications`, {
      query: parametresDesCandidatures(filtresCourants(), sorting.value, {
        usage: 'liste',
        page: serverPagination.value.page,
        pageSize: serverPagination.value.pageSize,
      }),
    } as any)
    applications.value = res.data || []
    if (res.pagination) {
      serverPagination.value.total = res.pagination.totalCount
      serverPagination.value.page = res.pagination.page
      serverPagination.value.totalPages = res.pagination.totalPages
    }
  } catch (e: any) {
    toast.add({ title: e?.message || t('common.error'), color: 'error' })
  } finally {
    applicationsLoading.value = false
  }
}

// Utilitaires
const formatDate = (iso: string) => {
  try {
    return new Date(iso).toLocaleDateString(undefined, {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    })
  } catch {
    return iso
  }
}

const volunteerStatusColor = (s: string) =>
  s === 'PENDING' ? 'warning' : s === 'ACCEPTED' ? 'success' : 'error'
const volunteerStatusLabel = (s: string) =>
  s === 'PENDING'
    ? t('volunteers.status_pending')
    : s === 'ACCEPTED'
      ? t('volunteers.status_accepted')
      : s === 'REJECTED'
        ? t('volunteers.status_rejected')
        : s

const decideApplication = async (app: any, status: 'ACCEPTED' | 'REJECTED' | 'PENDING') => {
  // Si c'est une acceptation et qu'il y a des équipes configurées, ouvrir la modal
  if (status === 'ACCEPTED' && volunteerTeams.value.length > 0) {
    openAcceptModal(app)
    return
  }

  // Sinon, procéder directement
  applicationsActingId.value = app.id
  actingAction.value = status
  try {
    const res: any = await updateVolunteerApplicationStatus(props.editionId, app.id, status)
    if (res?.application) {
      emit('refreshVolunteersInfo')

      // Si on remet en attente ou on change vers accepté, rafraîchir les assignations d'équipes
      if (status === 'PENDING' || status === 'ACCEPTED') {
        emit('refreshTeamAssignments')
      }

      // Rafraîchir les données du tableau
      refreshApplications()

      // Et la pastille du menu, qui compte les candidatures en attente : celle-ci vient d'en
      // sortir — ou d'y revenir, si l'on a remis le dossier en attente.
      rafraichirCompteurs('benevoles-candidatures')
    }
  } catch (e: any) {
    toast.add({ title: e?.message || t('common.error'), color: 'error' })
  } finally {
    applicationsActingId.value = null
    actingAction.value = null
  }
}

// Modal de confirmation pour remettre en attente
const showBackToPendingModal = ref(false)
const applicationToPending = ref<any>(null)

// Fonction pour ouvrir la confirmation de remise en attente
const confirmBackToPending = (app: any) => {
  applicationToPending.value = app
  showBackToPendingModal.value = true
}

// Fonction pour confirmer la remise en attente
const executeBackToPending = () => {
  if (applicationToPending.value) {
    decideApplication(applicationToPending.value, 'PENDING')
  }
  showBackToPendingModal.value = false
  applicationToPending.value = null
}

// Modal de confirmation pour supprimer une candidature ajoutée manuellement
const showDeleteModal = ref(false)
const applicationToDelete = ref<any>(null)

// Fonction pour ouvrir la confirmation de suppression
const confirmDeleteApplication = (app: any) => {
  applicationToDelete.value = app
  showDeleteModal.value = true
}

// Fonction pour exécuter la suppression
const { execute: executeDeleteApplicationAction } = useApiAction(
  () => `/api/editions/${props.editionId}/volunteers/applications/${applicationToDelete.value?.id}`,
  {
    method: 'DELETE',
    successMessage: {
      title: t('volunteers.application_deleted'),
      description: t('volunteers.volunteer_removed_successfully'),
    },
    errorMessages: { default: t('common.error') },
    onSuccess: () => {
      emit('refreshVolunteersInfo')
      refreshApplications()
      showDeleteModal.value = false
      applicationToDelete.value = null
    },
    onError: () => {
      showDeleteModal.value = false
      applicationToDelete.value = null
    },
  }
)

const executeDeleteApplication = () => {
  if (!applicationToDelete.value) return
  executeDeleteApplicationAction()
}

// Fonctions pour la modal d'acceptation
const toggleTeamSelection = (teamId: string) => {
  const index = selectedTeams.value.indexOf(teamId)
  if (index === -1) {
    selectedTeams.value.push(teamId)
  } else {
    selectedTeams.value.splice(index, 1)
  }
}

// Ouvrir la modal en mode acceptation
const openAcceptModal = (app: any) => {
  modalMode.value = 'accept'
  currentApplication.value = app
  selectedTeams.value = []
  acceptNote.value = ''
  teamsModalOpen.value = true

  // Si une seule équipe disponible, la cocher par défaut
  nextTick(() => {
    if (availableTeamsForModal.value.length === 1 && availableTeamsForModal.value[0]) {
      selectedTeams.value = [availableTeamsForModal.value[0].id]
    }
  })
}

/**
 * Ouvrir le choix des équipes d'un bénévole.
 *
 * La même modale qu'à la répartition par équipes : toutes les équipes cochables, rangées en
 * souhaitées et autres, avec leur effectif. Celle d'ici ne montrait que les équipes souhaitées,
 * ce qui empêchait de répondre à un besoin réel.
 */
const benevolePourEquipes = ref<any>(null)
const assignTeamsModalOpen = ref(false)

const openEditTeamsModal = (app: any) => {
  benevolePourEquipes.value = app
  assignTeamsModalOpen.value = true
}

const handleTeamsAssigned = async () => {
  await refreshApplications()
  emit('refreshTeamAssignments')

  // Ce même gestionnaire sert à l'acceptation avec équipes et à une simple réaffectation, qui ne
  // change pas le nombre de candidatures en attente. On rafraîchit dans les deux cas : une requête
  // inutile coûte peu, une pastille restée fausse trompe.
  rafraichirCompteurs('benevoles-candidatures')
}

// Ouvrir la modal de commentaire
const openCommentModal = (app: any) => {
  currentCommentVolunteer.value = app
  commentModalOpen.value = true
}

// Rafraîchir après l'ajout d'un commentaire
const handleCommentSaved = async () => {
  await refreshApplications()
  emit('refreshTeamAssignments')
}

// Fermer la modal
const closeTeamsModal = () => {
  teamsModalOpen.value = false
  currentApplication.value = null
  selectedTeams.value = []
  acceptNote.value = ''
  modalMode.value = 'accept'
}

// Fonction de confirmation unifiée
const confirmTeamsModal = async () => {
  if (!currentApplication.value) return

  teamsModalLoading.value = true
  try {
    if (modalMode.value === 'accept') {
      // Mode acceptation : d'abord assigner les équipes, puis accepter
      if (selectedTeams.value.length > 0) {
        // D'abord assigner les équipes
        await assignVolunteerTeams(
          props.editionId,
          currentApplication.value.id,
          selectedTeams.value
        )
      }

      // Ensuite accepter le bénévole
      await updateVolunteerApplicationStatus(
        props.editionId,
        currentApplication.value.id,
        'ACCEPTED',
        {
          note: acceptNote.value || undefined,
        }
      )

      emit('refreshVolunteersInfo')
      emit('refreshTeamAssignments')

      // Rafraîchir les données du tableau
      refreshApplications()

      toast.add({
        title: t('volunteers.volunteer_accepted'),
        description:
          selectedTeams.value.length > 0
            ? t('volunteers.assigned_to_teams', { count: selectedTeams.value.length })
            : undefined,
        color: 'success',
      })
    } else {
      // Mode édition : seulement assigner les équipes
      await assignVolunteerTeams(props.editionId, currentApplication.value.id, selectedTeams.value)

      emit('refreshVolunteersInfo')
      emit('refreshTeamAssignments')

      // Rafraîchir les données du tableau
      refreshApplications()

      toast.add({
        title: t('volunteers.teams_updated'),
        description:
          selectedTeams.value.length > 0
            ? t('volunteers.assigned_to_teams', { count: selectedTeams.value.length })
            : t('volunteers.removed_from_teams'),
        color: 'success',
      })
    }

    closeTeamsModal()
  } catch (e: any) {
    toast.add({ title: e?.message || t('common.error'), color: 'error' })
  } finally {
    teamsModalLoading.value = false
  }
}

/**
 * L'export des candidatures.
 *
 * Le fichier s'écrit ICI et non sur le serveur, où ses vingt-six en-têtes et toutes ses valeurs
 * étaient figés en français. Le navigateur a `t()`, donc les treize langues — et le vocabulaire
 * devient celui des colonnes qu'on vient de lire.
 *
 * Le serveur reste indispensable pour autre chose : il rend TOUT ce que les filtres laissent
 * passer, quand le tableau n'en montre qu'une page.
 */
const exportApplications = async (format: 'csv' | 'pdf') => {
  exportingApplications.value = true
  try {
    // Mêmes filtres et même tri que la liste, par construction : ce qu'on exporte est ce qu'on
    // voit. C'était déjà vrai, mais par recopie — et une recopie finit par diverger.
    const queryString = chaineDeRequete(
      parametresDesCandidatures(filtresCourants(), sorting.value, { usage: 'export' })
    )

    const reponse = await $fetch<{ data: { applications: CandidatureExportable[] } }>(
      `/api/editions/${props.editionId}/volunteers/applications?${queryString}`
    )
    const candidatures = reponse?.data?.applications ?? []

    // Les heures à l'heure du LIEU : une candidature déposée à 23 h à Montréal ne doit pas
    // s'écrire au lendemain parce que le fichier a été ouvert à Paris.
    const formatDesDates = {
      locale: locale.value,
      fuseau: props.edition?.timezone ?? null,
    }
    const nomDeBase = `candidatures-benevoles-edition-${props.editionId}`

    if (format === 'csv') {
      telechargerFichier(
        nomDeFichierCsv(nomDeBase),
        // Le fichier tableur emporte les colonnes AFFICHÉES, et elles seules : masquer une
        // colonne à l'écran et la retrouver dans le fichier est ce que ce lot corrige.
        candidaturesEnCsv(
          candidatures,
          t,
          formatDesDates,
          colonnesCandidaturesVisibles(columnVisibility.value)
        ),
        'text/csv;charset=utf-8'
      )
    } else {
      /*
       * Vingt-six colonnes : le paysage ne suffit pas, et rétrécir la police rendrait la feuille
       * illisible. On imprime donc une sélection — de quoi appeler quelqu'un et savoir ce qu'il a
       * annoncé — le fichier tableur restant là pour tout le reste.
       *
       * ⚠️ ET ON LA CROISE AVEC CE QUI EST AFFICHÉ : masquer une colonne à l'écran doit la retirer
       * du papier aussi. L'inverse n'est PAS vrai — révéler une colonne à l'écran ne la fait pas
       * apparaître sur la feuille, parce que la contrainte de place, elle, n'a pas changé.
       */
      const colonnesImprimables = colonnesCandidaturesVisibles(
        columnVisibility.value,
        COLONNES_A_IMPRIMER
      )
      await exporterTableauEnPdf({
        titre: t('volunteers.export_applications_title'),
        sousTitre: [props.edition?.convention?.name, props.edition?.name]
          .filter(Boolean)
          .join(' - '),
        mention: `${new Date().toLocaleDateString(locale.value)} — ${t('volunteers.export_count', {
          count: candidatures.length,
        })}`,
        entetes: entetesDesCandidatures(t, colonnesImprimables),
        lignes: candidatures.map((candidature) =>
          ligneDUneCandidature(candidature, t, formatDesDates, colonnesImprimables)
        ),
        nomFichier: nomDeBase,
      })
    }

    toast.add({
      title: t('common.export_success'),
      color: 'success',
    })
  } catch (e: any) {
    toast.add({
      title: e?.message || t('common.error'),
      color: 'error',
    })
  } finally {
    exportingApplications.value = false
  }
}

// Column visibility
const getColumnLabel = (columnId: string): string => {
  const labels: Record<string, string> = {
    id: 'ID',
    status: t('common.status'),
    pseudo: t('volunteers.table_user'),
    prenom: t('volunteers.table_first_name'),
    nom: t('volunteers.table_last_name'),
    presence: t('volunteers.table_presence'),
    dietaryPreference: t('volunteers.table_diet'),
    allergies: t('volunteers.table_allergies'),
    emergencyContact: t('pages.volunteers.emergency_contact'),
    hasPets: t('volunteers.table_pets'),
    hasMinors: t('volunteers.table_minors'),
    hasVehicle: t('volunteers.table_vehicle'),
    companionName: t('volunteers.table_companion'),
    avoidList: t('volunteers.table_avoid_list'),
    skills: t('volunteers.table_skills'),
    hasExperience: t('pages.volunteers.experience'),
    timePreferences: t('volunteers.table_time_preferences'),
    teamPreferences: t('volunteers.table_team_preferences'),
    assignedTeams: t('volunteers.assigned_team'),
    createdAt: t('common.date'),
    motivation: t('volunteers.table_motivation'),
    actions: t('common.actions'),
  }

  return labels[columnId] || columnId
}

// Définition des colonnes (reactive)
/**
 * Un texte saisi par le bénévole, révélé au clic.
 *
 * `UTooltip` ne s'ouvrait qu'au survol. Sur mobile, où le survol n'existe pas, le contenu était
 * tout simplement inatteignable : le petit « i » ne réagissait à rien, et l'information restait
 * invisible pour qui consulte les candidatures depuis un téléphone — c'est-à-dire souvent, sur
 * un site de convention. `UPopover` s'ouvre au clic, donc aussi au toucher, et au clavier.
 *
 * Le déclencheur est un vrai `<button>` : il devient atteignable au clavier et annonce qu'on
 * peut agir dessus, là où `cursor-help` promettait une simple aide au survol.
 */
const celluleTexteDetaille = (texte: string, apercu: unknown[]) =>
  h(
    resolveComponent('UPopover'),
    {},
    {
      default: () =>
        h(
          'button',
          {
            type: 'button',
            class: 'flex items-center gap-1 text-left cursor-pointer',
            'aria-label': texte,
          },
          apercu
        ),
      content: () => h('div', { class: 'max-w-xs whitespace-pre-wrap p-3 text-sm' }, texte),
    }
  )

/*
 * Sans billetterie (`benevoles.billetterie` dans l'app.config du layer — Flowvent l'éteint), la
 * colonne et le filtre du billet n'ont rien à montrer : chaque ligne y dirait « pas de billet ».
 * La colonne est retirée de la liste, ce qui la retire aussi du choix des colonnes et des exports.
 */
const billetterieDisponible = useAppConfig().benevoles?.billetterie !== false

const toutesLesColonnes = computed((): TableColumn<any>[] => [
  // ID en tout premier
  {
    accessorKey: 'id',
    header: ({ column }) => enTeteTriable(column, 'ID'),
    cell: ({ row }) => row.original.id,
    size: 80,
  },
  // Etat en deuxième
  {
    accessorKey: 'status',
    header: ({ column }) => enTeteTriable(column, t('common.status')),
    cell: ({ row }) => {
      const status = row.original.status
      const acceptanceNote = row.original.acceptanceNote

      // Si accepté avec une note, afficher avec tooltip
      if (status === 'ACCEPTED' && acceptanceNote) {
        return h('div', { class: 'flex items-center gap-1' }, [
          h(
            resolveComponent('UBadge'),
            {
              color: volunteerStatusColor(status),
              variant: 'soft',
              class: 'uppercase text-xs px-2 py-1',
            },
            () => volunteerStatusLabel(status)
          ),
          celluleTexteDetaille(acceptanceNote, [
            h(resolveComponent('UIcon'), {
              name: 'i-heroicons-information-circle',
              class: 'text-blue-500 text-sm',
            }),
          ]),
        ])
      }

      // Sinon, affichage normal sans tooltip
      return h(
        resolveComponent('UBadge'),
        {
          color: volunteerStatusColor(status),
          variant: 'soft',
          class: 'uppercase text-xs px-2 py-1',
        },
        () => volunteerStatusLabel(status)
      )
    },
    size: 120,
  },
  // Date juste après l'état
  {
    accessorKey: 'createdAt',
    header: ({ column }) => enTeteTriable(column, t('common.date')),
    cell: ({ row }) => formatDate(row.original.createdAt),
  },
  // Infos utilisateur
  {
    accessorKey: 'pseudo',
    header: ({ column }) => enTeteTriable(column, t('volunteers.table_user')),
  },
  // Colonnes Prénom et Nom
  {
    accessorKey: 'prenom',
    header: ({ column }) => enTeteTriable(column, t('volunteers.table_first_name')),
    cell: ({ row }) => row.original.user.prenom || '—',
  },
  {
    accessorKey: 'nom',
    header: ({ column }) => enTeteTriable(column, t('volunteers.table_last_name')),
    cell: ({ row }) => row.original.user.nom || '—',
  },
  // Colonne présence
  {
    accessorKey: 'presence',
    header: t('volunteers.table_presence'),
    enableSorting: false,
    cell: ({ row }: any) => {
      const hasSetupAvailability = row.original.setupAvailability
      const hasTeardownAvailability = row.original.teardownAvailability
      const hasEventAvailability = row.original.eventAvailability

      if (!hasSetupAvailability && !hasTeardownAvailability && !hasEventAvailability) {
        return h('span', '—')
      }

      // Construire les lignes d'affichage
      const lines = []

      // 1. Barre visuelle horizontale à trois sections
      lines.push(
        h('div', { class: 'flex gap-0.5 mb-2' }, [
          // Section Montage
          h(
            resolveComponent('UTooltip'),
            { text: 'Montage', arrow: true },
            {
              default: () =>
                h('div', {
                  class: `h-4 w-6 rounded-l ${
                    hasSetupAvailability ? 'bg-green-500' : 'bg-gray-200 dark:bg-gray-600'
                  }`,
                }),
            }
          ),
          // Section Événement
          h(
            resolveComponent('UTooltip'),
            { text: 'Événement', arrow: true },
            {
              default: () =>
                h('div', {
                  class: `h-4 w-6 ${
                    hasEventAvailability ? 'bg-green-500' : 'bg-gray-200 dark:bg-gray-600'
                  }`,
                }),
            }
          ),
          // Section Démontage
          h(
            resolveComponent('UTooltip'),
            { text: 'Démontage', arrow: true },
            {
              default: () =>
                h('div', {
                  class: `h-4 w-6 rounded-r ${
                    hasTeardownAvailability ? 'bg-green-500' : 'bg-gray-200 dark:bg-gray-600'
                  }`,
                }),
            }
          ),
        ])
      )

      return h(
        'div',
        {
          class: 'flex flex-col gap-1 py-1',
        },
        lines
      )
    },
    size: 100,
  } as TableColumn<any>,
  // Colonne Statut du billet au contrôle d'accès
  {
    accessorKey: 'billet',
    header: t('volunteers.table_ticket'),
    enableSorting: false,
    /*
     * ⚠️ TROIS ÉTATS, PAS DEUX. Un bénévole présent à aucune des trois périodes n'a pas de billet
     * du tout : il n'est pas « non validé », il n'a rien à valider. Afficher « non validé » pour
     * lui ferait chercher un oubli là où il n'y en a pas — et la règle employée ici est celle du
     * guichet (`benevolePresentSurPlace`), pour que les deux écrans ne se contredisent jamais.
     */
    cell: ({ row }: any) => {
      const surPlace =
        row.original.eventAvailability !== false ||
        row.original.setupAvailability === true ||
        row.original.teardownAvailability === true

      if (!surPlace) {
        return h(
          resolveComponent('UBadge'),
          { color: 'neutral', variant: 'soft', size: 'sm' },
          { default: () => t('volunteers.ticket_none') }
        )
      }

      if (row.original.entryValidated) {
        return h(
          resolveComponent('UBadge'),
          { color: 'success', variant: 'soft', size: 'sm' },
          { default: () => t('volunteers.ticket_validated') }
        )
      }

      return h(
        resolveComponent('UBadge'),
        { color: 'warning', variant: 'soft', size: 'sm' },
        { default: () => t('volunteers.ticket_not_validated') }
      )
    },
    size: 110,
  } as TableColumn<any>,
  // Colonne Date d'arrivée
  {
    accessorKey: 'arrivalDateTime',
    header: ({ column }) => enTeteTriable(column, t('volunteers.table_arrival')),
    enableSorting: true,
    sortingFn: (rowA: any, rowB: any, _columnId: string) => {
      const dateA = rowA.original.arrivalDateTime
      const dateB = rowB.original.arrivalDateTime

      const parseCustomDate = (dateStr: string | null): number => {
        if (!dateStr) return Number.MAX_SAFE_INTEGER

        const parts = dateStr.split('_')
        const datePart = parts[0]
        const timePart = parts[1] || 'noon'

        const timeMap: Record<string, number> = {
          morning: 6,
          noon: 12,
          afternoon: 14,
          evening: 18,
        }

        const hours = timeMap[timePart] || 12
        const date = new Date(`${datePart}T${hours.toString().padStart(2, '0')}:00:00`)

        return date.getTime()
      }

      const timeA = parseCustomDate(dateA)
      const timeB = parseCustomDate(dateB)

      return timeA - timeB
    },
    cell: ({ row }: any) => {
      const dateTime = row.original.arrivalDateTime
      if (!dateTime) return h('span', { class: 'text-gray-400 text-sm' }, '-')

      const formatted = formatDateTimeWithGranularity(dateTime)
      return h('span', { class: 'text-sm' }, formatted)
    },
    size: 130,
  } as TableColumn<any>,
  // Colonne Date de départ
  {
    accessorKey: 'departureDateTime',
    header: ({ column }) => enTeteTriable(column, t('volunteers.table_departure')),
    enableSorting: true,
    sortingFn: (rowA: any, rowB: any, _columnId: string) => {
      const dateA = rowA.original.departureDateTime
      const dateB = rowB.original.departureDateTime

      const parseCustomDate = (dateStr: string | null): number => {
        if (!dateStr) return Number.MAX_SAFE_INTEGER

        const parts = dateStr.split('_')
        const datePart = parts[0]
        const timePart = parts[1] || 'noon'

        const timeMap: Record<string, number> = {
          morning: 6,
          noon: 12,
          afternoon: 14,
          evening: 18,
        }

        const hours = timeMap[timePart] || 12
        const date = new Date(`${datePart}T${hours.toString().padStart(2, '0')}:00:00`)

        return date.getTime()
      }

      const timeA = parseCustomDate(dateA)
      const timeB = parseCustomDate(dateB)

      return timeA - timeB
    },
    cell: ({ row }: any) => {
      const dateTime = row.original.departureDateTime
      if (!dateTime) return h('span', { class: 'text-gray-400 text-sm' }, '-')

      const formatted = formatDateTimeWithGranularity(dateTime)
      return h('span', { class: 'text-sm' }, formatted)
    },
    size: 130,
  } as TableColumn<any>,
  // Colonne Repas (conditionnelle)
  ...(props.edition?.mealsEnabled
    ? [
        {
          accessorKey: 'meals',
          header: t('volunteers.table_meals'),
          cell: ({ row }: any) => {
            const mealSelections = row.original.mealSelections || []
            const acceptedMealsCount = mealSelections.filter((s: any) => s.accepted).length

            return h(
              resolveComponent('UButton'),
              {
                color: acceptedMealsCount > 0 ? 'primary' : 'neutral',
                variant: 'soft',
                size: 'sm',
                onClick: () => emit('open-meals-modal', row.original),
              },
              () => [
                h('span', { class: 'font-medium' }, acceptedMealsCount.toString()),
                h(resolveComponent('UIcon'), {
                  name: 'i-heroicons-chevron-right',
                  class: 'ml-1 h-4 w-4',
                }),
              ]
            )
          },
          size: 100,
        } as TableColumn<any>,
      ]
    : []),
  // Colonne préférences horaires si activée (déplacée après Présence)
  ...(props.volunteersInfo?.askTimePreferences
    ? [
        {
          accessorKey: 'timePreferences',
          header: t('volunteers.table_time_preferences'),
          cell: ({ row }: any) => {
            const preferences = row.original.timePreferences || []
            const allSlots = [
              'early_morning',
              'morning',
              'lunch',
              'early_afternoon',
              'late_afternoon',
              'evening',
              'late_evening',
              'night',
            ]

            return h(
              'div',
              { class: 'grid grid-cols-4 gap-1' },
              allSlots.map((slot) => {
                // Si aucun créneau préféré n'est renseigné, considérer tous les créneaux comme cochés
                const isSelected = preferences.length === 0 || preferences.includes(slot)
                const label = t(`edition.volunteers.time_slots_options.${slot}`)

                return h(
                  resolveComponent('UTooltip'),
                  { text: label, openDelay: 200 },
                  {
                    default: () =>
                      h('div', {
                        class: `w-3 h-3 rounded border ${
                          isSelected
                            ? 'bg-green-500 border-green-600'
                            : 'bg-gray-200 border-gray-300 dark:bg-gray-600 dark:border-gray-500'
                        }`,
                        title: label,
                      }),
                  }
                )
              })
            )
          },
        } as TableColumn<any>,
      ]
    : []),
  // Colonne régime si activée
  ...(props.volunteersInfo?.askDiet
    ? [
        {
          accessorKey: 'dietaryPreference',
          header: t('volunteers.table_diet'),
          cell: ({ row }: any) => {
            const val = row.original.dietaryPreference || 'NONE'
            const key =
              val === 'VEGETARIAN'
                ? t('diet.vegetarian')
                : val === 'VEGAN'
                  ? t('diet.vegan')
                  : t('diet.none')
            return h('span', { class: 'text-xs' }, key)
          },
        } as TableColumn<any>,
      ]
    : []),
  // Colonne allergies si activée
  ...(props.volunteersInfo?.askAllergies
    ? [
        {
          accessorKey: 'allergies',
          header: ({ column }: any) => enTeteTriable(column, t('volunteers.table_allergies')),
          cell: ({ row }: any) => {
            if (!row.original.allergies) return '—'

            const severityBadge = row.original.allergySeverity
              ? h(
                  'span',
                  {
                    class: [
                      'inline-flex items-center px-1.5 py-0.5 rounded text-xs font-medium ml-1',
                      getAllergySeverityBadgeClasses(row.original.allergySeverity),
                    ],
                  },
                  t(getAllergySeverityInfo(row.original.allergySeverity).label)
                )
              : null

            return h('div', { class: 'flex items-center gap-1' }, [
              h('span', { class: 'text-xs truncate block max-w-[120px]' }, row.original.allergies),
              severityBadge,
            ])
          },
        } as TableColumn<any>,
      ]
    : []),
  // Colonne contact d'urgence si activée ou si allergies SEVERE/CRITICAL présentes
  ...(props.volunteersInfo?.askEmergencyContact ||
  tableData.value.some(
    (row: any) => row.allergySeverity && requiresEmergencyContact(row.allergySeverity)
  )
    ? [
        {
          accessorKey: 'emergencyContact',
          header: t('pages.volunteers.emergency_contact'),
          cell: ({ row }: any) => {
            const name = row.original.emergencyContactName
            const phone = row.original.emergencyContactPhone

            if (!name && !phone) return h('span', '—')

            const displayText = [name, phone].filter(Boolean).join(' - ')

            return celluleTexteDetaille(displayText, [
              h('span', { class: 'max-w-xs truncate text-xs' }, displayText),
            ])
          },
        } as TableColumn<any>,
      ]
    : []),
  // Colonne animaux de compagnie si activée
  ...(props.volunteersInfo?.askPets
    ? [
        {
          accessorKey: 'hasPets',
          header: t('volunteers.table_pets'),
          cell: ({ row }: any) => {
            if (!row.original.hasPets) return h('span', '—')
            const petsDetails = row.original.petsDetails
            if (!petsDetails) return h('span', { class: 'text-xs' }, t('common.yes'))
            return celluleTexteDetaille(petsDetails, [
              h('span', { class: 'text-xs' }, t('common.yes')),
              h(resolveComponent('UIcon'), {
                name: 'i-heroicons-information-circle',
                class: 'text-gray-400',
                size: '14',
              }),
            ])
          },
        } as TableColumn<any>,
      ]
    : []),
  // Colonne personnes mineures si activée
  ...(props.volunteersInfo?.askMinors
    ? [
        {
          accessorKey: 'hasMinors',
          header: t('volunteers.table_minors'),
          cell: ({ row }: any) => {
            if (!row.original.hasMinors) return h('span', '—')
            const minorsDetails = row.original.minorsDetails
            if (!minorsDetails) return h('span', { class: 'text-xs' }, t('common.yes'))
            return celluleTexteDetaille(minorsDetails, [
              h('span', { class: 'text-xs' }, t('common.yes')),
              h(resolveComponent('UIcon'), {
                name: 'i-heroicons-information-circle',
                class: 'text-gray-400',
                size: '14',
              }),
            ])
          },
        } as TableColumn<any>,
      ]
    : []),
  // Colonne véhicule si activée
  ...(props.volunteersInfo?.askVehicle
    ? [
        {
          accessorKey: 'hasVehicle',
          header: t('volunteers.table_vehicle'),
          cell: ({ row }: any) => {
            if (!row.original.hasVehicle) return h('span', '—')
            const vehicleDetails = row.original.vehicleDetails
            if (!vehicleDetails) return h('span', { class: 'text-xs' }, t('common.yes'))
            return celluleTexteDetaille(vehicleDetails, [
              h('span', { class: 'text-xs' }, t('common.yes')),
              h(resolveComponent('UIcon'), {
                name: 'i-heroicons-information-circle',
                class: 'text-gray-400',
                size: '14',
              }),
            ])
          },
        } as TableColumn<any>,
      ]
    : []),
  // Colonne compagnon si activée
  ...(props.volunteersInfo?.askCompanion
    ? [
        {
          accessorKey: 'companionName',
          header: t('volunteers.table_companion'),
          cell: ({ row }: any) => {
            const companionName = row.original.companionName
            if (!companionName) return h('span', '—')
            return h('span', { class: 'text-xs' }, companionName)
          },
        } as TableColumn<any>,
      ]
    : []),
  // Colonne liste à éviter si activée
  ...(props.volunteersInfo?.askAvoidList
    ? [
        {
          accessorKey: 'avoidList',
          header: t('volunteers.table_avoid_list'),
          cell: ({ row }: any) => {
            const avoidList = row.original.avoidList
            if (!avoidList) return h('span', '—')
            return celluleTexteDetaille(avoidList, [
              h('span', { class: 'text-xs max-w-[100px] truncate' }, avoidList),
              h(resolveComponent('UIcon'), {
                name: 'i-heroicons-information-circle',
                class: 'text-gray-400',
                size: '14',
              }),
            ])
          },
        } as TableColumn<any>,
      ]
    : []),
  // Colonne compétences si activée
  ...(props.volunteersInfo?.askSkills
    ? [
        {
          accessorKey: 'skills',
          header: t('volunteers.table_skills'),
          cell: ({ row }: any) => {
            const skills = row.original.skills
            if (!skills) return h('span', '—')
            return celluleTexteDetaille(skills, [
              h('span', { class: 'text-xs max-w-[150px] truncate' }, skills),
              h(resolveComponent('UIcon'), {
                name: 'i-heroicons-information-circle',
                class: 'text-gray-400',
                size: '14',
              }),
            ])
          },
        } as TableColumn<any>,
      ]
    : []),
  // Colonne équipes préférées si activée
  ...(props.volunteersInfo?.askTeamPreferences
    ? [
        {
          accessorKey: 'teamPreferences',
          header: t('volunteers.table_team_preferences'),
          cell: ({ row }: any) => {
            const preferences = row.original.teamPreferences || []
            if (preferences.length === 0) return h('span', '—')

            const teams = volunteerTeams.value || []
            return h(
              'div',
              { class: 'flex flex-wrap gap-1' },
              preferences.map((teamId: string) => {
                const team = teams.find((t: any) => t.id === teamId)
                return h(
                  resolveComponent('UBadge'),
                  {
                    key: teamId,
                    color: 'neutral',
                    variant: 'soft',
                    size: 'sm',
                    style: team?.color
                      ? {
                          backgroundColor: team.color + '20',
                          borderColor: team.color,
                          color: team.color,
                        }
                      : undefined,
                  },
                  () => team?.name || teamId
                )
              })
            )
          },
        } as TableColumn<any>,
      ]
    : []),
  // Colonne équipes assignées (nouveau système)
  {
    accessorKey: 'assignedTeams',
    header: t('volunteers.assigned_team'),
    cell: ({ row }: any) => {
      // Priorité au nouveau système teamAssignments
      const teamAssignments = row.original.teamAssignments
      if (teamAssignments && teamAssignments.length > 0) {
        return h(
          'div',
          { class: 'flex flex-wrap gap-1' },
          teamAssignments.map((assignment: any) =>
            h(
              resolveComponent('UBadge'),
              {
                key: assignment.teamId,
                color: 'primary',
                variant: 'soft',
                size: 'sm',
                style: assignment.team?.color
                  ? {
                      backgroundColor: assignment.team.color + '20',
                      borderColor: assignment.team.color,
                      color: assignment.team.color,
                    }
                  : undefined,
              },
              // Une équipe volante porte un éclair : ses membres ne sont pas tenus au volume
              // d'heures des autres, et rien d'autre dans ce tableau ne le dirait.
              () =>
                assignment.team?.isFloatingTeam
                  ? [
                      h(resolveComponent('UIcon'), {
                        name: 'i-heroicons-bolt',
                        class: 'w-3 h-3 mr-1 inline',
                      }),
                      assignment.team?.name || assignment.teamId,
                    ]
                  : assignment.team?.name || assignment.teamId
            )
          )
        )
      }

      // Fallback vers l'ancien système
      const assignedTeams = row.original.assignedTeams
      if (assignedTeams && assignedTeams.length > 0) {
        return h(
          'div',
          { class: 'flex flex-wrap gap-1' },
          assignedTeams.map((teamName: string) =>
            h(
              resolveComponent('UBadge'),
              {
                key: teamName,
                color: 'gray',
                variant: 'soft',
                size: 'xs',
              },
              () => teamName
            )
          )
        )
      }

      return h('span', '—')
    },
  } as TableColumn<any>,
  // Colonne expérience si activée
  ...(props.volunteersInfo?.askExperience
    ? [
        {
          accessorKey: 'hasExperience',
          header: t('pages.volunteers.experience'),
          cell: ({ row }: any) => {
            if (!row.original.hasExperience) return h('span', '—')
            const experienceDetails = row.original.experienceDetails
            if (!experienceDetails) return h('span', { class: 'text-xs' }, t('common.yes'))
            return celluleTexteDetaille(experienceDetails, [
              h('span', { class: 'text-xs' }, t('common.yes')),
              h(resolveComponent('UIcon'), {
                name: 'i-heroicons-information-circle',
                class: 'text-gray-400',
                size: '14',
              }),
            ])
          },
        } as TableColumn<any>,
      ]
    : []),
  {
    id: 'motivation',
    header: t('volunteers.table_motivation'),
    cell: ({ row }) => {
      const mot = row.original.motivation
      if (!mot) return h('span', '—')

      // Si le texte est court (moins de 50 caractères), pas besoin de popover
      if (mot.length <= 50) {
        return h('span', { class: 'text-xs' }, mot)
      }

      // Sinon, utiliser un popover cliquable
      return h(
        resolveComponent('UPopover'),
        {
          mode: 'click',
          content: { side: 'top', align: 'start' },
        },
        {
          default: () =>
            h(
              'div',
              {
                class:
                  'max-w-xs truncate cursor-pointer text-xs hover:text-primary-500 transition-colors',
                title: t('common.click_to_view_full'),
              },
              mot
            ),
          content: () =>
            h('div', { class: 'p-4 max-w-md' }, [
              h('p', { class: 'text-sm whitespace-pre-wrap' }, mot),
            ]),
        }
      )
    },
  },
  {
    id: 'source',
    header: t('volunteers.table_source'),
    cell: ({ row }) => {
      const source = row.original.source
      const addedBy = row.original.addedBy
      const addedAt = row.original.addedAt

      // Si c'est une candidature spontanée
      if (source === 'APPLICATION') {
        return h(
          resolveComponent('UBadge'),
          {
            color: 'neutral',
            variant: 'soft',
            class: 'text-xs',
          },
          () => t('volunteers.source_application')
        )
      }

      // Si c'est un ajout manuel
      if (source === 'MANUAL') {
        // Construire le texte du tooltip
        const addedByName = addedBy
          ? formatUserFullName(addedBy, t) || addedBy.pseudo
          : t('common.unknown')
        const addedAtFormatted = addedAt ? formatDate(addedAt) : ''

        const tooltipText = t('volunteers.added_manually_tooltip', {
          name: addedByName,
          date: addedAtFormatted,
        })

        return celluleTexteDetaille(tooltipText, [
          h(
            resolveComponent('UBadge'),
            { color: 'primary', variant: 'soft', class: 'text-xs' },
            () => t('volunteers.source_manual')
          ),
        ])
      }

      return h('span', '—')
    },
    size: 120,
  },
  {
    id: 'actions',
    header: t('common.actions'),
  },
])

function getRowItems(row: TableRow<any>): ContextMenuItem[] {
  const items: ContextMenuItem[] = [
    {
      type: 'label' as const,
      label: `#${row.original.id} - ${row.original.user.pseudo} (${formatUserFullName(row.original.user, t)})`,
    },
  ]

  if (props.canManageVolunteers) {
    items.push({
      label: t('common.edit'),
      icon: 'i-heroicons-pencil-square',
      onSelect() {
        openEditApplicationModal(row.original)
      },
    })

    if (row.original.status === 'PENDING') {
      items.push({ type: 'separator' })
      items.push({
        label: t('volunteers.action_accept'),
        icon: 'i-heroicons-check-circle',
        color: 'success',
        disabled:
          applicationsActingId.value === row.original.id && actingAction.value === 'ACCEPTED',
        onSelect() {
          decideApplication(row.original, 'ACCEPTED')
        },
      })
      items.push({
        label: t('volunteers.action_reject'),
        icon: 'i-heroicons-x-circle',
        color: 'error',
        disabled:
          applicationsActingId.value === row.original.id && actingAction.value === 'REJECTED',
        onSelect() {
          decideApplication(row.original, 'REJECTED')
        },
      })
      if (row.original.source === 'MANUAL') {
        items.push({ type: 'separator' })
        items.push({
          label: t('volunteers.action_delete'),
          icon: 'i-heroicons-trash',
          color: 'error',
          onSelect() {
            confirmDeleteApplication(row.original)
          },
        })
      }
    }

    if (row.original.status === 'ACCEPTED') {
      items.push({
        label: t('volunteers.action_edit_teams'),
        icon: 'i-heroicons-user-group',
        color: 'primary',
        onSelect() {
          openEditTeamsModal(row.original)
        },
      })
      items.push({
        label: t('gestion.volunteers.action_add_comment'),
        icon: 'i-heroicons-chat-bubble-left-right',
        color: 'warning',
        onSelect() {
          openCommentModal(row.original)
        },
      })
      items.push({ type: 'separator' })
      items.push({
        label: t('volunteers.action_back_pending'),
        icon: 'i-heroicons-arrow-uturn-left',
        color: 'warning',
        disabled:
          applicationsActingId.value === row.original.id && actingAction.value === 'PENDING',
        onSelect() {
          confirmBackToPending(row.original)
        },
      })
      if (row.original.source === 'MANUAL') {
        items.push({ type: 'separator' })
        items.push({
          label: t('volunteers.action_delete'),
          icon: 'i-heroicons-trash',
          color: 'error',
          onSelect() {
            confirmDeleteApplication(row.original)
          },
        })
      }
    } else if (row.original.status === 'REJECTED') {
      items.push({ type: 'separator' })
      items.push({
        label: t('volunteers.action_back_pending'),
        icon: 'i-heroicons-arrow-uturn-left',
        color: 'warning',
        disabled:
          applicationsActingId.value === row.original.id && actingAction.value === 'PENDING',
        onSelect() {
          confirmBackToPending(row.original)
        },
      })
      if (row.original.source === 'MANUAL') {
        items.push({ type: 'separator' })
        items.push({
          label: t('volunteers.action_delete'),
          icon: 'i-heroicons-trash',
          color: 'error',
          onSelect() {
            confirmDeleteApplication(row.original)
          },
        })
      }
    }
  } else {
    items.push({
      label: t('common.no_permission'),
    })
  }

  return items
}

const items = ref<ContextMenuItem[]>([])

function onContextmenu(_e: Event, row: TableRow<any>) {
  items.value = getRowItems(row)
}

// Initialisation
onMounted(() => {
  refreshApplications()
})

// Watchers
watch(
  sorting,
  () => {
    serverPagination.value.page = 1
    refreshApplications()
  },
  { deep: true }
)

/** Les colonnes que le lecteur a le droit de masquer — l'URL ne peut pas en cacher d'autres. */
const columns = computed(() =>
  billetterieDisponible
    ? toutesLesColonnes.value
    : toutesLesColonnes.value.filter(
        (c) => (c as { accessorKey?: string }).accessorKey !== 'billet'
      )
)

const colonnesMasquables = computed(() => colonnesMasquablesDe(columns.value))

/*
 * Le choix des colonnes survit au rechargement, et se partage par le lien.
 *
 * L'URL ne porte que l'ÉCART à l'état d'arrivée : rien tant qu'on n'a rien réglé.
 */
const DEFAUTS_DE_COLONNES = { id: false }
const { visibilite: columnVisibility } = useColonnesDansUrl(colonnesMasquables, {
  defauts: DEFAUTS_DE_COLONNES,
})

// Déclencheur de recherche global (debounce simple)
let searchTimeout: any
watch(globalFilter, () => {
  clearTimeout(searchTimeout)
  searchTimeout = setTimeout(() => {
    serverPagination.value.page = 1
    refreshApplications()
  }, 350)
})

// Fonction pour ouvrir le modal d'édition d'une candidature
const openEditApplicationModal = (application: any) => {
  currentEditApplication.value = application
  editModalOpen.value = true
}

// Fonction pour fermer le modal d'édition
const closeEditApplicationModal = () => {
  editModalOpen.value = false
  currentEditApplication.value = null
}

// Fonction pour sauvegarder les modifications d'une candidature (ApplicationModal)
const handleEditApplicationUpdate = async (data: any) => {
  try {
    // Le modal expose le régime alimentaire sous la clé `dietPreference`,
    // mais l'API (updateVolunteerApplication) attend `dietaryPreference`.
    // Sans ce mapping, la nouvelle valeur arrive en `undefined` côté serveur
    // et n'est jamais enregistrée (bien que la requête réponde en succès).
    const { dietPreference, ...rest } = data

    // Appeler l'API pour sauvegarder les changements via l'utilitaire
    await updateVolunteerApplication(props.editionId, {
      ...rest,
      dietaryPreference: dietPreference,
    })

    // Rafraîchir les données
    emit('refreshVolunteersInfo')
    emit('refreshTeamAssignments')
    refreshApplications()

    // Fermer le modal
    closeEditApplicationModal()

    toast.add({
      title: t('volunteers.application_updated'),
      description: t('volunteers.notification_sent_to_volunteer'),
      color: 'success',
    })
  } catch (error: any) {
    toast.add({
      title: t('common.error'),
      description: error?.message || t('volunteers.update_error'),
      color: 'error',
    })
  }
}

// Exposer les méthodes utiles
defineExpose({
  refreshApplications,
})
</script>
