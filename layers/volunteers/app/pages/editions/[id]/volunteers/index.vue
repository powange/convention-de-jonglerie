<template>
  <div v-if="edition">
    <EditionHeader :edition="edition" current-page="volunteers" />

    <div class="space-y-6">
      <!-- Amené ici par la détection de position : le dire, et offrir d'en repartir. -->
      <EditionBandeauSurPlace />

      <!-- Message d'information pour les éditeurs/gestionnaires quand la page n'est pas publique -->
      <ClientOnly>
        <UAlert
          v-if="closedVisibilityReason"
          color="info"
          variant="subtle"
          icon="i-heroicons-eye"
          :title="closedVisibilityReason"
        />
      </ClientOnly>

      <!-- Le planning n'est pas encore publié : sans ce bandeau, un bénévole accepté arrive sur
           une page sans créneau et conclut à une panne — ou pire, qu'on l'a désaffecté. -->
      <ClientOnly>
        <UAlert
          v-if="
            authStore.isAuthenticated &&
            volunteersMode === 'INTERNAL' &&
            !planningPublie &&
            (myApplication?.status === 'ACCEPTED' ||
              mesEquipesOrganisateur.length > 0 ||
              estResponsableDEquipe)
          "
          :color="estResponsableDEquipe ? 'warning' : 'info'"
          variant="subtle"
          :icon="estResponsableDEquipe ? 'i-heroicons-eye' : 'i-heroicons-clock'"
          :title="
            estResponsableDEquipe
              ? t('volunteers.planning_preview_leader_title')
              : t('volunteers.planning_not_published_title')
          "
          :description="
            estResponsableDEquipe
              ? t('volunteers.planning_preview_leader_description')
              : t('volunteers.planning_not_published_description')
          "
        />
      </ClientOnly>

      <ClientOnly>
        <!-- Ses propres créneaux d'abord : c'est ce que le bénévole vient chercher.
             Le planning de toute l'édition, plus large, vient ensuite. -->
        <!-- Aussi pour un organisateur rattaché à une équipe : il tient des créneaux sans avoir
             de candidature, et ne les voyait donc nulle part. -->
        <EditionVolunteerMySlotsCard
          v-if="
            authStore.isAuthenticated &&
            volunteersMode === 'INTERNAL' &&
            peutVoirLePlanning &&
            (myApplication?.status === 'ACCEPTED' || mesEquipesOrganisateur.length > 0)
          "
          :edition-id="editionId"
          :user-id="authStore.user?.id"
          :fuseau="(edition as any)?.timezone ?? null"
          repliable-sur-mobile
          deplie-par-defaut
          @ouvrir="ouvrirDetailDepuisMesCreneaux"
        />

        <!-- L'échange se propose depuis le planning : c'est en le regardant qu'on s'aperçoit
             qu'on ne pourra pas tenir un créneau. Réservé aux bénévoles acceptés, seuls à en
             avoir. -->
        <div
          v-if="
            authStore.isAuthenticated &&
            myApplication?.status === 'ACCEPTED' &&
            volunteersMode === 'INTERNAL' &&
            echangesOuverts &&
            planningPublie &&
            !myApplication?.estVolant
          "
          class="flex justify-end"
        >
          <UButton
            variant="outline"
            color="neutral"
            icon="i-lucide-arrow-left-right"
            :to="`/editions/${edition.id}/volunteers/swaps`"
            :label="t('volunteers.swap_title')"
          />
        </div>

        <!-- Bénévole volant : son planning est vide par construction, et un écran vide se lit
             comme un oubli. Le message dit son rôle et reste affiché même quand on lui pose des
             créneaux de renfort, qui apparaissent alors dans la carte du planning juste dessous. -->
        <UAlert
          v-if="
            authStore.isAuthenticated &&
            myApplication?.status === 'ACCEPTED' &&
            volunteersMode === 'INTERNAL' &&
            myApplication?.estVolant
          "
          color="info"
          variant="soft"
          icon="i-heroicons-bolt"
          :title="t('volunteers.floating_volunteer_title')"
          :description="t('volunteers.floating_volunteer_hint')"
        />

        <!-- Réservé à une équipe autonome : ses créneaux se décident là-bas, hors de l'outil. Son
             planning peut donc rester vide longtemps, et sans ce message il attendrait une
             affectation qui ne viendra jamais d'ici. -->
        <UAlert
          v-if="
            authStore.isAuthenticated &&
            myApplication?.status === 'ACCEPTED' &&
            volunteersMode === 'INTERNAL' &&
            myApplication?.estReserve
          "
          color="neutral"
          variant="soft"
          icon="i-heroicons-lock-closed"
          :title="t('volunteers.autonomous_volunteer_title')"
          :description="t('volunteers.autonomous_volunteer_hint')"
        />

        <!-- Planning Card - Visible seulement pour les bénévoles acceptés, planning publié -->
        <EditionVolunteerPlanningCard
          v-if="
            authStore.isAuthenticated &&
            volunteersMode === 'INTERNAL' &&
            (myApplication?.status === 'ACCEPTED' || estResponsableDEquipe) &&
            peutVoirLePlanning
          "
          :edition="edition"
          :can-manage-volunteers="false"
          :current-user-id="authStore.user?.id"
          repliable-sur-mobile
          :format-date="formatDate"
          :format-date-time-range="formatDateTimeRange"
          @slot-click="openSlotDetailsModal"
        />

        <!-- Carte « Mes équipes » — pour qui est RESPONSABLE d'au moins une équipe.
             ⚠️ La condition portait sur `myApplication.status === 'ACCEPTED'` et sur les
             affectations de cette candidature. Un responsable d'équipe qui tient ce rôle comme
             organisateur n'a pas de candidature : la carte ne s'affichait jamais pour lui. Le
             planning, juste au-dessus, le reconnaissait pourtant — il voyait les créneaux de ses
             équipes sans pouvoir ni lister ses bénévoles ni leur écrire.
             `estResponsableDEquipe` vient de `my-leader-teams`, qui réunit les deux titres : c'est
             la même source que celle qui ouvre le planning en avance, donc les deux cartes
             apparaissent désormais ensemble ou pas du tout. -->
        <EditionVolunteerMyTeamsCard
          v-if="authStore.isAuthenticated && volunteersMode === 'INTERNAL' && estResponsableDEquipe"
          :edition-id="editionId"
          :equipes="mesEquipesResponsable"
          repliable-sur-mobile
          @volunteer-click="ouvrirCreneauxDuBenevole"
        />

        <!-- Carte "Mes repas" - Visible pour les bénévoles acceptés -->
        <EditionVolunteerMealsCard
          v-if="
            edition?.mealsEnabled &&
            authStore.isAuthenticated &&
            myApplication?.status === 'ACCEPTED' &&
            volunteersMode === 'INTERNAL'
          "
          :edition-id="editionId"
          repliable-sur-mobile
        />
      </ClientOnly>

      <!-- Ouverte d'emblée pour qui n'a pas encore candidaté : c'est la carte qui porte le bouton
           de candidature et la présentation du bénévolat, donc tout ce qu'un nouveau venu est là
           pour lire. Une fois la candidature déposée, elle se replie sur mobile comme les autres —
           l'essentiel devient alors ses créneaux, juste au-dessus.

           `myApplication` n'arrive qu'après la session : c'est pourquoi `CarteRepliable` suit ce
           défaut jusqu'au premier geste de l'utilisateur, au lieu de le lire une seule fois. -->
      <EditionVolunteerCarteRepliable
        :titre="t('edition.volunteers.title')"
        icone="i-heroicons-hand-raised"
        repliable-sur-mobile
        :deplie-par-defaut="!myApplication"
        class="mb-6"
      >
        <template #actions>
          <!-- Même règle que l'accès en aperçu : gérer les bénévoles OU modifier l'édition. Le
               bouton suivait `canManageEdition`, qui ignore le droit de gérer les bénévoles : un
               organisateur qui n'avait que lui ne le voyait pas. -->
          <div v-if="peutGererBenevoles" class="flex items-center gap-2">
            <UButton
              size="xs"
              color="primary"
              variant="soft"
              icon="i-heroicons-cog-6-tooth"
              :to="`/editions/${edition?.id}/gestion`"
            >
              {{ t('common.manage') }}
            </UButton>
          </div>
        </template>

        <div class="space-y-6">
          <ClientOnly>
            <!-- Candidature existante (affichée en premier si l'utilisateur a postulé) -->
            <div v-if="authStore.isAuthenticated && volunteersMode === 'INTERNAL' && myApplication">
              <UCard
                variant="subtle"
                class="border border-gray-200 dark:border-gray-700 bg-white/60 dark:bg-gray-800/40"
              >
                <div class="space-y-2">
                  <div class="flex items-center justify-between">
                    <h4 class="text-sm font-semibold flex items-center gap-1">
                      <UIcon name="i-heroicons-user" class="text-primary-500" />
                      {{ t('volunteers.my_application_title') }}
                    </h4>
                    <UBadge
                      :color="volunteerStatusColor(myApplication.status)"
                      variant="soft"
                      class="uppercase"
                    >
                      {{ volunteerStatusLabel(myApplication.status) }}
                    </UBadge>
                  </div>
                  <div class="text-xs space-y-1">
                    <span
                      v-if="myApplication.status === 'PENDING'"
                      class="block text-gray-600 dark:text-gray-400"
                      >{{ t('volunteers.my_application_pending') }}</span
                    >
                    <span
                      v-else-if="myApplication.status === 'ACCEPTED'"
                      class="block text-gray-600 dark:text-gray-400"
                      >{{ t('volunteers.my_application_accepted') }}</span
                    >
                    <span
                      v-else-if="myApplication.status === 'REJECTED'"
                      class="block text-gray-600 dark:text-gray-400"
                      >{{ t('volunteers.my_application_rejected') }}</span
                    >
                  </div>
                  <div class="flex flex-wrap items-center gap-2">
                    <UButton
                      color="primary"
                      variant="soft"
                      icon="i-heroicons-list-bullet"
                      :to="'/profile/mes-candidatures-benevole'"
                    >
                      {{ t('volunteers.view_all_applications') }}
                    </UButton>
                    <UButton
                      v-if="myApplication.status === 'ACCEPTED' && messagerieDisponible"
                      color="success"
                      variant="soft"
                      icon="i-heroicons-chat-bubble-bottom-center-text"
                      :loading="contactEnCours"
                      @click="contacterResponsables(editionId)"
                    >
                      {{ t('pages.volunteers.contact_organizer') }}
                    </UButton>
                    <UButton
                      v-if="myApplication.status === 'PENDING'"
                      size="xs"
                      color="primary"
                      variant="soft"
                      icon="i-heroicons-pencil-square"
                      @click="openEditApplicationModal"
                    >
                      {{ t('volunteers.edit_application') }}
                    </UButton>
                    <UButton
                      v-if="myApplication.status === 'PENDING'"
                      size="xs"
                      color="error"
                      variant="soft"
                      :loading="volunteersWithdrawing"
                      @click="withdrawApplication"
                    >
                      {{ t('volunteers.withdraw') }}
                    </UButton>
                  </div>
                </div>
              </UCard>
            </div>
          </ClientOnly>

          <!-- Description -->
          <div>
            <div class="prose dark:prose-invert max-w-none text-sm">
              <template v-if="volunteersInfo?.description">
                <!-- Contenu HTML déjà nettoyé via markdownToHtml (rehype-sanitize) -->
                <!-- eslint-disable vue/no-v-html -->
                <div
                  :class="[
                    shouldReduceDescription && !showFullDescription ? 'overflow-hidden' : '',
                  ]"
                  :style="
                    shouldReduceDescription && !showFullDescription
                      ? {
                          display: '-webkit-box',
                          WebkitLineClamp: '3',
                          WebkitBoxOrient: 'vertical',
                          overflow: 'hidden',
                        }
                      : {}
                  "
                  v-html="volunteersDescriptionHtml"
                />
                <!-- eslint-enable vue/no-v-html -->
                <div v-if="shouldReduceDescription && volunteersInfo?.description" class="mt-2">
                  <UButton
                    size="xs"
                    variant="ghost"
                    color="primary"
                    :icon="
                      showFullDescription ? 'i-heroicons-chevron-up' : 'i-heroicons-chevron-down'
                    "
                    @click="showFullDescription = !showFullDescription"
                  >
                    {{ showFullDescription ? t('common.show_less') : t('common.show_more') }}
                  </UButton>
                </div>
              </template>
              <template v-else>
                <p class="text-gray-500">
                  {{ t('volunteers.no_description') }}
                </p>
              </template>
            </div>
          </div>

          <!-- Mode EXTERNAL: bouton accessible à tous -->
          <div
            v-if="
              volunteersMode === 'EXTERNAL' && volunteersInfo?.open && volunteersInfo?.externalUrl
            "
            class="flex items-center gap-3"
          >
            <UButton
              size="sm"
              color="primary"
              icon="i-heroicons-arrow-top-right-on-square"
              :to="volunteersInfo.externalUrl"
              target="_blank"
            >
              {{ t('volunteers.apply') }}
            </UButton>
            <span class="text-xs text-gray-500 truncate max-w-full">{{
              volunteersInfo.externalUrl
            }}</span>
          </div>

          <ClientOnly>
            <!-- Bouton pour postuler (seulement si l'utilisateur n'a pas encore postulé) -->
            <div
              v-if="authStore.isAuthenticated && volunteersMode === 'INTERNAL' && !myApplication"
            >
              <div v-if="!volunteersInfo?.open" class="space-y-2">
                <UAlert
                  color="warning"
                  variant="subtle"
                  icon="i-heroicons-lock-closed"
                  :title="t('volunteers.closed_message')"
                />
                <!-- Réservé à qui gère le recrutement : relire son questionnaire avant de
                     l'ouvrir, sans le rendre soumettable pour autant. -->
                <div v-if="apercuFormulaire" class="flex justify-end">
                  <UButton
                    size="sm"
                    color="neutral"
                    variant="outline"
                    icon="i-heroicons-eye"
                    @click="openApplyModal"
                  >
                    {{ t('volunteers.preview_form') }}
                  </UButton>
                </div>
              </div>
              <div v-else>
                <UCard
                  variant="subtle"
                  class="border border-gray-200 dark:border-gray-700 bg-white/60 dark:bg-gray-800/40"
                >
                  <div class="flex items-center justify-between gap-4">
                    <div class="text-xs text-gray-600 dark:text-gray-400">
                      {{ t('volunteers.apply_description') }}
                    </div>
                    <UButton
                      size="sm"
                      color="primary"
                      icon="i-heroicons-hand-raised"
                      @click="openApplyModal"
                    >
                      {{ t('volunteers.apply') }}
                    </UButton>
                  </div>
                </UCard>
              </div>
            </div>
            <div
              v-else-if="!authStore.isAuthenticated && volunteersMode === 'INTERNAL'"
              class="text-sm text-gray-500"
            >
              {{ t('volunteers.login_prompt') }}
            </div>
          </ClientOnly>
        </div>
      </EditionVolunteerCarteRepliable>

      <!-- Modal candidature bénévole -->
      <EditionVolunteerApplicationModal
        v-if="showApplyModal"
        v-model="showApplyModal"
        :volunteers-info="volunteersInfo"
        :edition="edition"
        :user="authStore.user"
        :applying="volunteersApplying"
        :can-manage-edition="canManageEdition"
        :apercu="apercuFormulaire"
        :server-errors="erreursServeur"
        @close="closeApplyModal"
        @submit="applyAsVolunteer"
      />

      <!-- Modal édition de candidature -->
      <EditionVolunteerApplicationModal
        v-if="showEditApplicationModal"
        v-model="showEditApplicationModal"
        :volunteers-info="volunteersInfo"
        :edition="edition"
        :user="authStore.user"
        :applying="false"
        :is-editing="true"
        :existing-application="myApplication"
        :can-manage-edition="canManageEdition"
        :server-errors="erreursServeur"
        @close="closeEditApplicationModal"
        @update="updateVolunteerApplication"
      />

      <!-- Les créneaux d'un bénévole, ouverts depuis la carte « Mes équipes ».
           Même composant que dans la gestion du planning : c'est la page qui le porte, parce que
           c'est elle qui tient les créneaux, le formateur de date et le fuseau. -->
      <EditionVolunteerPlanningVolunteerSlotsModal
        v-model="creneauxBenevoleModalOpen"
        :user="benevoleObserve"
        :time-slots="(creneauxDuPlanning as any) ?? []"
        :teams="(equipesDesCreneaux as any) ?? []"
        :format-date="formatDate"
        :fuseau="(edition as any)?.timezone ?? null"
        @slot-click="openSlotDetailsModal"
      />

      <!-- Modal détails de créneau (lecture seule) -->
      <EditionVolunteerPlanningSlotDetailsModal
        v-if="showSlotDetailsModal && selectedSlot"
        v-model="showSlotDetailsModal"
        :time-slot="selectedSlot"
        :teams="(fetchedTeams as any) || []"
        :fuseau="(edition as any)?.timezone ?? null"
      />
    </div>
    <UiConfirmationDemandee :confirmation="confirmation" />
  </div>
  <div v-else>
    <p>{{ t('edition.loading_details') }}</p>
  </div>
</template>

<script setup lang="ts">
// App components & stores
import { useAuthStore } from '~/stores/auth'
import { useEditionStore } from '~/stores/editions'

import { useVolunteerTeams, useVolunteerSettings } from '#imports'

import { requiresEmergencyContact } from '#core/app/utils/allergy-severity'
import { getEditionDisplayName } from '#core/app/utils/editionName'
import { markdownToHtml } from '#core/app/utils/markdown'
import {
  extraireErreursChamps,
  messageErreurValidation,
} from '#volunteers/app/utils/erreurs-validation'
import {
  updateVolunteerApplication as updateVolunteerApplicationAPI,
  submitVolunteerApplication,
  withdrawVolunteerApplication,
} from '#volunteers/app/utils/volunteer-application-api'

const { t } = useI18n()
const { formatDateTimeRange: formaterPlage, formatDate: formaterDate } = useDateFormat()

const toast = useToast()
const editionStore = useEditionStore()
const authStore = useAuthStore()
const editionId = useEditionId()

// Utiliser le composable pour les paramètres des bénévoles
const { settings: volunteersInfo, fetchSettings: fetchVolunteersSettings } =
  useVolunteerSettings(editionId)

// Récupérer les équipes pour la modal de créneau
const editionIdComputed = computed(() => editionId)

// Même bouton que sur la liste des candidatures du profil, même logique : le bénévole accepté
// peut joindre les responsables bénévoles de l'édition sans quitter la page.
const { contacter: contacterResponsables, loading: contactEnCours } =
  useContactResponsablesBenevoles()
/** Pas de messagerie dans l'app (`benevoles.messagerie`, cf. app.config du layer) : pas de contact. */
const messagerieDisponible = useAppConfig().benevoles?.messagerie !== false
const { teams: fetchedTeams } = useVolunteerTeams(editionIdComputed)

// Candidature de l'utilisateur
const myApplication = ref<any>(null)

/**
 * Les équipes auxquelles l'utilisateur est rattaché comme organisateur. Liste vide dans
 * l'immense majorité des cas — c'est ce qui distingue un organisateur du bénévolat du reste
 * des visiteurs de cette page.
 */
const mesEquipesOrganisateur = ref<Array<{ id: string; name: string; isLeader: boolean }>>([])

/**
 * Les équipes dont on est RESPONSABLE, bénévole ou organisateur.
 *
 * Distinct de `mesEquipesOrganisateur`, qui ne couvre que le second titre : un bénévole nommé
 * responsable n'y figure pas. Le point d'API, lui, réunit les deux.
 */
type EquipeDirigee = {
  id: string
  name: string
  description?: string | null
  color?: string | null
}

const mesEquipesResponsable = ref<EquipeDirigee[]>([])

const chargerMesEquipesResponsable = async () => {
  if (!authStore.isAuthenticated) {
    mesEquipesResponsable.value = []
    return
  }
  try {
    mesEquipesResponsable.value =
      (await $fetch<EquipeDirigee[]>(`/api/editions/${editionId}/volunteers/my-leader-teams`)) ?? []
  } catch {
    // Un échec ne doit pas ouvrir : sans réponse, on s'en tient à ce que le réglage dit.
    mesEquipesResponsable.value = []
  }
}

/** Responsable d'au moins une équipe : c'est ce qui donne la relecture anticipée. */
const estResponsableDEquipe = computed(() => mesEquipesResponsable.value.length > 0)

/**
 * Le planning est-il montrable à cette personne&nbsp;?
 *
 * Publié pour tout le monde, ou non publié mais relu par un responsable d'équipe. Le serveur
 * décide seul de ce qu'il en rend — ses équipes en détail, le reste en anonyme ; cette condition
 * ne fait que rendre l'écran cohérent avec lui.
 */
const peutVoirLePlanning = computed(() => planningPublie.value || estResponsableDEquipe.value)

const chargerMesEquipesOrganisateur = async () => {
  if (!authStore.isAuthenticated) {
    mesEquipesOrganisateur.value = []
    return
  }
  try {
    const reponse = await $fetch<{
      data?: { teams?: Array<{ id: string; name: string; isLeader: boolean }> }
    }>(`/api/editions/${editionId}/volunteers/my-organizer-teams`)
    mesEquipesOrganisateur.value = reponse?.data?.teams ?? []
  } catch {
    // Un échec ne doit pas priver la page du reste : on retombe sur « pas concerné ».
    mesEquipesOrganisateur.value = []
  }
}

// Modal de détails de créneau
const showSlotDetailsModal = ref(false)

const selectedSlot = ref<any>(null)

// Expose constants early (avant tout await)
defineExpose({})
await editionStore.fetchEditionById(editionId)
const edition = computed(() => editionStore.getEditionById(editionId))

/**
 * Les formateurs transmis aux cartes, déjà ancrés au fuseau de l'ÉDITION.
 *
 * ⚠️ POURQUOI LES LIER ICI PLUTÔT QUE DE LES PASSER NUS. Sans fuseau, `useDateFormat` retombe sur
 * `Europe/Paris` — un repli délibéré, mais qui n'est juste que pour les éditions françaises. Ces
 * deux fonctions descendent dans le planning et dans la modale des créneaux d'un bénévole : une
 * édition au Québec y annonçait des heures parisiennes, et un créneau de fin de soirée pouvait
 * même changer de journée.
 *
 * Les lier une fois vaut mieux que d'ajouter l'argument à chaque appel chez l'enfant : un appel
 * oublié ne se voit pas, il affiche simplement une autre heure.
 *
 * 📍 DÉCLARÉ SOUS `edition`, et pas plus haut : un `computed` qui lirait une référence pas encore
 * initialisée fait lever le `setup` entier, donc une page blanche — ni le typage ni les tests ne
 * le voient. Le dépôt l'a déjà payé une fois.
 */
const fuseauDeLEdition = computed(() => (edition.value as any)?.timezone ?? null)
const formatDate = (date: string) => formaterDate(date, fuseauDeLEdition.value)
const formatDateTimeRange = (debut: string, fin: string) =>
  formaterPlage(debut, fin, fuseauDeLEdition.value)

/**
 * La page publique n'est accessible que si `volunteersPagePublic` est activé.
 *
 * Trois exceptions, et elles doivent correspondre **exactement** à ce que l'onglet de l'en-tête
 * laisse espérer : éditeurs et gestionnaires de bénévoles y accèdent en aperçu — un bandeau les
 * prévient que la page n'est pas publique —, et le bénévole **accepté** y consulte son planning.
 *
 * Cette dernière manquait, alors que l'onglet lui était bel et bien affiché : il menait droit à
 * un 404. Toute divergence entre les deux règles se paie de cette façon, d'où le soin à les
 * garder jumelles.
 */
{
  const e = edition.value as { volunteersPagePublic?: boolean } | undefined
  const isPagePublic = e?.volunteersPagePublic === true
  if (!isPagePublic) {
    // Relevé une fois : les deux droits demandent un identifiant, et un visiteur non connecté
    // n'en a pas. Sans utilisateur, aucun des deux ne peut être accordé.
    const userId = authStore.user?.id
    const canEditEdition = e && userId ? editionStore.canEditEdition(e as any, userId) : false
    const canManageVolunteers =
      e && userId ? editionStore.canManageVolunteers(e as any, userId) : false

    let estBenevoleAccepte = false
    if (!canEditEdition && !canManageVolunteers && authStore.user?.id) {
      try {
        // `useRequestFetch` et non `$fetch` : au rendu serveur, seul le premier transmet le
        // cookie de session. Sans lui, l'appel partirait anonyme, répondrait 401, et le bénévole
        // accepté verrait un 404 avant même l'hydratation.
        const requete = useRequestFetch()
        const reponse = await requete<{ status?: string | null }>(
          `/api/editions/${editionId}/volunteers/applications/status`
        )
        estBenevoleAccepte = reponse?.status === 'ACCEPTED'
      } catch {
        estBenevoleAccepte = false
      }
    }

    if (!canEditEdition && !canManageVolunteers && !estBenevoleAccepte) {
      throw createError({
        statusCode: 404,
        statusMessage: 'Page not found',
        fatal: true,
      })
    }
  }
}

// Métadonnées SEO avec le nom de l'édition
/** Les échanges peuvent être fermés par l'organisateur ; ouverts par défaut. */
const echangesOuverts = computed(() => (edition.value as any)?.volunteersSwapsEnabled !== false)

/**
 * Le planning est-il publié pour cette édition ?
 *
 * Lu depuis les RÉGLAGES et non depuis la candidature : un organisateur rattaché à une équipe
 * tient des créneaux sans avoir postulé, et il a besoin de la même explication. Passer par la
 * candidature le laissait sans réponse.
 *
 * `=== true` et non `!== false` : l'absence vaut « non publié », le choix le plus prudent — mieux
 * vaut un bandeau de trop qu'un planning montré alors qu'on le croyait caché.
 *
 * ⚠️ Ce calcul ne PROTÈGE rien : les endpoints filtrent déjà. Il sert à rendre l'écran cohérent
 * avec ce que le serveur renvoie, et surtout à dire POURQUOI la page est vide.
 */
const planningPublie = computed(() => volunteersInfo.value?.planningPublished === true)

const editionName = computed(() => (edition.value ? getEditionDisplayName(edition.value) : ''))

const editionDateRange = computed(() =>
  edition.value ? formatDateTimeRange(edition.value.startDate, edition.value.endDate) : ''
)

const seoTitle = computed(() => {
  if (!edition.value) return 'Bénévolat'
  return `Bénévolat - ${editionName.value}`
})

const seoDescription = computed(() => {
  if (!edition.value) return ''
  const name = editionName.value
  const date = editionDateRange.value
  const location = edition.value.city || ''
  return `Rejoignez l'équipe de bénévoles pour ${name}. Participez à l'organisation de cet événement de jonglerie ${date} à ${location}.`
})

useSeoMeta({
  title: seoTitle,
  description: seoDescription,
})

// Condition pour réduire la description (maintenant toujours false pour afficher entièrement)
const shouldReduceDescription = computed(() => {
  // Afficher toujours la description entièrement
  return false
})

// Ancien calcul, transmis aux sous-composants (le bouton « Gérer » suit `peutGererBenevoles`)
const canManageEdition = computed(() => {
  if (!authStore.user || !edition.value) return false
  // Super Admin en mode admin
  if (authStore.isAdminModeActive) return true
  if (edition.value.creatorId && edition.value.creatorId === authStore.user.id) return true
  const collab = edition.value.convention?.organizers?.find(
    (c: any) => c.user.id === authStore.user!.id
  )
  if (!collab) return false
  const rights = collab.rights || {}
  return !!(
    rights.editAllEditions ||
    rights.deleteAllEditions ||
    rights.manageOrganizers ||
    rights.editConvention
  )
})

// Message d'info quand la page est visible grâce aux droits d'éditeur/gestionnaire
// (page publique désactivée OU candidatures fermées)
/**
 * Droit d'entrer dans les coulisses du recrutement.
 *
 * Même règle que l'accès à la page en aperçu, plus haut : gérer les bénévoles suffit, éditer
 * l'édition aussi. Nommé une fois ici plutôt que recalculé à chaque endroit qui en dépend.
 */
const peutGererBenevoles = computed(() => {
  if (!edition.value || !authStore.user?.id) return false
  return (
    editionStore.canEditEdition(edition.value, authStore.user.id) ||
    editionStore.canManageVolunteers(edition.value, authStore.user.id)
  )
})

/**
 * Aperçu du formulaire, quand les candidatures sont fermées.
 *
 * Un organisateur qui vient de composer son questionnaire doit pouvoir le relire tel que les
 * bénévoles le verront, sans avoir à ouvrir le recrutement pour cela — donc sans exposer un
 * recrutement qui n'est pas prêt. La soumission reste refusée, à l'écran comme au serveur.
 */
const apercuFormulaire = computed(() => !volunteersInfo.value?.open && peutGererBenevoles.value)

const closedVisibilityReason = computed<string | null>(() => {
  if (!edition.value || !authStore.user?.id) return null
  const e = edition.value as {
    volunteersOpen?: boolean
    volunteersPagePublic?: boolean
  }
  const isPagePublic = e.volunteersPagePublic === true
  const isOpen = e.volunteersOpen === true
  // Tout est public et ouvert → pas de message
  if (isPagePublic && isOpen) return null

  const canEdit = editionStore.canEditEdition(edition.value, authStore.user.id)
  const canManage = editionStore.canManageVolunteers(edition.value, authStore.user.id)
  if (!canEdit && !canManage) return null

  // Page publique désactivée → preview "page non publique"
  if (!isPagePublic) {
    return canEdit
      ? t('volunteers.page_private_visible_as_editor')
      : t('volunteers.page_private_visible_as_volunteer_manager')
  }
  // Page publique mais candidatures fermées
  return canEdit
    ? t('volunteers.closed_visible_as_editor')
    : t('volunteers.closed_visible_as_volunteer_manager')
})

// Volunteer logic reused
interface _VolunteerApplication {
  id: number
  status: 'PENDING' | 'ACCEPTED' | 'REJECTED'
}
// Removed VolunteerInfo interface - now using composable
const volunteersDescriptionHtml = ref('')
const showFullDescription = ref(false)
// Computed simple pour le mode afin d'éviter des cascades de types lourdes
const volunteersMode = computed<'INTERNAL' | 'EXTERNAL' | null>(
  () => volunteersInfo.value?.mode || null
)

/**
 * Les créneaux du planning, ceux-là mêmes que la frise affiche : le composable est partagé, et
 * c'est ce qui garantit que les deux chemins ouvrent la modale sur les mêmes données.
 *
 * L'identifiant n'est rendu qu'à qui a de quoi les consommer. Le composable s'auto-appelle au
 * montage, et aucun `v-if` ne peut l'en empêcher : le `setup` s'exécute pour tout visiteur.
 * L'identifiant partait donc inconditionnellement, et l'API répondait 403 à quiconque n'avait
 * jamais candidaté — un aller-retour pour rien, invisible à l'écran mais consigné dans les logs
 * de production.
 *
 * Passer `undefined` ne demande rien, et la réactivité fait le reste : la candidature n'est connue
 * qu'après un chargement, donc rien ne part au premier rendu, puis la requête part d'elle-même
 * dès que le droit est établi.
 *
 * ⚠️ **Cet emplacement n'est pas négociable** : le bloc doit venir APRÈS `volunteersMode` et
 * `planningPublie`. Contrairement au template, ce getter est évalué pendant le `setup` — à
 * l'exécution immédiate du `watch` interne au composable. Placé plus haut, il touchait
 * `peutVoirLePlanning`, qui lit `planningPublie` déclaré bien plus bas : `ReferenceError` en zone
 * morte temporelle, et la page ne se rendait plus du tout pour un bénévole accepté. Ni le typage
 * ni les tests unitaires ne le voient — c'est le test de bout en bout
 * `acces-benevole-en-creneau.spec.ts` qui l'a pris.
 */
const peutConsommerLePlanning = computed(() =>
  aDroitAuPlanning({
    authentifie: authStore.isAuthenticated,
    modeInterne: volunteersMode.value === 'INTERNAL',
    planningVisible: peutVoirLePlanning.value,
    statutCandidature: myApplication.value?.status,
    responsableDEquipe: estResponsableDEquipe.value,
    equipesOrganisateur: mesEquipesOrganisateur.value.length,
  })
)

const editionIdSiDroitAuPlanning = computed(() =>
  peutConsommerLePlanning.value ? editionId : undefined
)
const { timeSlots: creneauxDuPlanning } = useVolunteerTimeSlots(editionIdSiDroitAuPlanning)

/**
 * Les créneaux d'un bénévole, ouverts en cliquant son nom dans « Mes équipes ».
 *
 * ⚠️ CORRECTION D'UN COMMENTAIRE QUI ÉTAIT FAUX. Il affirmait ici qu'un responsable ne voit les
 * créneaux de son bénévole que DANS SES ÉQUIPES, le serveur « anonymisant le reste ». Le serveur
 * masque bien l'identité civile des autres équipes — mais il conserve l'`id` de la personne
 * (`creneauPseudonymise`, sans lui le client ne pourrait pas reconnaître deux fois la même).
 * La modale montre donc l'emploi du temps du bénévole sur TOUTE l'édition, équipes des autres
 * comprises, nommées et colorées.
 *
 * 📍 Et c'est bien ce qu'on veut : la question d'un responsable est « cette personne est-elle
 * libre à cette heure ? », à laquelle une liste tronquée à ses propres équipes répondrait de
 * travers. Aucune donnée nouvelle n'est divulguée au passage — ces affectations sont déjà dans la
 * réponse que cet écran reçoit, et visibles dans le planning public.
 */
const creneauxBenevoleModalOpen = ref(false)
const benevoleObserve = ref<{ id: number; pseudo: string } | null>(null)

const ouvrirCreneauxDuBenevole = (membre: { id: number; pseudo: string }) => {
  benevoleObserve.value = membre
  creneauxBenevoleModalOpen.value = true
}

/**
 * Les équipes qui nomment et colorent les créneaux de cette modale.
 *
 * Complétées depuis les créneaux eux-mêmes : une équipe masquée au formulaire de candidature
 * n'est pas rendue par `/volunteer-teams`, et ses créneaux sortiraient sans nom ni couleur.
 */
const equipesDesCreneaux = computed(() =>
  completerEquipesDepuisCreneaux(mesEquipesResponsable.value, creneauxDuPlanning.value ?? [])
)
// Références de gestion (édition supprimée sur page publique)
// const volunteersLoadingAction = ref(false) // supprimé
// const volunteersSaving = ref(false) // supprimé
const volunteersApplying = ref(false)
const volunteersWithdrawing = ref(false)
// Suppression édition publique : editingVolunteers retiré
const showApplyModal = ref(false)
const showEditApplicationModal = ref(false)

// Modal candidature helpers
// Variables du formulaire déplacées dans EditionVolunteerApplicationModal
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
const fetchMyApplication = async () => {
  if (!authStore.isAuthenticated) {
    myApplication.value = null
    return
  }

  try {
    myApplication.value = await $fetch(`/api/editions/${editionId}/volunteers/my-application`)
  } catch {
    myApplication.value = null
  }
}

const fetchVolunteersInfo = async () => {
  try {
    await Promise.all([
      fetchVolunteersSettings(),
      fetchMyApplication(),
      chargerMesEquipesOrganisateur(),
      chargerMesEquipesResponsable(),
    ])
    if (volunteersInfo.value?.description) {
      volunteersDescriptionHtml.value = await markdownToHtml(volunteersInfo.value.description)
    }
  } catch {
    /* silent */
  }
}
await fetchVolunteersInfo()

/**
 * La session arrive après coup, et il faut donc la guetter.
 *
 * Le plugin client lance `/api/session/me` sans l'attendre. Au premier rendu qui suit un
 * rechargement, le store peut donc être encore vide : `fetchMyApplication` renonçait alors —
 * `if (!authStore.isAuthenticated) return` — et plus rien ne relançait la requête. Les blocs du
 * bénévole (ses créneaux, ses repas, l'échange) restaient absents pour de bon, alors qu'une
 * navigation interne, exécutée plus tard, les affichait normalement.
 *
 * Échantillonner l'authentification une seule fois en faisait une course : gagnée en
 * développement, où la page est plus lente que la requête de session, perdue en production.
 */
watch(
  () => authStore.isAuthenticated,
  (connecte) => {
    if (connecte) {
      fetchMyApplication()
      chargerMesEquipesOrganisateur()
      chargerMesEquipesResponsable()
    }
  }
)

// Fonctions d'édition/gestion supprimées de la page publique

// Fonction helper pour transformer les données du formulaire selon la configuration de l'édition
const mapFormDataToApplicationData = (formData: any) => {
  return {
    // Données personnelles
    phone: formData?.phone?.trim() || undefined,
    firstName: (authStore.user as any)?.prenom
      ? undefined
      : formData?.firstName?.trim() || undefined,
    lastName: (authStore.user as any)?.nom ? undefined : formData?.lastName?.trim() || undefined,

    // Motivation
    motivation: formData?.motivation?.trim() || undefined,

    // Régime et allergies
    dietaryPreference:
      volunteersInfo.value?.askDiet &&
      formData?.dietPreference !== 'NONE' &&
      formData?.dietPreference
        ? formData.dietPreference
        : undefined,
    allergies:
      volunteersInfo.value?.askAllergies && formData?.allergies?.trim()
        ? formData.allergies.trim()
        : undefined,
    allergySeverity:
      volunteersInfo.value?.askAllergies && formData?.allergies?.trim() && formData?.allergySeverity
        ? formData.allergySeverity
        : undefined,

    // Contact d'urgence
    emergencyContactName:
      (volunteersInfo.value?.askEmergencyContact ||
        (formData?.allergySeverity && requiresEmergencyContact(formData.allergySeverity))) &&
      formData?.emergencyContactName?.trim()
        ? formData.emergencyContactName.trim()
        : undefined,
    emergencyContactPhone:
      (volunteersInfo.value?.askEmergencyContact ||
        (formData?.allergySeverity && requiresEmergencyContact(formData.allergySeverity))) &&
      formData?.emergencyContactPhone?.trim()
        ? formData.emergencyContactPhone.trim()
        : undefined,

    // Préférences
    timePreferences:
      volunteersInfo.value?.askTimePreferences && formData?.timePreferences?.length > 0
        ? formData.timePreferences
        : undefined,
    teamPreferences:
      volunteersInfo.value?.askTeamPreferences && formData?.teamPreferences?.length > 0
        ? formData.teamPreferences
        : undefined,

    // Informations personnelles
    hasPets: volunteersInfo.value?.askPets ? formData?.hasPets || undefined : undefined,
    petsDetails:
      volunteersInfo.value?.askPets && formData?.hasPets && formData?.petsDetails?.trim()
        ? formData.petsDetails.trim()
        : undefined,
    hasMinors: volunteersInfo.value?.askMinors ? formData?.hasMinors || undefined : undefined,
    minorsDetails:
      volunteersInfo.value?.askMinors && formData?.hasMinors && formData?.minorsDetails?.trim()
        ? formData.minorsDetails.trim()
        : undefined,
    hasVehicle: volunteersInfo.value?.askVehicle ? formData?.hasVehicle || undefined : undefined,
    vehicleDetails:
      volunteersInfo.value?.askVehicle && formData?.hasVehicle && formData?.vehicleDetails?.trim()
        ? formData.vehicleDetails.trim()
        : undefined,

    // Covoiturage
    companionName:
      volunteersInfo.value?.askCompanion && formData?.companionName?.trim()
        ? formData.companionName.trim()
        : undefined,
    avoidList:
      volunteersInfo.value?.askAvoidList && formData?.avoidList?.trim()
        ? formData.avoidList.trim()
        : undefined,

    // Compétences et expérience
    skills:
      volunteersInfo.value?.askSkills && formData?.skills?.trim()
        ? formData.skills.trim()
        : undefined,
    hasExperience: volunteersInfo.value?.askExperience ? formData?.hasExperience : undefined,
    experienceDetails:
      volunteersInfo.value?.askExperience &&
      formData?.hasExperience &&
      formData?.experienceDetails?.trim()
        ? formData.experienceDetails.trim()
        : undefined,

    // Disponibilités
    setupAvailability: volunteersInfo.value?.askSetup ? formData?.setupAvailability : undefined,
    teardownAvailability: volunteersInfo.value?.askTeardown
      ? formData?.teardownAvailability
      : undefined,
    eventAvailability: formData?.eventAvailability || undefined,
    arrivalDateTime: formData?.arrivalDateTime || undefined,
    departureDateTime: formData?.departureDateTime || undefined,
  }
}

/**
 * Erreurs de validation renvoyées par le serveur, par nom de champ.
 *
 * Le point d'API rend le détail dans `data.errors` depuis toujours ; il n'était simplement
 * jamais lu. On se contentait de `e.message`, soit « Données invalides » — un toast qui
 * s'efface sans dire quel champ reprendre, sur un formulaire qui en compte une trentaine.
 */
const erreursServeur = ref<Record<string, string> | null>(null)

const applyAsVolunteer = async (formData?: any) => {
  volunteersApplying.value = true
  // Une nouvelle tentative repart d'une page blanche : garder les marqueurs de la
  // précédente désignerait des champs déjà corrigés.
  erreursServeur.value = null
  try {
    // Transformer les données du formulaire selon la configuration de l'édition
    const applicationData = mapFormDataToApplicationData(formData)

    // Appeler l'API via l'utilitaire
    await submitVolunteerApplication(editionId, applicationData)

    // Mettre à jour les infos utilisateur si nécessaire
    if (formData?.phone?.trim()) (authStore.user as any).phone = formData.phone.trim()
    if (!(authStore.user as any)?.prenom && formData?.firstName?.trim())
      (authStore.user as any).prenom = formData.firstName.trim()
    if (!(authStore.user as any)?.nom && formData?.lastName?.trim())
      (authStore.user as any).nom = formData.lastName.trim()

    // Rafraîchir les données pour mettre à jour l'affichage de la page
    await fetchVolunteersInfo()

    // Attendre que le DOM soit mis à jour
    await nextTick()

    showApplyModal.value = false
  } catch (e: any) {
    const champs = extraireErreursChamps(e)
    erreursServeur.value = champs
    toast.add({
      title: messageErreurValidation(e, champs, t('common.error')),
      color: 'error',
    })
  } finally {
    volunteersApplying.value = false
  }
}
const confirmation = useConfirmation()

/** Le retrait est définitif : la même confirmation que sur « Mes candidatures ». */
const withdrawApplication = () =>
  confirmation.demanderConfirmation({
    titre: t('volunteers.withdraw'),
    description: t('volunteers.withdraw_confirm', { edition: editionName.value }),
    libelleConfirmer: t('volunteers.withdraw'),
    agir: retirerLaCandidature,
  })

const retirerLaCandidature = async () => {
  volunteersWithdrawing.value = true
  try {
    await withdrawVolunteerApplication(editionId)

    // Rafraîchir les données pour mettre à jour l'affichage de la page
    await fetchVolunteersInfo()

    // Attendre que le DOM soit mis à jour
    await nextTick()
  } catch (e: any) {
    toast.add({ title: e?.message || t('common.error'), color: 'error' })
  } finally {
    volunteersWithdrawing.value = false
  }
}

// Gestion ouverture / fermeture modal candidature
const openApplyModal = () => {
  showApplyModal.value = true
}
const closeApplyModal = () => {
  showApplyModal.value = false
}

// Gestion ouverture / fermeture modal édition de candidature
const openEditApplicationModal = () => {
  showEditApplicationModal.value = true
}
const closeEditApplicationModal = () => {
  showEditApplicationModal.value = false
}

// Fonction pour mettre à jour une candidature existante
const updateVolunteerApplication = async (data: any) => {
  erreursServeur.value = null
  try {
    // Le modal expose le régime alimentaire sous la clé `dietPreference`,
    // mais l'API (updateVolunteerApplicationAPI) attend `dietaryPreference`.
    // Sans ce mapping, la nouvelle valeur arrive en `undefined` côté serveur
    // et n'est jamais enregistrée (bien que la requête réponde en succès).
    const { dietPreference, ...rest } = data

    // Appeler l'API pour sauvegarder les modifications via l'utilitaire
    await updateVolunteerApplicationAPI(editionId, {
      ...rest,
      dietaryPreference: dietPreference,
    })

    // Rafraîchir les données pour mettre à jour l'affichage
    await fetchVolunteersInfo()

    // Attendre que le DOM soit mis à jour
    await nextTick()

    // Fermer la modal
    closeEditApplicationModal()

    // Afficher un message de succès
    toast.add({
      title: t('volunteers.application_updated'),
      description: t('volunteers.changes_saved_successfully'),
      color: 'success',
    })
  } catch (error: any) {
    const champs = extraireErreursChamps(error)
    erreursServeur.value = champs
    toast.add({
      title: t('common.error'),
      description: messageErreurValidation(error, champs, t('volunteers.update_error')),
      color: 'error',
    })
  }
}

// Fonction pour ouvrir la modal de détails du créneau
/**
 * Un créneau cliqué dans « mes créneaux » ouvre la MÊME modale que depuis le planning.
 *
 * D'où le détour par les créneaux du planning plutôt que par ceux de la carte : ces derniers
 * sont volontairement plus pauvres — ni effectif, ni organisateurs affectés. Ouvrir une modale
 * à moitié remplie selon l'endroit où l'on a cliqué serait exactement le genre d'écart que cet
 * écran vient de corriger ailleurs.
 */
const ouvrirDetailDepuisMesCreneaux = (creneauId: string) => {
  const complet = (creneauxDuPlanning.value ?? []).find((c: any) => c.id === creneauId)
  if (complet) openSlotDetailsModal(complet)
}

const openSlotDetailsModal = (slot: any) => {
  // Préparer les données du créneau pour la modal
  // On passe directement les assignations déjà chargées par l'API
  selectedSlot.value = {
    id: slot.id,
    editionId: editionId,
    title: slot.title,
    description: slot.description,
    teamId: slot.teamId,
    startDateTime: slot.startDateTime,
    endDateTime: slot.endDateTime,
    maxVolunteers: slot.maxVolunteers,
    assignedVolunteers: slot.assignedVolunteers,
    // Sans lui, la modale annoncerait l'heure enregistrée pendant que le calendrier d'où l'on
    // vient de cliquer affiche l'heure décalée.
    delayMinutes: slot.delayMinutes,
    assignedVolunteersList: slot.assignments || [], // Passer les assignations déjà chargées
    // Les organisateurs tiennent des créneaux comme les bénévoles, et occupent une place dans
    // le compteur. Les omettre ici faisait paraître vide un créneau qu'ils tenaient à deux.
    assignedOrganizersList: slot.organizerAssignments || [],
    color: slot.color,
  }
  showSlotDetailsModal.value = true
}
</script>
