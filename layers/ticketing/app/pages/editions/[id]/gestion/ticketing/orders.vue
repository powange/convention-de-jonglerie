<template>
  <div>
    <div v-if="editionStore.loading">
      <p>{{ $t('edition.loading_details') }}</p>
    </div>
    <div v-else-if="!edition">
      <p>{{ $t('edition.not_found') }}</p>
    </div>
    <div v-else-if="!canAccess">
      <UiAccesRefuse />
    </div>
    <div v-else>
      <!-- En-tête avec navigation -->

      <!-- Titre de la page -->
      <div class="mb-6">
        <ManagementPageHeader
          :titre="$t('gestion.ticketing.orders_title')"
          :description="$t('gestion.ticketing.orders_description')"
        />
      </div>

      <!-- Message informatif si pas de configuration externe -->
      <UAlert
        v-if="!hasExternalTicketing"
        icon="i-heroicons-information-circle"
        color="info"
        variant="soft"
        class="mb-6"
      >
        <template #title>{{ $t('ticketing.orders.external_not_configured') }}</template>
        <template #description>
          <div class="space-y-2">
            <p>
              Vous pouvez connecter une billeterie externe (HelloAsso, etc.) pour importer
              automatiquement les commandes, mais vous pouvez également créer des commandes
              manuellement via le contrôle d'accès.
            </p>
            <UButton
              :to="`/editions/${edition.id}/gestion/ticketing/external`"
              color="primary"
              variant="soft"
              icon="i-heroicons-arrow-right"
            >
              Configurer une billeterie externe
            </UButton>
          </div>
        </template>
      </UAlert>

      <!-- Contenu principal -->
      <div class="space-y-6">
        <!-- Stats -->
        <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-4">
          <UCard>
            <div class="flex items-center gap-4">
              <div class="p-3 bg-green-100 dark:bg-green-900/30 rounded-lg">
                <UIcon name="i-heroicons-shopping-cart" class="h-6 w-6 text-green-600" />
              </div>
              <div>
                <p class="text-sm text-gray-600 dark:text-gray-400">
                  {{ $t('ticketing.orders.stat_orders') }}
                </p>
                <p class="text-2xl font-bold text-gray-900 dark:text-white">
                  {{ stats.totalOrders }}
                </p>
              </div>
            </div>
          </UCard>

          <UCard>
            <div class="flex items-center gap-4">
              <div class="p-3 bg-blue-100 dark:bg-blue-900/30 rounded-lg">
                <UIcon name="i-heroicons-ticket" class="h-6 w-6 text-blue-600" />
              </div>
              <div>
                <p class="text-sm text-gray-600 dark:text-gray-400">
                  {{ $t('ticketing.orders.stat_tickets') }}
                </p>
                <p class="text-2xl font-bold text-gray-900 dark:text-white">
                  {{ stats.totalItems }}
                </p>
              </div>
            </div>
          </UCard>

          <UCard
            class="cursor-pointer hover:shadow-lg transition-shadow"
            @click="isAmountDetailsModalOpen = true"
          >
            <div class="flex items-center gap-4">
              <div class="p-3 bg-purple-100 dark:bg-purple-900/30 rounded-lg">
                <UIcon name="i-heroicons-currency-euro" class="h-6 w-6 text-purple-600" />
              </div>
              <div class="flex-1">
                <p class="text-sm text-gray-600 dark:text-gray-400">
                  {{ $t('ticketing.orders.stat_total_amount') }}
                </p>
                <p class="text-2xl font-bold text-gray-900 dark:text-white">
                  {{ money(stats.totalAmount) }}
                </p>
              </div>
              <UIcon name="i-heroicons-chevron-right" class="h-5 w-5 text-gray-400" />
            </div>
          </UCard>

          <UCard>
            <div class="flex items-center gap-4">
              <div class="p-3 bg-orange-100 dark:bg-orange-900/30 rounded-lg">
                <UIcon name="i-heroicons-heart" class="h-6 w-6 text-orange-600" />
              </div>
              <div>
                <p class="text-sm text-gray-600 dark:text-gray-400">
                  {{ $t('ticketing.orders.stat_donations') }}
                </p>
                <p class="text-2xl font-bold text-gray-900 dark:text-white">
                  {{ stats.totalDonations }}
                </p>
                <p class="text-xs text-gray-500 dark:text-gray-500">
                  {{ money(stats.totalDonationsAmount) }}
                </p>
              </div>
            </div>
          </UCard>

          <UCard>
            <div class="flex items-center gap-4">
              <div class="p-3 bg-success-100 dark:bg-success-900/30 rounded-lg">
                <UIcon name="i-heroicons-clock" class="h-6 w-6 text-success-600" />
              </div>
              <div>
                <p class="text-sm text-gray-600 dark:text-gray-400">
                  {{ $t('ticketing.orders.last_sync') }}
                </p>
                <p class="text-sm font-medium text-gray-900 dark:text-white">
                  {{ lastSyncText }}
                </p>
              </div>
            </div>
          </UCard>
        </div>

        <!-- Filtre de recherche -->
        <UCard>
          <div class="space-y-4">
            <div class="flex items-center gap-4">
              <UInput
                v-model="searchQuery"
                :placeholder="$t('ticketing.orders.search_placeholder')"
                icon="i-heroicons-magnifying-glass"
                class="flex-1"
                size="lg"
              />
              <UButton
                color="primary"
                variant="soft"
                icon="i-heroicons-funnel"
                size="lg"
                @click="isFiltersOpen = !isFiltersOpen"
              >
                Filtres
                <UBadge
                  v-if="activeFiltersCount > 0"
                  color="primary"
                  variant="solid"
                  size="sm"
                  class="ml-2"
                >
                  {{ activeFiltersCount }}
                </UBadge>
              </UButton>
              <TicketingExportCommandes
                :edition-id="editionId"
                :criteres="criteresDeLaListe"
                :disabled="loading || totalOrders === 0"
              />
            </div>

            <!-- Hors du panneau, pour rester accessible quand il est replié. Seulement si un
                 filtre porte sur les BILLETS : un filtre de commande n'en grise aucun, et la case
                 n'aurait alors aucun effet. -->
            <UCheckbox
              v-if="desBilletsPeuventEtreEcartes"
              v-model="masquerHorsFiltre"
              :label="$t('gestion.ticketing.orders_hide_filtered_out')"
            />

            <!-- Section des filtres (cachée par défaut) -->
            <div v-if="isFiltersOpen" class="p-4 bg-gray-50 dark:bg-gray-900 rounded-lg space-y-4">
              <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                <!-- Filtre par tarifs -->
                <div>
                  <label class="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                    Filtrer par tarifs
                  </label>
                  <USelect
                    v-model="filtres.tarifs"
                    :items="tierSelectItems"
                    multiple
                    :placeholder="$t('ticketing.orders.filter_tiers_placeholder')"
                    value-key="value"
                    size="md"
                    class="w-full"
                    :ui="{ content: 'min-w-fit' }"
                  >
                    <template #default="{ modelValue }">
                      <span v-if="Array.isArray(modelValue) && modelValue.length > 0">
                        {{ modelValue.length }}
                        {{
                          modelValue.length > 1
                            ? $t('common.items_selected')
                            : $t('common.item_selected')
                        }}
                      </span>
                      <span v-else class="text-gray-400 dark:text-gray-500">
                        Sélectionner des tarifs
                      </span>
                    </template>
                    <template #item-label="{ item }">
                      <div class="flex items-center justify-between gap-2 w-full">
                        <span class="flex items-center gap-2 min-w-0">
                          <!-- Largeur fixe : sans elle, les logos n'ont pas la même emprise et les
                               noms de tarifs ne s'alignent plus d'une ligne à l'autre. -->
                          <img
                            :src="item.logo"
                            :alt="item.origine"
                            :title="item.origine"
                            class="h-4 w-4 shrink-0 object-contain"
                          />
                          <span class="truncate">{{ item.label }}</span>
                        </span>
                        <span class="text-xs text-gray-500 dark:text-gray-400 shrink-0">
                          {{ money(item.price) }}
                        </span>
                      </div>
                    </template>
                  </USelect>
                </div>

                <!-- Filtre par options -->
                <div v-if="optionSelectItems.length > 0">
                  <label class="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                    Filtrer par options
                  </label>
                  <USelect
                    v-model="filtres.options"
                    :items="optionSelectItems"
                    multiple
                    :placeholder="$t('ticketing.orders.filter_options_placeholder')"
                    value-key="value"
                    size="md"
                    class="w-full"
                    :ui="{ content: 'min-w-fit' }"
                  >
                    <template #default="{ modelValue }">
                      <span v-if="Array.isArray(modelValue) && modelValue.length > 0">
                        {{ modelValue.length }}
                        {{
                          modelValue.length > 1
                            ? $t('common.items_selected')
                            : $t('common.item_selected')
                        }}
                      </span>
                      <span v-else class="text-gray-400 dark:text-gray-500">
                        Sélectionner des options
                      </span>
                    </template>
                    <template #item-label="{ item }">
                      <div class="flex items-center justify-between w-full">
                        <span>{{ item.label }}</span>
                        <span
                          v-if="item.price > 0"
                          class="text-xs text-gray-500 dark:text-gray-400"
                        >
                          +{{ money(item.price) }}
                        </span>
                      </div>
                    </template>
                  </USelect>
                </div>

                <!-- Filtre par statut d'entrée -->
                <div>
                  <label class="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                    Statut d'entrée
                  </label>
                  <USelect
                    v-model="filtres.statutEntree"
                    :items="entryStatusOptions"
                    :placeholder="$t('ticketing.orders.filter_tickets_placeholder')"
                    value-key="value"
                    size="md"
                    class="w-full"
                    :ui="{ content: 'min-w-fit' }"
                  />
                </div>

                <!-- Filtre « à rembourser » : la seule question que cet écran ne savait pas
                     poser — à qui doit-on encore de l'argent ? Un billet annulé qui avait été
                     réglé reste une dette tant que personne n'a coché le remboursement. -->
                <div>
                  <label class="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                    {{ $t('ticketing.orders.refund_filter_label') }}
                  </label>
                  <USelect
                    v-model="filtres.remboursement"
                    :items="refundOptions"
                    value-key="value"
                    size="md"
                    class="w-full"
                    :ui="{ content: 'min-w-fit' }"
                  />
                </div>

                <!-- Filtre « remise ». Voisin de celui du remboursement, et volontairement
                     distinct : l'un cherche une dette sur un billet ANNULÉ, l'autre un billet
                     VIVANT dont on a rendu une partie du prix. -->
                <div>
                  <label class="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                    {{ $t('ticketing.orders.discount_filter_label') }}
                  </label>
                  <USelect
                    v-model="filtres.remise"
                    :items="remiseOptions"
                    value-key="value"
                    size="md"
                    class="w-full"
                    :ui="{ content: 'min-w-fit' }"
                  />
                </div>

                <!-- Filtre par statut de commande.
                     Placé avant le moyen de paiement, qui en dépend : une commande en attente n'a
                     pas encore de moyen, et une commande annulée n'en a plus de pertinent. -->
                <div>
                  <label class="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                    {{ $t('ticketing.orders.status_filter_label') }}
                  </label>
                  <USelect
                    v-model="filtres.statuts"
                    :items="statutOptions"
                    :placeholder="$t('ticketing.orders.status_filter_placeholder')"
                    value-key="value"
                    size="md"
                    class="w-full"
                    :ui="{ content: 'min-w-fit' }"
                    multiple
                  />
                </div>

                <!-- Filtre par méthode de paiement -->
                <div>
                  <label class="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                    Méthode de paiement
                  </label>
                  <USelect
                    v-model="filtres.moyensDePaiement"
                    :items="paymentMethodOptions"
                    :placeholder="$t('ticketing.orders.filter_methods_placeholder')"
                    value-key="value"
                    size="md"
                    class="w-full"
                    :ui="{ content: 'min-w-fit' }"
                    multiple
                  />
                </div>

                <!-- Filtre par type d'item -->
                <div>
                  <label class="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                    Type de billet
                  </label>
                  <USelect
                    v-model="filtres.typesDeLigne"
                    :items="itemTypeOptions"
                    :placeholder="$t('ticketing.orders.filter_types_placeholder')"
                    value-key="value"
                    size="md"
                    class="w-full"
                    :ui="{ content: 'min-w-fit' }"
                    multiple
                  >
                    <template #default="{ modelValue }">
                      <span v-if="Array.isArray(modelValue) && modelValue.length > 0">
                        {{ modelValue.length }}
                        {{
                          modelValue.length > 1
                            ? $t('common.items_selected')
                            : $t('common.item_selected')
                        }}
                      </span>
                      <span v-else class="text-gray-400 dark:text-gray-500">
                        {{ $t('ticketing.orders.filter_all_types') }}
                      </span>
                    </template>
                  </USelect>
                </div>
              </div>

              <!-- Filtres par champs personnalisés -->
              <div v-if="customFieldNameItems.length > 0" class="space-y-3">
                <div class="flex items-center justify-between">
                  <label class="block text-sm font-medium text-gray-700 dark:text-gray-300">
                    Champs personnalisés
                    <span
                      v-if="filtres.champsPersonnalises.length > 0"
                      class="text-gray-500 font-normal"
                    >
                      ({{ filtres.champsPersonnalises.length }} filtre{{
                        filtres.champsPersonnalises.length > 1 ? 's' : ''
                      }})
                    </span>
                  </label>

                  <!-- Switch ET/OU (visible quand il y a au moins 2 filtres) -->
                  <div
                    v-if="filtres.champsPersonnalises.length >= 2"
                    class="flex items-center gap-2 text-sm"
                  >
                    <span
                      :class="
                        filtres.modeChampsPersonnalises === 'and'
                          ? 'text-primary-600 dark:text-primary-400 font-medium'
                          : 'text-gray-500'
                      "
                    >
                      ET
                    </span>
                    <USwitch
                      :model-value="filtres.modeChampsPersonnalises === 'or'"
                      color="primary"
                      @update:model-value="filtres.modeChampsPersonnalises = $event ? 'or' : 'and'"
                    />
                    <span
                      :class="
                        filtres.modeChampsPersonnalises === 'or'
                          ? 'text-primary-600 dark:text-primary-400 font-medium'
                          : 'text-gray-500'
                      "
                    >
                      OU
                    </span>
                  </div>
                </div>

                <!-- Filtres existants -->
                <div v-if="filtres.champsPersonnalises.length > 0" class="space-y-2">
                  <div
                    v-for="(filter, index) in filtres.champsPersonnalises"
                    :key="index"
                    class="flex items-center gap-2 p-2 bg-primary-50 dark:bg-primary-900/20 rounded-lg"
                  >
                    <UIcon
                      name="i-heroicons-funnel"
                      class="h-4 w-4 text-primary-600 flex-shrink-0"
                    />
                    <span class="text-sm text-gray-700 dark:text-gray-300 flex-1">
                      <span class="font-medium">{{ filter.name }}</span>
                      <span class="mx-1">=</span>
                      <span class="text-primary-600 dark:text-primary-400">{{ filter.value }}</span>
                    </span>
                    <UButton
                      :aria-label="$t('common.remove')"
                      color="error"
                      variant="ghost"
                      size="sm"
                      icon="i-heroicons-x-mark"
                      @click="removeCustomFieldFilter(index)"
                    />
                  </div>
                </div>

                <!-- Formulaire pour ajouter un nouveau filtre -->
                <div class="grid grid-cols-1 md:grid-cols-3 gap-2 items-end">
                  <USelect
                    v-model="newFilterName"
                    :items="customFieldNameItems"
                    :placeholder="$t('ticketing.orders.filter_field_placeholder')"
                    value-key="value"
                    size="md"
                    class="w-full"
                    :ui="{ content: 'min-w-fit' }"
                  />
                  <USelect
                    v-model="newFilterValue"
                    :items="newFilterValueItems"
                    :disabled="!newFilterName"
                    :placeholder="$t('ticketing.orders.filter_value_placeholder')"
                    value-key="value"
                    size="md"
                    class="w-full"
                    :ui="{ content: 'min-w-fit' }"
                  />
                  <UButton
                    color="primary"
                    variant="soft"
                    size="md"
                    icon="i-heroicons-plus"
                    :disabled="!newFilterName || !newFilterValue"
                    @click="addCustomFieldFilter"
                  >
                    Ajouter
                  </UButton>
                </div>
              </div>

              <!-- Bouton de réinitialisation -->
              <div v-if="activeFiltersCount > 0" class="pt-2">
                <UButton
                  color="neutral"
                  variant="ghost"
                  size="sm"
                  icon="i-heroicons-x-mark"
                  @click="resetFilters"
                >
                  Réinitialiser tous les filtres
                </UButton>
              </div>
            </div>
          </div>
        </UCard>

        <!-- Liste des commandes -->
        <!-- 📍 Le « Chargement... » était écrit en français dans le code ; il passe par i18n. -->
        <UiSqueletteDeListe v-if="loading" :lignes="5" :libelle="$t('common.loading')" />

        <!--
          Deux vides à ne pas confondre : « aucune commande » invite à importer, « aucun résultat »
          dit qu'un filtre cache le reste. Proposer l'import sur le second ferait recommencer une
          synchronisation déjà faite.

          📍 Les trois libellés étaient écrits EN FRANÇAIS DANS LE CODE — « Aucun résultat
          trouvé », « Aucune commande trouvée », et un « billeterie » avec un seul « t ». Ils
          passent par i18n au passage.
        -->
        <UiEtatVide
          v-else-if="orders.length === 0"
          icone="i-heroicons-inbox"
          classe-icone="text-gray-300"
          :titre="
            rechercheOuFiltreActif
              ? $t('gestion.ticketing.orders_no_results')
              : $t('gestion.ticketing.orders_none')
          "
          :description="
            rechercheOuFiltreActif ? undefined : $t('gestion.ticketing.orders_none_hint')
          "
        />

        <div v-else class="space-y-4">
          <UCard v-for="order in orders" :key="order.id" class="hover:shadow-md transition-shadow">
            <!-- En-tête de la commande -->
            <div class="flex items-start gap-3 mb-4">
              <!-- Contenu principal -->
              <div class="flex-1 min-w-0">
                <!-- Ligne 1 : icône + nom + badge annulée -->
                <div class="flex items-center gap-2 mb-2">
                  <UPopover mode="click">
                    <UIcon
                      name="i-heroicons-shopping-cart"
                      class="h-5 w-5 text-green-600 cursor-pointer flex-shrink-0"
                    />
                    <template #content>
                      <div class="p-2">
                        <p class="text-xs text-gray-500 dark:text-gray-400">ID commande</p>
                        <p class="font-mono text-sm font-medium text-gray-900 dark:text-white">
                          #{{ order.id }}
                        </p>
                      </div>
                    </template>
                  </UPopover>
                  <h3
                    class="text-lg font-semibold text-gray-900 dark:text-white truncate"
                    :title="`${order.payerFirstName} ${order.payerLastName}`"
                  >
                    {{ order.payerFirstName }} {{ order.payerLastName }}
                  </h3>
                  <!-- Badge Annulée (seulement si la commande est annulée) -->
                  <UBadge
                    v-if="commandeEstAnnulee(order)"
                    color="error"
                    variant="soft"
                    class="flex-shrink-0"
                  >
                    {{ $t('ticketing.orders.canceled_badge') }}
                  </UBadge>
                </div>
                <!-- Ligne 2 : badges origine et paiement -->
                <div class="flex flex-wrap items-center gap-2 mb-2">
                  <!-- Badge origine, par l'utilitaire partagé.

                       Deux fenêtres codées en dur tenaient ce rôle : l'une testait
                       `provider === 'HELLOASSO'`, l'autre l'absence de billetterie externe. Une
                       commande Infomaniak ne tombait donc dans AUCUNE des deux et n'affichait
                       rien. C'est exactement le défaut pour lequel l'utilitaire existe — et la
                       colonne « tarif » de cette même page l'employait déjà. -->
                  <UPopover mode="hover" :open-delay="200">
                    <img
                      :src="logoDuFournisseur(order.externalTicketing?.provider)"
                      :alt="nomDuFournisseur(order.externalTicketing?.provider) ?? 'Sur place'"
                      class="h-5 w-5 object-contain cursor-help"
                    />
                    <template #content>
                      <div class="p-3 max-w-xs">
                        <p class="text-sm font-medium text-gray-900 dark:text-white mb-1">
                          {{ nomDuFournisseur(order.externalTicketing?.provider) ?? 'Sur place' }}
                        </p>
                        <p class="text-xs text-gray-600 dark:text-gray-400">
                          {{
                            order.externalTicketing?.provider
                              ? `Commande importée depuis ${nomDuFournisseur(order.externalTicketing.provider)}`
                              : 'Commande créée manuellement sur place'
                          }}
                        </p>
                        <p
                          v-if="order.helloAssoOrderId"
                          class="text-xs text-gray-500 dark:text-gray-500 mt-1 font-mono"
                        >
                          ID: {{ order.helloAssoOrderId }}
                        </p>
                      </div>
                    </template>
                  </UPopover>
                  <!-- Badge statut de paiement -->
                  <UBadge
                    v-if="
                      (order.status === 'Processed' || order.status === 'Onsite') &&
                      !order.paymentMethod
                    "
                    color="warning"
                    variant="soft"
                    class="cursor-pointer hover:ring-2 hover:ring-warning-500 transition-all"
                    @click="openPaymentMethodModal(order)"
                  >
                    <template #leading>
                      <UIcon name="i-heroicons-exclamation-triangle" class="h-3 w-3" />
                    </template>
                    <span class="hidden sm:inline">{{
                      $t('ticketing.orders.paid_unknown_method')
                    }}</span>
                    <span class="sm:hidden">À définir</span>
                  </UBadge>
                  <UBadge v-else-if="order.paymentMethod === 'cash'" color="success" variant="soft">
                    <template #leading>
                      <UIcon name="i-heroicons-banknotes" class="h-3 w-3" />
                    </template>
                    <span class="hidden sm:inline">{{ $t('ticketing.orders.paid_cash') }}</span>
                    <span class="sm:hidden">{{ $t('ticketing.payment.methods.cash') }}</span>
                  </UBadge>
                  <UBadge v-else-if="order.paymentMethod === 'card'" color="success" variant="soft">
                    <template #leading>
                      <UIcon name="i-heroicons-credit-card" class="h-3 w-3" />
                    </template>
                    <span class="hidden sm:inline">{{ $t('ticketing.orders.paid_card') }}</span>
                    <span class="sm:hidden">{{ $t('ticketing.payment.methods.card_short') }}</span>
                  </UBadge>
                  <UBadge
                    v-else-if="order.paymentMethod === 'check'"
                    color="success"
                    variant="soft"
                    :title="order.checkNumber ? `Chèque n°${order.checkNumber}` : undefined"
                  >
                    <template #leading>
                      <UIcon name="i-heroicons-document-text" class="h-3 w-3" />
                    </template>
                    <span class="hidden sm:inline">
                      Payé - Chèque{{ order.checkNumber ? ` n°${order.checkNumber}` : '' }}
                    </span>
                    <span class="sm:hidden">{{ $t('ticketing.payment.methods.check') }}</span>
                  </UBadge>
                  <UBadge v-else-if="order.status === 'Pending'" color="warning" variant="soft">
                    <template #leading>
                      <UIcon name="i-heroicons-clock" class="h-3 w-3" />
                    </template>
                    <span class="hidden sm:inline">{{
                      $t('ticketing.orders.status_pending')
                    }}</span>
                    <span class="sm:hidden">{{ $t('ticketing.orders.awaiting_short') }}</span>
                  </UBadge>
                </div>
                <!-- Ligne 3 : email et date -->
                <div
                  class="flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-4 text-sm text-gray-600 dark:text-gray-400"
                >
                  <div class="flex items-center gap-1 min-w-0">
                    <UIcon name="i-heroicons-envelope" class="h-4 w-4 flex-shrink-0" />
                    <span class="truncate">{{ order.payerEmail }}</span>
                  </div>
                  <div class="flex items-center gap-1 flex-shrink-0">
                    <UIcon name="i-heroicons-calendar" class="h-4 w-4" />
                    {{ formatDate(order.orderDate) }}
                  </div>
                </div>
              </div>
              <!-- Montant + menu actions -->
              <div class="flex items-start gap-2 flex-shrink-0">
                <div class="text-right">
                  <!--
                    ⚠️ LE CHIFFRE MIS EN AVANT EST CE QUE LA COMMANDE A RÉELLEMENT RAPPORTÉ.

                    Il affichait le montant payé, remise comprise, avec la remise annoncée dessous :
                    il fallait faire la soustraction de tête pour savoir ce qu'on avait encaissé, et
                    le plus gros chiffre de la carte était celui qui ne valait plus. Le montant
                    d'origine reste visible, barré, parce qu'il est ce qu'on rapproche d'un relevé
                    bancaire — l'effacer ferait disparaître la seule trace de ce qui a été versé.

                    📍 Même traitement que sur une ligne de billet, deux écrans plus bas : la même
                    question doit se lire de la même façon.
                  -->
                  <div
                    v-if="(order.discountAmount ?? 0) > 0"
                    class="flex items-baseline justify-end gap-2"
                  >
                    <span class="text-sm text-gray-400 dark:text-gray-500 line-through">
                      {{ money(order.amount) }}
                    </span>
                    <span class="text-2xl font-bold text-primary-600 dark:text-primary-400">
                      {{ money(order.amount - (order.discountAmount ?? 0)) }}
                    </span>
                  </div>
                  <div v-else class="text-2xl font-bold text-primary-600 dark:text-primary-400">
                    {{ money(order.amount) }}
                  </div>
                  <!-- Le montant payé ne baisse pas quand on annule un billet : la part annulée
                       est donc annoncée dessous, sans quoi la commande paraît rapporter ce
                       qu'elle ne rapporte plus. -->
                  <p
                    v-if="(order.canceledAmount ?? 0) > 0"
                    class="text-xs text-red-600 dark:text-red-400"
                  >
                    {{
                      $t('ticketing.orders.order_canceled_part', {
                        amount: money(order.canceledAmount ?? 0),
                      })
                    }}
                  </p>
                  <!-- La remise est déjà déduite du chiffre en avant ; cette ligne dit COMBIEN a
                       été rendu, ce que le prix barré seul ne donne qu'au prix d'une soustraction.
                       Elle sert aussi d'explication au trait barré, qui autrement intriguerait. -->
                  <p
                    v-if="(order.discountAmount ?? 0) > 0"
                    class="text-xs text-blue-600 dark:text-blue-400"
                  >
                    {{
                      $t('ticketing.orders.order_discount_part', {
                        amount: money(order.discountAmount ?? 0),
                      })
                    }}
                  </p>
                </div>
                <!-- Menu d'actions -->
                <UDropdownMenu :items="getOrderMenuItems(order)" :ui="{ content: 'min-w-48' }">
                  <UButton
                    :aria-label="$t('common.actions')"
                    icon="i-heroicons-ellipsis-vertical"
                    color="neutral"
                    variant="ghost"
                    size="sm"
                  />
                </UDropdownMenu>
              </div>
            </div>

            <!-- Items de la commande -->
            <div class="mb-3">
              <h4 class="text-sm font-medium text-gray-700 dark:text-gray-300">
                <!-- Le compte des articles RETENUS, pas de tous ceux de la commande : annoncer
                     « 2 billets » sous un filtre qui n'en retient qu'un contredisait le bandeau
                     du haut, et c'est le total du haut qui avait tort. -->
                {{ nombreDarticlesRetenus(order) }} billet{{
                  nombreDarticlesRetenus(order) > 1 ? 's' : ''
                }}
                <span
                  v-if="(order.items?.length || 0) > nombreDarticlesRetenus(order)"
                  class="font-normal text-gray-500 dark:text-gray-400"
                >
                  {{
                    $t('gestion.ticketing.orders_items_filtered_out', {
                      count: (order.items?.length || 0) - nombreDarticlesRetenus(order),
                    })
                  }}
                </span>
              </h4>
            </div>
            <div class="space-y-2">
              <div
                v-for="item in articlesAffiches(order)"
                :key="item.id"
                :data-billet="item.id"
                class="flex items-start justify-between gap-4 p-3 rounded-lg"
                :class="[
                  item.entryValidated
                    ? 'bg-green-50 dark:bg-green-900/20 border-2 border-green-200 dark:border-green-800'
                    : 'bg-gray-50 dark:bg-gray-900/50 border-2 border-gray-200 dark:border-gray-700',
                  // Écarté par le filtre : présent, mais visiblement hors du compte. L'estomper
                  // par défaut plutôt que le masquer : cacher un billet sans qu'on l'ait demandé
                  // ferait croire qu'il n'a pas été vendu. La case du haut le permet, et le
                  // « (+N hors filtre) » reste affiché.
                  item.retenuParLesFiltres === false ? 'opacity-40 grayscale' : '',
                ]"
              >
                <div class="flex-1 min-w-0">
                  <div class="flex items-center gap-2 mb-1">
                    <UPopover mode="click">
                      <UIcon
                        :name="getItemIconInfo(item.type).icon"
                        class="h-4 w-4 flex-shrink-0 cursor-pointer"
                        :class="getItemIconInfo(item.type).color"
                      />
                      <template #content>
                        <div class="p-2">
                          <p class="text-xs text-gray-500 dark:text-gray-400">ID billet</p>
                          <p class="font-mono text-sm font-medium text-gray-900 dark:text-white">
                            #{{ item.id }}
                          </p>
                        </div>
                      </template>
                    </UPopover>
                    <span
                      class="font-medium text-sm"
                      :class="
                        item.entryValidated
                          ? 'text-gray-700 dark:text-gray-300'
                          : 'text-gray-900 dark:text-white'
                      "
                    >
                      {{ item.name || item.type }}
                    </span>
                    <UBadge v-if="item.entryValidated" color="success" variant="soft">
                      <UIcon name="i-heroicons-check-circle" class="h-3 w-3 mr-1" />
                      Entrée validée
                    </UBadge>
                    <!-- La dette, ou son extinction. `refundDue` vient du serveur : un billet
                         annulé qui n'avait jamais été réglé ne doit rien à personne, et ne porte
                         donc aucun de ces deux badges. -->
                    <UBadge v-if="item.refundDue !== null" color="warning" variant="soft">
                      <UIcon name="i-heroicons-banknotes" class="h-3 w-3 mr-1" />
                      {{ $t('ticketing.orders.to_refund_badge') }} · {{ money(item.refundDue) }}
                    </UBadge>
                    <UBadge v-else-if="item.refunded" color="success" variant="soft">
                      <UIcon name="i-heroicons-banknotes" class="h-3 w-3 mr-1" />
                      {{ $t('ticketing.orders.refunded_badge') }}
                    </UBadge>
                    <!-- De l'argent est sorti DEUX fois : quelqu'un a coché le remboursement ici,
                         et la billetterie externe a annoncé le billet annulé à son tour. C'est un
                         fait comptable sur lequel il faut agir, pas une information de passage —
                         d'où un badge et non un message de synchronisation. -->
                    <UBadge
                      v-if="item.refundedById && item.sourceCanceledAt"
                      color="error"
                      variant="soft"
                    >
                      <UIcon name="i-heroicons-exclamation-triangle" class="h-3 w-3 mr-1" />
                      {{ $t('ticketing.orders.double_refund_badge') }}
                    </UBadge>
                  </div>
                  <div class="text-sm text-gray-600 dark:text-gray-400 space-y-1">
                    <div v-if="item.firstName || item.lastName">
                      <UIcon name="i-heroicons-user" class="h-4 w-4 inline mr-1" />
                      {{ item.firstName }} {{ item.lastName }}
                      <span v-if="item.email" class="ml-1">({{ item.email }})</span>
                    </div>
                    <div
                      v-if="
                        item.customFields &&
                        Array.isArray(item.customFields) &&
                        item.customFields.length > 0
                      "
                      class="space-y-1 mt-1"
                    >
                      <div
                        v-for="field in item.customFields"
                        :key="field.name"
                        class="flex items-start gap-1"
                      >
                        <UIcon name="i-heroicons-tag" class="h-4 w-4 inline flex-shrink-0 mt-0.5" />
                        <span class="font-medium">{{ field.name }} :</span>
                        <span class="text-gray-500 dark:text-gray-500">{{ field.answer }}</span>
                      </div>
                    </div>
                    <!-- Options sélectionnées -->
                    <div
                      v-if="item.selectedOptions && item.selectedOptions.length > 0"
                      class="space-y-1 mt-1"
                    >
                      <div
                        v-for="selectedOption in item.selectedOptions"
                        :key="selectedOption.id"
                        class="flex items-start gap-1"
                      >
                        <UIcon
                          name="i-heroicons-check-circle"
                          class="h-4 w-4 inline flex-shrink-0 mt-0.5 text-primary-500"
                        />
                        <span class="font-medium">{{ selectedOption.option.name }}</span>
                        <span
                          v-if="selectedOption.amount > 0"
                          class="text-gray-500 dark:text-gray-500"
                        >
                          (+{{ money(selectedOption.amount) }})
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
                <!-- Montant + statut + menu actions -->
                <div class="flex items-start gap-2 flex-shrink-0">
                  <div class="text-right flex flex-col items-end gap-1">
                    <!--
                      ⚠️ LE PRIX BARRÉ RESTE AFFICHÉ. Ne montrer que le net ferait disparaître la
                      remise de l'écran : on lirait un billet à 15 € sans savoir qu'il en valait 20,
                      et la question « pourquoi ce tarif ne correspond pas ? » n'aurait pas de
                      réponse visible. Le montant payé reste le chiffre mis en avant.
                    -->
                    <div v-if="aUneRemise(item)" class="flex items-baseline gap-2">
                      <span class="text-sm text-gray-400 dark:text-gray-500 line-through">
                        {{ money(getItemTotalAmount(item)) }}
                      </span>
                      <span class="font-bold text-lg text-primary-600 dark:text-primary-400">
                        {{ money(montantNetDeLaLigne(item)) }}
                      </span>
                    </div>
                    <div v-else class="font-bold text-lg text-primary-600 dark:text-primary-400">
                      {{ money(getItemTotalAmount(item)) }}
                    </div>
                    <!--
                      ⚠️ QUI A ACCORDÉ LA REMISE, ET QUAND. La trace était enregistrée sans être
                      lisible nulle part — or c'est elle, et elle seule, qui justifie un encaissé
                      plus bas que le tarif affiché. Sans nom ni date, la remise se lit comme une
                      anomalie de données plutôt que comme une décision.
                    -->
                    <!--
                      ⚠️ LE `v-if` EST SUR L'ENVELOPPE, et il était sur la pastille : le composant
                      flottant se montait alors pour chaque ligne SANS remise, avec un contenu vide.
                      Rien ne se voyait, et c'est bien le problème — un millier de lignes, un
                      millier d'enveloppes inutiles.

                      ⚠️ UN POPOVER ET NON UNE INFOBULLE. L'infobulle s'ouvrait au survol et ne
                      s'attrapait pas : impossible d'en sélectionner le contenu, et rien n'annonçait
                      qu'il y avait quelque chose à lire. Le popover s'ouvre au CLIC — d'où le
                      curseur en main, qui dit qu'il y a un geste à faire.
                    -->
                    <UPopover v-if="aUneRemise(item)">
                      <UBadge
                        color="info"
                        variant="soft"
                        class="cursor-pointer"
                        icon="i-heroicons-receipt-percent"
                      >
                        {{ $t('ticketing.orders.discount_badge') }} · −{{
                          money(remiseDeLaLigne(item))
                        }}
                      </UBadge>

                      <template #content>
                        <div class="p-3 max-w-xs text-sm text-gray-700 dark:text-gray-200">
                          {{ origineDeLaRemise(item) }}
                        </div>
                      </template>
                    </UPopover>
                    <UBadge
                      :color="
                        item.state === 'Processed'
                          ? 'success'
                          : item.state === 'Pending'
                            ? 'warning'
                            : item.state === 'Canceled'
                              ? 'error'
                              : 'neutral'
                      "
                      variant="subtle"
                      size="sm"
                    >
                      {{
                        item.state === 'Processed'
                          ? 'Traité'
                          : item.state === 'Pending'
                            ? 'En attente'
                            : item.state === 'Canceled'
                              ? 'Annulé'
                              : item.state
                      }}
                    </UBadge>
                  </div>
                  <!-- Menu d'actions du billet -->
                  <UDropdownMenu :items="getItemMenuItems(item)" :ui="{ content: 'min-w-40' }">
                    <UButton
                      :aria-label="$t('common.actions')"
                      icon="i-heroicons-ellipsis-vertical"
                      color="neutral"
                      variant="ghost"
                      size="xs"
                    />
                  </UDropdownMenu>
                </div>
              </div>
            </div>
          </UCard>

          <!-- Pagination -->
          <div v-if="totalPages > 1" class="flex justify-center">
            <UPagination
              :page="currentPage"
              :total="totalOrders"
              :items-per-page="pageSize"
              @update:page="onPageChange"
            />
          </div>
        </div>
      </div>
    </div>

    <!--
      La REMISE accordée sur un billet.

      ⚠️ L'ENCART D'EXPLICATION N'EST PAS DÉCORATIF. « Remise » et « remboursement » se ressemblent
      assez pour qu'on prenne l'un pour l'autre, et les conséquences diffèrent du tout au tout : ici
      le billet RESTE VALIDE et le produit de billetterie baisse ; là le billet est annulé et son
      montant avait déjà quitté les comptes.
    -->
    <UModal v-model:open="remiseOuverte" :title="$t('ticketing.orders.discount_modal_title')">
      <template #body>
        <div class="space-y-4">
          <UAlert
            icon="i-heroicons-information-circle"
            color="info"
            variant="soft"
            :description="$t('ticketing.orders.discount_help')"
          />

          <div v-if="billetEnCours" class="text-sm text-gray-600 dark:text-gray-400">
            <span class="font-medium text-gray-900 dark:text-white">{{ billetEnCours.name }}</span>
            ·
            {{ money(prixDuBilletEnCours) }}
          </div>

          <UFormField
            :label="$t('ticketing.orders.discount_field_label')"
            :help="$t('ticketing.orders.discount_max', { amount: money(prixDuBilletEnCours) })"
            :error="
              remiseEnCentimes === null
                ? $t('ticketing.orders.discount_max', { amount: money(prixDuBilletEnCours) })
                : undefined
            "
          >
            <UInput
              v-model="remiseEnEuros"
              type="text"
              inputmode="decimal"
              placeholder="0,00"
              class="w-full"
              @keyup.enter="validerLaRemise"
            />
          </UFormField>

          <!--
            Le NET est montré avant de valider : c'est le chiffre qui comptera, et le lire ici
            évite de découvrir après coup qu'on s'est trompé d'un facteur dix.
          -->
          <p v-if="remiseEnCentimes !== null" class="text-sm text-gray-600 dark:text-gray-400">
            {{ money(prixDuBilletEnCours) }} − {{ money(remiseEnCentimes) }} =
            <span class="font-bold text-primary-600 dark:text-primary-400">
              {{ money(prixDuBilletEnCours - remiseEnCentimes) }}
            </span>
          </p>
        </div>
      </template>

      <template #footer>
        <div class="flex justify-end gap-2 w-full">
          <UButton color="neutral" variant="ghost" @click="remiseOuverte = false">
            {{ $t('common.cancel') }}
          </UButton>
          <UButton
            color="primary"
            icon="i-heroicons-check"
            :loading="remiseEnCours"
            :disabled="remiseEnCentimes === null"
            @click="validerLaRemise"
          >
            {{ $t('common.save') }}
          </UButton>
        </div>
      </template>
    </UModal>

    <!-- Modal QR Code -->
    <UModal v-model:open="isQrModalOpen" :title="$t('ticketing.orders.qr_title')">
      <template #body>
        <div v-if="selectedItem" class="space-y-4">
          <!-- Informations du billet -->
          <div class="pb-4 border-b border-gray-200 dark:border-gray-700">
            <p class="font-medium text-gray-900 dark:text-white">{{ selectedItem.name }}</p>
            <p
              v-if="selectedItem.firstName || selectedItem.lastName"
              class="text-sm text-gray-600 dark:text-gray-400"
            >
              {{ selectedItem.firstName }} {{ selectedItem.lastName }}
            </p>
          </div>

          <!-- QR Code généré -->
          <div class="flex justify-center py-4">
            <Qrcode :value="selectedItem.qrCode" variant="default" />
          </div>

          <!-- Valeur brute du QR Code -->
          <div class="pt-4 border-t border-gray-200 dark:border-gray-700">
            <p class="text-xs text-gray-500 dark:text-gray-400 mb-2">
              {{ $t('ticketing.orders.qr_value_prefix') }}
            </p>
            <div class="p-3 bg-gray-50 dark:bg-gray-900 rounded-lg">
              <p class="text-xs font-mono text-gray-900 dark:text-white break-all">
                {{ selectedItem.qrCode }}
              </p>
            </div>
          </div>
        </div>
      </template>
    </UModal>

    <!-- Modal d'annulation/suppression de commande -->
    <UModal
      v-model:open="isCancelModalOpen"
      :title="
        commandeEstAnnulee(orderToCancel)
          ? $t('ticketing.orders.delete_order_confirm')
          : $t('ticketing.orders.cancel_order_confirm')
      "
    >
      <template #body>
        <div v-if="orderToCancel" class="space-y-4">
          <UAlert
            icon="i-heroicons-exclamation-triangle"
            color="error"
            variant="soft"
            :description="
              commandeEstAnnulee(orderToCancel)
                ? $t('ticketing.orders.delete_order_confirm_message')
                : $t('ticketing.orders.cancel_order_confirm_message')
            "
          />

          <!-- Informations de la commande -->
          <div class="p-4 bg-gray-50 dark:bg-gray-900 rounded-lg space-y-2">
            <div class="flex items-center justify-between">
              <span class="text-sm text-gray-600 dark:text-gray-400"
                >{{ $t('ticketing.orders.payer_label') }} :</span
              >
              <span class="font-medium text-gray-900 dark:text-white">
                {{ orderToCancel.payerFirstName }} {{ orderToCancel.payerLastName }}
              </span>
            </div>
            <div class="flex items-center justify-between">
              <span class="text-sm text-gray-600 dark:text-gray-400">{{
                $t('ticketing.orders.email_prefix')
              }}</span>
              <span class="font-medium text-gray-900 dark:text-white">
                {{ orderToCancel.payerEmail }}
              </span>
            </div>
            <div class="flex items-center justify-between">
              <span class="text-sm text-gray-600 dark:text-gray-400">{{
                $t('ticketing.orders.amount_prefix')
              }}</span>
              <span class="font-medium text-gray-900 dark:text-white">
                {{ money(orderToCancel.amount) }}
              </span>
            </div>
            <div class="flex items-center justify-between">
              <span class="text-sm text-gray-600 dark:text-gray-400">{{
                $t('ticketing.orders.tickets_prefix')
              }}</span>
              <span class="font-medium text-gray-900 dark:text-white">
                {{ orderToCancel.items?.length || 0 }}
              </span>
            </div>
          </div>
        </div>
      </template>

      <template #footer>
        <div class="flex items-center justify-end gap-3">
          <UButton
            color="neutral"
            variant="soft"
            :disabled="isCanceling"
            @click="isCancelModalOpen = false"
          >
            {{ $t('common.cancel') }}
          </UButton>
          <UButton
            color="error"
            variant="solid"
            :loading="isCanceling"
            :disabled="isCanceling"
            @click="cancelOrder"
          >
            {{
              isCanceling
                ? commandeEstAnnulee(orderToCancel)
                  ? $t('ticketing.orders.deleting_order')
                  : $t('ticketing.orders.canceling_order')
                : commandeEstAnnulee(orderToCancel)
                  ? $t('ticketing.orders.delete_order')
                  : $t('ticketing.orders.cancel_order')
            }}
          </UButton>
        </div>
      </template>
    </UModal>

    <!-- Modal de validation/invalidation d'entrée -->
    <UModal
      v-model:open="isValidateModalOpen"
      :title="itemToValidate?.entryValidated ? 'Invalider l\'entrée' : 'Valider l\'entrée'"
    >
      <template #body>
        <div v-if="itemToValidate" class="space-y-4">
          <UAlert
            :icon="
              itemToValidate.entryValidated
                ? 'i-heroicons-exclamation-triangle'
                : 'i-heroicons-information-circle'
            "
            :color="itemToValidate.entryValidated ? 'warning' : 'info'"
            variant="soft"
          >
            <template #description>
              {{
                itemToValidate.entryValidated
                  ? "Cette action marquera le billet comme non validé. Le participant pourra à nouveau scanner son billet au contrôle d'accès."
                  : "Cette action marquera le billet comme validé sans vérifier les objets à remettre. Le participant ne pourra plus scanner son billet au contrôle d'accès."
              }}
            </template>
          </UAlert>

          <!-- Informations du billet -->
          <div class="p-4 bg-gray-50 dark:bg-gray-900 rounded-lg space-y-2">
            <div class="flex items-center justify-between">
              <span class="text-sm text-gray-600 dark:text-gray-400">{{
                $t('ticketing.orders.ticket_prefix')
              }}</span>
              <span class="font-medium text-gray-900 dark:text-white">
                {{ itemToValidate.name || itemToValidate.type }}
              </span>
            </div>
            <div
              v-if="itemToValidate.firstName || itemToValidate.lastName"
              class="flex items-center justify-between"
            >
              <span class="text-sm text-gray-600 dark:text-gray-400">{{
                $t('ticketing.orders.participant_prefix')
              }}</span>
              <span class="font-medium text-gray-900 dark:text-white">
                {{ itemToValidate.firstName }} {{ itemToValidate.lastName }}
              </span>
            </div>
            <div v-if="itemToValidate.email" class="flex items-center justify-between">
              <span class="text-sm text-gray-600 dark:text-gray-400">{{
                $t('ticketing.orders.email_prefix')
              }}</span>
              <span class="font-medium text-gray-900 dark:text-white">
                {{ itemToValidate.email }}
              </span>
            </div>
            <div class="flex items-center justify-between">
              <span class="text-sm text-gray-600 dark:text-gray-400">{{
                $t('ticketing.orders.amount_prefix')
              }}</span>
              <span class="font-medium text-gray-900 dark:text-white">
                {{ money(itemToValidate.amount) }}
              </span>
            </div>
          </div>
        </div>
      </template>

      <template #footer>
        <div class="flex items-center justify-end gap-3">
          <UButton
            color="neutral"
            variant="soft"
            :disabled="isValidating"
            @click="isValidateModalOpen = false"
          >
            Annuler
          </UButton>
          <UButton
            :color="itemToValidate?.entryValidated ? 'warning' : 'success'"
            variant="solid"
            :loading="isValidating"
            :disabled="isValidating"
            @click="validateEntry"
          >
            {{
              isValidating
                ? itemToValidate?.entryValidated
                  ? 'Invalidation...'
                  : 'Validation...'
                : itemToValidate?.entryValidated
                  ? "Invalider l'entrée"
                  : "Valider l'entrée"
            }}
          </UButton>
        </div>
      </template>
    </UModal>

    <!-- Modal détails des montants -->
    <UModal
      v-model:open="isAmountDetailsModalOpen"
      :title="$t('ticketing.orders.amounts_by_method_title')"
    >
      <template #body>
        <div class="space-y-4">
          <div class="space-y-3">
            <!-- Carte HelloAsso -->
            <div
              v-if="
                stats?.amountsByPaymentMethod?.cardHelloAsso &&
                stats.amountsByPaymentMethod.cardHelloAsso > 0
              "
              class="flex items-center justify-between p-3 bg-green-50 dark:bg-green-900/20 rounded-lg"
            >
              <div class="flex items-center gap-3">
                <div class="p-2 bg-green-100 dark:bg-green-900/30 rounded-lg">
                  <UIcon name="i-heroicons-credit-card" class="h-5 w-5 text-green-600" />
                </div>
                <div>
                  <p class="font-medium text-gray-900 dark:text-white">
                    Carte bancaire (HelloAsso)
                  </p>
                  <p class="text-xs text-gray-600 dark:text-gray-400">
                    Paiements en ligne via HelloAsso
                  </p>
                </div>
              </div>
              <p class="text-lg font-bold text-green-600">
                {{ money(stats.amountsByPaymentMethod.cardHelloAsso) }}
              </p>
            </div>

            <!-- Carte sur place -->
            <div
              v-if="
                stats?.amountsByPaymentMethod?.cardOnsite &&
                stats.amountsByPaymentMethod.cardOnsite > 0
              "
              class="flex items-center justify-between p-3 bg-teal-50 dark:bg-teal-900/20 rounded-lg"
            >
              <div class="flex items-center gap-3">
                <div class="p-2 bg-teal-100 dark:bg-teal-900/30 rounded-lg">
                  <UIcon name="i-heroicons-credit-card" class="h-5 w-5 text-teal-600" />
                </div>
                <div>
                  <p class="font-medium text-gray-900 dark:text-white">
                    Carte bancaire (sur place)
                  </p>
                  <p class="text-xs text-gray-600 dark:text-gray-400">
                    Paiements par terminal sur place
                  </p>
                </div>
              </div>
              <p class="text-lg font-bold text-teal-600">
                {{ money(stats.amountsByPaymentMethod.cardOnsite) }}
              </p>
            </div>

            <!-- Liquide -->
            <div
              v-if="stats?.amountsByPaymentMethod?.cash && stats.amountsByPaymentMethod.cash > 0"
              class="flex items-center justify-between p-3 bg-blue-50 dark:bg-blue-900/20 rounded-lg"
            >
              <div class="flex items-center gap-3">
                <div class="p-2 bg-blue-100 dark:bg-blue-900/30 rounded-lg">
                  <UIcon name="i-heroicons-banknotes" class="h-5 w-5 text-blue-600" />
                </div>
                <div>
                  <p class="font-medium text-gray-900 dark:text-white">
                    {{ $t('ticketing.payment.methods.cash') }}
                  </p>
                  <p class="text-xs text-gray-600 dark:text-gray-400">
                    Paiements en espèces sur place
                  </p>
                </div>
              </div>
              <p class="text-lg font-bold text-blue-600">
                {{ money(stats.amountsByPaymentMethod.cash) }}
              </p>
            </div>

            <!-- Chèque -->
            <div
              v-if="stats?.amountsByPaymentMethod?.check && stats.amountsByPaymentMethod.check > 0"
              class="flex items-center justify-between p-3 bg-purple-50 dark:bg-purple-900/20 rounded-lg"
            >
              <div class="flex items-center gap-3">
                <div class="p-2 bg-purple-100 dark:bg-purple-900/30 rounded-lg">
                  <UIcon name="i-heroicons-document-text" class="h-5 w-5 text-purple-600" />
                </div>
                <div>
                  <p class="font-medium text-gray-900 dark:text-white">
                    {{ $t('ticketing.payment.methods.check') }}
                  </p>
                  <p class="text-xs text-gray-600 dark:text-gray-400">
                    {{ $t('ticketing.orders.check_payments') }}
                  </p>
                </div>
              </div>
              <p class="text-lg font-bold text-purple-600">
                {{ money(stats.amountsByPaymentMethod.check) }}
              </p>
            </div>

            <!-- Paiements en ligne (anciennes commandes) -->
            <div
              v-if="
                stats?.amountsByPaymentMethod?.online && stats.amountsByPaymentMethod.online > 0
              "
              class="flex items-center justify-between p-3 bg-gray-50 dark:bg-gray-900/50 rounded-lg"
            >
              <div class="flex items-center gap-3">
                <div class="p-2 bg-gray-100 dark:bg-gray-900/30 rounded-lg">
                  <UIcon name="i-heroicons-check-circle" class="h-5 w-5 text-gray-600" />
                </div>
                <div>
                  <p class="font-medium text-gray-900 dark:text-white">
                    Payé (méthode non spécifiée)
                  </p>
                  <p class="text-xs text-gray-600 dark:text-gray-400">
                    {{ $t('ticketing.orders.old_paid_orders') }}
                  </p>
                </div>
              </div>
              <p class="text-lg font-bold text-gray-600">
                {{ money(stats.amountsByPaymentMethod.online) }}
              </p>
            </div>

            <!-- En attente -->
            <div
              v-if="
                stats?.amountsByPaymentMethod?.pending && stats.amountsByPaymentMethod.pending > 0
              "
              class="flex items-center justify-between p-3 bg-yellow-50 dark:bg-yellow-900/20 rounded-lg"
            >
              <div class="flex items-center gap-3">
                <div class="p-2 bg-yellow-100 dark:bg-yellow-900/30 rounded-lg">
                  <UIcon name="i-heroicons-clock" class="h-5 w-5 text-yellow-600" />
                </div>
                <div>
                  <p class="font-medium text-gray-900 dark:text-white">
                    {{ $t('ticketing.orders.status_pending') }}
                  </p>
                  <p class="text-xs text-gray-600 dark:text-gray-400">
                    {{ $t('ticketing.orders.unfinished_orders') }}
                  </p>
                </div>
              </div>
              <p class="text-lg font-bold text-yellow-600">
                {{ money(stats.amountsByPaymentMethod.pending) }}
              </p>
            </div>
          </div>

          <!-- Total -->
          <div class="pt-4 border-t border-gray-200 dark:border-gray-700">
            <div
              class="flex items-center justify-between p-4 bg-primary-50 dark:bg-primary-900/20 rounded-lg"
            >
              <div class="flex items-center gap-3">
                <div class="p-2 bg-primary-100 dark:bg-primary-900/30 rounded-lg">
                  <UIcon name="i-heroicons-currency-euro" class="h-6 w-6 text-primary-600" />
                </div>
                <p class="text-lg font-semibold text-gray-900 dark:text-white">
                  {{ $t('ticketing.orders.grand_total') }}
                </p>
              </div>
              <p class="text-2xl font-bold text-primary-600">
                {{ money(stats.totalAmount) }}
              </p>
            </div>
          </div>

          <!-- Annulé — SOUS le total, et hors de lui. Il y était additionné : le « Total général »
               comptait l'argent des billets annulés au lieu de l'écarter, et l'intitulé
               « remboursé » promettait un remboursement que rien ne garantit. Ce qui reste à
               rendre se lit avec le filtre « À rembourser ». -->
          <div
            v-if="
              stats?.amountsByPaymentMethod?.refunded && stats.amountsByPaymentMethod.refunded > 0
            "
            class="flex items-center justify-between p-3 bg-red-50 dark:bg-red-900/20 rounded-lg"
          >
            <div class="flex items-center gap-3">
              <div class="p-2 bg-red-100 dark:bg-red-900/30 rounded-lg">
                <UIcon name="i-heroicons-x-circle" class="h-5 w-5 text-red-600" />
              </div>
              <div>
                <p class="font-medium text-gray-900 dark:text-white">
                  {{ $t('edition.status.cancelled') }}
                </p>
                <p class="text-xs text-gray-600 dark:text-gray-400">
                  Billets et commandes annulés, remboursés ou non — non compris dans le total
                </p>
              </div>
            </div>
            <p class="text-lg font-bold text-red-600">
              {{ money(stats.amountsByPaymentMethod.refunded) }}
            </p>
          </div>

          <!--
            Les REMISES, sous le total comme l'annulé — mais pour la raison INVERSE.

            ⚠️ L'annulé est HORS du total : son argent n'a jamais été gagné. Une remise, elle, est
            DÉJÀ DÉDUITE du total, puisqu'elle porte sur un billet vivant dont on ne compte que le
            net. Ce chiffre ne retranche donc rien — il dit combien a été rendu, ce que le total
            seul ne peut pas montrer puisqu'il n'affiche que ce qui reste. D'où le libellé, qui le
            précise : sans lui, on soustrairait une seconde fois de tête.
          -->
          <div
            v-if="
              stats?.amountsByPaymentMethod?.discounted &&
              stats.amountsByPaymentMethod.discounted > 0
            "
            class="flex items-center justify-between p-3 bg-blue-50 dark:bg-blue-900/20 rounded-lg"
          >
            <div class="flex items-center gap-3">
              <div class="p-2 bg-blue-100 dark:bg-blue-900/30 rounded-lg">
                <UIcon name="i-heroicons-receipt-percent" class="h-5 w-5 text-blue-600" />
              </div>
              <div>
                <p class="font-medium text-gray-900 dark:text-white">
                  {{ $t('ticketing.orders.stats_discounted_title') }}
                </p>
                <p class="text-xs text-gray-600 dark:text-gray-400">
                  {{ $t('ticketing.orders.stats_discounted_help') }}
                </p>
              </div>
            </div>
            <p class="text-lg font-bold text-blue-600">
              −{{ money(stats.amountsByPaymentMethod.discounted) }}
            </p>
          </div>
        </div>
      </template>
    </UModal>

    <!-- Modal de définition de la méthode de paiement -->
    <UModal
      v-model:open="isPaymentMethodModalOpen"
      :title="$t('ticketing.orders.set_payment_method')"
      :description="
        selectedOrder
          ? `Commande de ${selectedOrder.payerFirstName} ${selectedOrder.payerLastName} - ${money(selectedOrder.amount)}`
          : ''
      "
    >
      <template #body>
        <div v-if="selectedOrder" class="space-y-6">
          <!-- Sélection de la méthode de paiement -->
          <div>
            <label class="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-3">
              Méthode de paiement
            </label>
            <div class="grid grid-cols-1 gap-3">
              <!-- Liquide -->
              <button
                type="button"
                class="relative flex items-center gap-3 p-4 border-2 rounded-lg transition-all"
                :class="
                  selectedPaymentMethod === 'cash'
                    ? 'border-success-500 bg-success-50 dark:bg-success-900/20'
                    : 'border-gray-200 dark:border-gray-700 hover:border-success-300 dark:hover:border-success-700'
                "
                @click="selectedPaymentMethod = 'cash'"
              >
                <div
                  class="flex-shrink-0 w-10 h-10 flex items-center justify-center rounded-lg"
                  :class="
                    selectedPaymentMethod === 'cash'
                      ? 'bg-success-100 dark:bg-success-900/30'
                      : 'bg-gray-100 dark:bg-gray-800'
                  "
                >
                  <UIcon
                    name="i-heroicons-banknotes"
                    class="h-5 w-5"
                    :class="
                      selectedPaymentMethod === 'cash'
                        ? 'text-success-600 dark:text-success-400'
                        : 'text-gray-500 dark:text-gray-400'
                    "
                  />
                </div>
                <div class="flex-1 text-left">
                  <p
                    class="font-medium"
                    :class="
                      selectedPaymentMethod === 'cash'
                        ? 'text-success-900 dark:text-success-100'
                        : 'text-gray-900 dark:text-white'
                    "
                  >
                    Liquide
                  </p>
                  <p class="text-sm text-gray-500 dark:text-gray-400">
                    {{ $t('ticketing.orders.pay_cash') }}
                  </p>
                </div>
                <UIcon
                  v-if="selectedPaymentMethod === 'cash'"
                  name="i-heroicons-check-circle-solid"
                  class="h-5 w-5 text-success-600 dark:text-success-400"
                />
              </button>

              <!-- Carte bancaire -->
              <button
                type="button"
                class="relative flex items-center gap-3 p-4 border-2 rounded-lg transition-all"
                :class="
                  selectedPaymentMethod === 'card'
                    ? 'border-primary-500 bg-primary-50 dark:bg-primary-900/20'
                    : 'border-gray-200 dark:border-gray-700 hover:border-primary-300 dark:hover:border-primary-700'
                "
                @click="selectedPaymentMethod = 'card'"
              >
                <div
                  class="flex-shrink-0 w-10 h-10 flex items-center justify-center rounded-lg"
                  :class="
                    selectedPaymentMethod === 'card'
                      ? 'bg-primary-100 dark:bg-primary-900/30'
                      : 'bg-gray-100 dark:bg-gray-800'
                  "
                >
                  <UIcon
                    name="i-heroicons-credit-card"
                    class="h-5 w-5"
                    :class="
                      selectedPaymentMethod === 'card'
                        ? 'text-primary-600 dark:text-primary-400'
                        : 'text-gray-500 dark:text-gray-400'
                    "
                  />
                </div>
                <div class="flex-1 text-left">
                  <p
                    class="font-medium"
                    :class="
                      selectedPaymentMethod === 'card'
                        ? 'text-primary-900 dark:text-primary-100'
                        : 'text-gray-900 dark:text-white'
                    "
                  >
                    Carte bancaire
                  </p>
                  <p class="text-sm text-gray-500 dark:text-gray-400">
                    {{ $t('ticketing.orders.pay_card') }}
                  </p>
                </div>
                <UIcon
                  v-if="selectedPaymentMethod === 'card'"
                  name="i-heroicons-check-circle-solid"
                  class="h-5 w-5 text-primary-600 dark:text-primary-400"
                />
              </button>

              <!-- Chèque -->
              <button
                type="button"
                class="relative flex items-center gap-3 p-4 border-2 rounded-lg transition-all"
                :class="
                  selectedPaymentMethod === 'check'
                    ? 'border-purple-500 bg-purple-50 dark:bg-purple-900/20'
                    : 'border-gray-200 dark:border-gray-700 hover:border-purple-300 dark:hover:border-purple-700'
                "
                @click="selectedPaymentMethod = 'check'"
              >
                <div
                  class="flex-shrink-0 w-10 h-10 flex items-center justify-center rounded-lg"
                  :class="
                    selectedPaymentMethod === 'check'
                      ? 'bg-purple-100 dark:bg-purple-900/30'
                      : 'bg-gray-100 dark:bg-gray-800'
                  "
                >
                  <UIcon
                    name="i-heroicons-document-text"
                    class="h-5 w-5"
                    :class="
                      selectedPaymentMethod === 'check'
                        ? 'text-purple-600 dark:text-purple-400'
                        : 'text-gray-500 dark:text-gray-400'
                    "
                  />
                </div>
                <div class="flex-1 text-left">
                  <p
                    class="font-medium"
                    :class="
                      selectedPaymentMethod === 'check'
                        ? 'text-purple-900 dark:text-purple-100'
                        : 'text-gray-900 dark:text-white'
                    "
                  >
                    Chèque
                  </p>
                  <p class="text-sm text-gray-500 dark:text-gray-400">
                    {{ $t('ticketing.orders.pay_check') }}
                  </p>
                </div>
                <UIcon
                  v-if="selectedPaymentMethod === 'check'"
                  name="i-heroicons-check-circle-solid"
                  class="h-5 w-5 text-purple-600 dark:text-purple-400"
                />
              </button>
            </div>
          </div>

          <!-- Numéro de chèque -->
          <div v-if="selectedPaymentMethod === 'check'">
            <UFormField :label="$t('ticketing.orders.check_number_label')">
              <UInput
                v-model="selectedCheckNumber"
                :placeholder="$t('ticketing.payment.check_number_placeholder')"
              />
            </UFormField>
          </div>
        </div>
      </template>

      <template #footer>
        <div class="flex items-center justify-end gap-3">
          <UButton
            color="neutral"
            variant="soft"
            :disabled="isUpdatingPaymentMethod"
            @click="closePaymentMethodModal"
          >
            Annuler
          </UButton>
          <UButton
            color="primary"
            variant="solid"
            :loading="isUpdatingPaymentMethod"
            :disabled="!selectedPaymentMethod || isUpdatingPaymentMethod"
            @click="updatePaymentMethod"
          >
            Définir la méthode de paiement
          </UButton>
        </div>
      </template>
    </UModal>
  </div>
</template>

<script setup lang="ts">
// Import explicite : Flowvent n'a pas les auto-imports de VueUse (`@vueuse/nuxt`, propre à app1).
import { refDebounced } from '@vueuse/core'
import { onMounted, computed, reactive, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'

import { useAuthStore } from '~/stores/auth'
import { useEditionStore } from '~/stores/editions'

import { commandeEstAnnulee, commandeModifiableIci } from '../../../../../utils/commande-annulee'
import {
  filtresDepuisUrl,
  filtresVides,
  nombreDeFiltresActifs,
  parametresDUrl,
  requeteDesFiltres,
} from '../../../../../utils/filtres-commandes'
import { montantTotalDeLaLigne } from '../../../../../utils/montant-ligne-commande'
import { logoDuFournisseur, nomDuFournisseur } from '../../../../../utils/ticketing/fournisseur'
import { fetchOrders, type Order } from '../../../../../utils/ticketing/orders'
import { fetchTiers, type TicketingTier } from '../../../../../utils/ticketing/tiers'

import {
  aUneRemise,
  montantNetDeLaLigne,
  remiseDeLaLigne,
} from '#core/shared/utils/remise-de-ligne'
import {
  articlesMarquesRetenus,
  filtresDArticlesActifs,
} from '#ticketing/shared/utils/articles-de-commande-retenus'

const { money } = useEditionCurrency()

const route = useRoute()
const router = useRouter()
const editionStore = useEditionStore()
const authStore = useAuthStore()
const { t: $t } = useI18n()

// Titre de l'onglet : « Commandes - Billetterie », cohérent avec la section Billetterie.
useSeoMeta({
  title: () => `${$t('gestion.ticketing.orders_title')} - ${$t('gestion.ticketing.title')}`,
})

// Numéro dans app1, identifiant public résolu dans Flowvent (cf. core useEditionId).
const editionId = useEditionId()
const edition = computed(() => editionStore.getEditionById(editionId))

const loading = ref(true)
const hasExternalTicketing = ref(false)
const lastSync = ref<Date | null>(null)
const orders = ref<Order[]>([])
const stats = ref({
  totalOrders: 0,
  totalItems: 0,
  totalAmount: 0,
  totalDonations: 0,
  totalDonationsAmount: 0,
})

// Recherche et page sont relues de l'adresse au même titre que les filtres : sans elles, un lien
// partagé rouvrirait l'écran sur une autre sélection que celle qu'on croyait transmettre.
const searchQuery = ref(typeof route.query.search === 'string' ? route.query.search : '')
const debouncedSearchQuery = refDebounced(searchQuery, 400) // Délai de 400ms avant recherche
const pageDeLUrl = Number(route.query.page)
const currentPage = ref(Number.isInteger(pageDeLUrl) && pageDeLUrl > 0 ? pageDeLUrl : 1)
const pageSize = ref(20)
const totalPages = ref(0)
const totalOrders = ref(0)

// Filtres
const tiers = ref<TicketingTier[]>([])

// Un seul objet pour les six critères, et une seule description de ce qu'ils valent — dans
// `filtres-commandes.ts`. Ils vivaient en refs séparées, et la liste en était énumérée à la main
// à TROIS endroits : l'envoi à l'API, le décompte de la pastille, la réinitialisation. Ajouter un
// filtre demandait de penser aux trois ; en oublier un ne cassait rien de visible.
const filtres = reactive(filtresDepuisUrl(route.query))

/*
 * Dit si la liste est vide PARCE QU'ON FILTRE, ou parce qu'il n'y a rien.
 *
 * ⚠️ Les deux vides appellent des réponses opposées : « aucune commande » invite à importer depuis
 * la billetterie externe, « aucun résultat » dit qu'un filtre cache le reste. Proposer l'import sur
 * le second ferait recommencer une synchronisation déjà faite.
 */
const rechercheOuFiltreActif = computed(
  () => Boolean(searchQuery.value) || filtres.statutEntree !== 'all'
)
const isFiltersOpen = ref(false)

// Filtres par champs personnalisés (support de plusieurs filtres)
const distinctCustomFields = ref<{ name: string; values: string[] }[]>([])
// Refs pour le formulaire d'ajout d'un nouveau filtre
const newFilterName = ref('')
const newFilterValue = ref('')

// Options pour le filtre par options
interface TicketingOption {
  id: number
  name: string
  price: number
}
const options = ref<TicketingOption[]>([])

// Options pour le filtre de statut d'entrée
/**
 * Options du filtre « à rembourser ».
 *
 * Deux valeurs seulement : tout, ou ce qu'on doit. « Déjà remboursé » n'est une question que
 * personne ne pose — on cherche les dettes ouvertes, pas celles qui sont soldées.
 */
/** Les trois états du filtre « remise ». `all` n'est pas un filtre : c'est son absence. */
const remiseOptions = computed(() => [
  { value: 'all', label: $t('ticketing.orders.discount_filter_all') },
  { value: 'avec', label: $t('ticketing.orders.discount_filter_with') },
  { value: 'sans', label: $t('ticketing.orders.discount_filter_without') },
])

/**
 * « Remise de 2,00 € accordée par Emma Omer le 6 octobre ».
 *
 * 📍 Le nom peut manquer : `discountedById` est une référence MOLLE — un identifiant sans relation
 * — et le compte peut avoir été supprimé ou fusionné. On le dit alors sans nom plutôt que d'écrire
 * « accordée par null », et la date, elle, reste.
 */
const origineDeLaRemise = (item: any) => {
  const montant = money(remiseDeLaLigne(item))
  const date = item.discountedAt ? formatDate(item.discountedAt) : ''
  const nom = [item.discountedBy?.firstName, item.discountedBy?.lastName]
    .filter(Boolean)
    .join(' ')
    .trim()

  return nom
    ? $t('ticketing.orders.discount_by', { amount: montant, name: nom, date })
    : $t('ticketing.orders.discount_by_unknown', { amount: montant, date })
}

const refundOptions = computed(() => [
  { label: $t('ticketing.orders.refund_filter_all'), value: 'all' },
  { label: $t('ticketing.orders.refund_filter_due'), value: 'du' },
])

const entryStatusOptions = [
  { label: 'Tous les billets', value: 'all' },
  { label: 'Entrée validée', value: 'validated' },
  { label: 'Entrée non validée', value: 'not_validated' },
]

/**
 * Options du filtre par statut de commande.
 *
 * Les libellés disent ce que l'utilisateur voit, pas ce que la base contient : « Payée en ligne »
 * pour `Processed`, et surtout « Annulée » pour `Refunded`, dont le nom vient des prestataires de
 * paiement et parlerait de remboursement là où il s'agit d'une annulation.
 */
// `computed` et non une liste figée : construite une fois, elle garderait les libellés de la
// langue active au montage. C'est la forme qu'emploient déjà les autres listes traduites du layer.
const statutOptions = computed(() => [
  { label: $t('ticketing.orders.status_pending'), value: 'Pending' },
  { label: $t('ticketing.orders.status_onsite'), value: 'Onsite' },
  { label: $t('ticketing.orders.status_processed'), value: 'Processed' },
  { label: $t('ticketing.orders.canceled_badge'), value: 'Refunded' },
])

// Options pour le filtre de méthode de paiement.
// « En attente » n'y est plus : c'est un statut, et il se filtre au-dessus. « Méthode non
// renseignée » y reste, parce qu'une absence de moyen de paiement répond bien à la question posée.
const paymentMethodOptions = [
  { label: 'Liquide', value: 'cash' },
  { label: 'Carte bancaire', value: 'card' },
  { label: 'Chèque', value: 'check' },
  { label: 'Méthode non renseignée', value: 'unknown' },
]

// Options pour le filtre de type d'item
const itemTypeOptions = [
  { label: 'Billets', value: 'Registration', icon: 'i-heroicons-ticket' },
  { label: 'Donations', value: 'Donation', icon: 'i-heroicons-heart' },
  { label: 'Adhésions', value: 'Membership', icon: 'i-heroicons-user-group' },
  { label: 'Paiements', value: 'Payment', icon: 'i-heroicons-banknotes' },
]

// Icône et couleur selon le type d'item
/**
 * Combien d'articles de cette commande le filtre retient.
 *
 * Le serveur marque chaque article : il connaît les filtres, et rejouer leur combinaison ici en
 * ferait un second exemplaire, qui finirait par diverger. Un article non marqué — une réponse
 * servie avant cette version, ou un cas qu'on n'a pas prévu — compte comme retenu : mieux vaut
 * un compte inchangé qu'un compte amputé sans raison visible.
 */
const nombreDarticlesRetenus = (order: any): number => articlesMarquesRetenus(order.items).length

/** La case « Masquer les billets hors filtre », décochée à l'arrivée sur la page. */
const masquerHorsFiltre = ref(false)

/** Même règle que le serveur : le filtre posé peut-il écarter des billets d'une commande ? */
const desBilletsPeuventEtreEcartes = computed(() =>
  filtresDArticlesActifs(requeteDesFiltres(filtres))
)

/** Les billets à dérouler sous une commande : tous, ou les seuls retenus si la case est cochée. */
const articlesAffiches = (order: Order) =>
  masquerHorsFiltre.value ? articlesMarquesRetenus(order.items) : (order.items ?? [])

const getItemIconInfo = (type: string | null) => {
  switch (type) {
    case 'Donation':
      return { icon: 'i-heroicons-heart', color: 'text-pink-600' }
    case 'Membership':
      return { icon: 'i-heroicons-user-group', color: 'text-purple-600' }
    case 'Payment':
      return { icon: 'i-heroicons-banknotes', color: 'text-green-600' }
    default:
      return { icon: 'i-heroicons-ticket', color: 'text-blue-600' }
  }
}

// Modal QR Code
const isQrModalOpen = ref(false)
const selectedItem = ref<any>(null)

const showQrCode = (item: any) => {
  selectedItem.value = item
  isQrModalOpen.value = true
}

// Génère les items du menu d'actions pour une commande
const getOrderMenuItems = (order: Order) => {
  const items: any[][] = []

  // Groupe 1 : Définir méthode de paiement (si applicable)
  if (
    !order.externalTicketing &&
    (order.status === 'Processed' || order.status === 'Onsite') &&
    !order.paymentMethod
  ) {
    items.push([
      {
        label: 'Définir le paiement',
        icon: 'i-heroicons-credit-card',
        onSelect: () => openPaymentMethodModal(order),
      },
    ])
  }

  // Groupe 2 : Annuler/Supprimer (commandes manuelles uniquement)
  if (commandeModifiableIci(order)) {
    const isRefunded = commandeEstAnnulee(order)
    items.push([
      {
        label: isRefunded
          ? $t('ticketing.orders.delete_order')
          : $t('ticketing.orders.cancel_order'),
        icon: isRefunded ? 'i-heroicons-trash' : 'i-heroicons-x-circle',
        color: 'error' as const,
        onSelect: () => showCancelModal(order),
      },
    ])
  }

  // Si aucune action disponible, afficher un message
  if (items.length === 0) {
    items.push([
      {
        label: $t('ticketing.orders.no_action_available'),
        disabled: true,
      },
    ])
  }

  return items
}

// Génère les items du menu d'actions pour un billet
const getItemMenuItems = (item: any) => {
  const items: any[][] = []
  const isSpecialType =
    item.type === 'Donation' || item.type === 'Membership' || item.type === 'Payment'

  // Groupe 1 : QR Code (si disponible)
  if (item.qrCode && !isSpecialType) {
    items.push([
      {
        label: 'Afficher le QR Code',
        icon: 'i-heroicons-qr-code',
        onSelect: () => showQrCode(item),
      },
    ])
  }

  // Groupe 2 : Valider/Invalider l'entrée (sauf donations, adhésions, paiements)
  if (!isSpecialType) {
    items.push([
      {
        label: item.entryValidated ? "Invalider l'entrée" : "Valider l'entrée",
        icon: item.entryValidated ? 'i-heroicons-x-circle' : 'i-heroicons-check-circle',
        color: item.entryValidated ? ('warning' as const) : ('success' as const),
        onSelect: () => showValidateModal(item),
      },
    ])
  }

  /*
   * Groupe 2 bis : la REMISE.
   *
   * ⚠️ ELLE N'EST PAS UNE ANNULATION, et le menu doit le faire sentir : le billet reste valide, il
   * donne toujours droit d'entrée, et seule une partie du prix repart. C'est pourquoi elle vit à
   * part du groupe « annuler / rembourser » juste en dessous.
   *
   * 📍 Grisée sur un billet annulé : son montant a déjà quitté les comptes en entier, et une remise
   * par-dessus le soustrairait une seconde fois. Le serveur refuse ; l'écran grise plutôt que de
   * laisser tenter — comme il le fait déjà pour « rétablir un billet remboursé », juste en dessous.
   */
  if (!isSpecialType) {
    const remises: any[] = [
      {
        label: aUneRemise(item)
          ? $t('ticketing.orders.discount_edit')
          : $t('ticketing.orders.discount_add'),
        icon: 'i-heroicons-receipt-percent',
        disabled: item.state === 'Canceled',
        onSelect: () => ouvrirLaRemise(item),
      },
    ]

    if (aUneRemise(item)) {
      remises.push({
        label: $t('ticketing.orders.discount_remove'),
        icon: 'i-heroicons-x-mark',
        color: 'warning' as const,
        onSelect: () => enregistrerLaRemise(item, 0),
      })
    }

    items.push(remises)
  }

  // Groupe 3 : annuler le billet, et dire si on a rendu l'argent.
  //
  // Deux gestes distincts, et c'est tout le propos : **annulé ne veut pas dire remboursé**. Un
  // billet réglé puis annulé reste une dette tant que personne n'a coché la seconde ligne.
  //
  // Y compris sur une commande importée, désormais : la synchronisation respecte une annulation
  // faite ici. HelloAsso sait rembourser une commande entière — et l'annulation de commande
  // continue de renvoyer vers elle — mais pas une partie, et c'est ce qu'on ouvre.
  if (!isSpecialType) {
    const actions: any[] = [
      item.state === 'Canceled'
        ? {
            label: $t('ticketing.orders.ticket_restore'),
            icon: 'i-heroicons-arrow-uturn-left',
            // Rétablir un billet remboursé le remettrait en circulation sans contrepartie : le
            // serveur le refuse, l'écran le grise plutôt que de laisser tenter.
            disabled: item.refunded === true,
            onSelect: () => basculerAnnulation(item, false),
          }
        : {
            label: $t('ticketing.orders.ticket_cancel'),
            icon: 'i-heroicons-x-circle',
            color: 'error' as const,
            onSelect: () => basculerAnnulation(item, true),
          },
    ]

    if (item.state === 'Canceled') {
      actions.push({
        label: item.refunded
          ? $t('ticketing.orders.refund_mark_undone')
          : $t('ticketing.orders.refund_mark_done'),
        icon: item.refunded ? 'i-heroicons-arrow-uturn-left' : 'i-heroicons-banknotes',
        onSelect: () => basculerRemboursement(item, !item.refunded),
      })
    }

    items.push(actions)
  }

  // Si aucune action disponible
  if (items.length === 0) {
    items.push([
      {
        label: 'Aucune action',
        disabled: true,
      },
    ])
  }

  return items
}

// Modal détails des montants
const isAmountDetailsModalOpen = ref(false)

// Modal et logique d'annulation de commande
const isCancelModalOpen = ref(false)
const orderToCancel = ref<Order | null>(null)

const showCancelModal = (order: Order) => {
  orderToCancel.value = order
  isCancelModalOpen.value = true
}

// Action pour annuler/supprimer une commande
const { execute: executeCancelOrder, loading: isCanceling } = useApiAction<
  never,
  { success: boolean; message: string }
>(() => `/api/editions/${editionId}/ticketing/orders/${orderToCancel.value?.id}`, {
  method: 'DELETE',
  silentSuccess: true, // Message conditionnel géré dans onSuccess
  errorMessages: { default: $t('ticketing.orders.cancel_order_error') },
  onSuccess: async (response) => {
    const isDeleting = commandeEstAnnulee(orderToCancel.value)
    // Fermer la modal
    isCancelModalOpen.value = false
    orderToCancel.value = null
    // Recharger les commandes
    await loadOrders()
    // Message de succès conditionnel
    useToast().add({
      title: isDeleting
        ? $t('ticketing.orders.order_deleted')
        : $t('ticketing.orders.order_canceled'),
      description: response.message,
      color: 'success',
      icon: 'i-heroicons-check-circle',
    })
  },
})

const cancelOrder = () => {
  if (!orderToCancel.value) return
  executeCancelOrder()
}

// Modal et logique de définition de méthode de paiement
const isPaymentMethodModalOpen = ref(false)
const selectedOrder = ref<Order | null>(null)
const selectedPaymentMethod = ref<'cash' | 'card' | 'check' | null>(null)
const selectedCheckNumber = ref('')

const openPaymentMethodModal = (order: Order) => {
  selectedOrder.value = order
  selectedPaymentMethod.value = null
  selectedCheckNumber.value = ''
  isPaymentMethodModalOpen.value = true
}

const closePaymentMethodModal = () => {
  isPaymentMethodModalOpen.value = false
  selectedOrder.value = null
  selectedPaymentMethod.value = null
  selectedCheckNumber.value = ''
}

// Construit le payload pour la mise à jour de la méthode de paiement
const buildPaymentMethodPayload = () => ({
  paymentMethod: selectedPaymentMethod.value,
  checkNumber: selectedPaymentMethod.value === 'check' ? selectedCheckNumber.value : undefined,
})

// Action pour mettre à jour la méthode de paiement
const { execute: executeUpdatePaymentMethod, loading: isUpdatingPaymentMethod } = useApiAction(
  () => `/api/editions/${editionId}/ticketing/orders/${selectedOrder.value?.id}/payment-method`,
  {
    method: 'PATCH',
    body: buildPaymentMethodPayload,
    successMessage: {
      title: $t('ticketing.orders.payment_method_updated'),
      description: $t('ticketing.orders.payment_method_updated_description'),
    },
    errorMessages: { default: $t('ticketing.orders.payment_method_error') },
    onSuccess: async () => {
      closePaymentMethodModal()
      await loadOrders()
    },
  }
)

const updatePaymentMethod = () => {
  if (!selectedOrder.value || !selectedPaymentMethod.value) return
  executeUpdatePaymentMethod()
}

/**
 * Annuler un billet, ou dire qu'on a rendu l'argent.
 *
 * Deux actions, un seul billet à la fois : le même motif que la méthode de paiement juste
 * au-dessus — une référence tenue dans un `ref`, que l'URL et le corps relisent au moment de
 * l'appel.
 */
const billetEnCours = ref<any>(null)
const annulationDemandee = ref(false)
const remboursementDemande = ref(false)

const { execute: executerAnnulation } = useApiAction(
  () => `/api/editions/${editionId}/ticketing/order-items/${billetEnCours.value?.id}/cancellation`,
  {
    method: 'PATCH',
    body: () => ({ canceled: annulationDemandee.value }),
    // Le message dépend du SENS de la bascule, que `successMessage` — statique — ne peut pas
    // exprimer. D'où le toast posé ici, comme le fait déjà le reste de cet écran.
    errorMessages: { default: $t('ticketing.orders.ticket_cancel_error') },
    onSuccess: async () => {
      useToast().add({
        title: annulationDemandee.value
          ? $t('ticketing.orders.ticket_canceled')
          : $t('ticketing.orders.ticket_restored'),
        icon: 'i-heroicons-check-circle',
        color: 'success',
      })
      await loadOrders()
    },
  }
)

const { execute: executerRemboursement } = useApiAction(
  () => `/api/editions/${editionId}/ticketing/order-items/${billetEnCours.value?.id}/refund`,
  {
    method: 'PATCH',
    body: () => ({ refunded: remboursementDemande.value }),
    errorMessages: { default: $t('ticketing.orders.refund_error') },
    onSuccess: async () => {
      useToast().add({
        title: remboursementDemande.value
          ? $t('ticketing.orders.refund_recorded')
          : $t('ticketing.orders.refund_undone'),
        icon: 'i-heroicons-check-circle',
        color: 'success',
      })
      await loadOrders()
    },
  }
)

/**
 * La REMISE accordée sur un billet.
 *
 * ⚠️ À NE PAS CONFONDRE AVEC LE REMBOURSEMENT juste au-dessus, qui porte sur un billet ANNULÉ et
 * n'a aucun effet comptable — l'annulation a déjà tout retiré avant lui. Une remise porte sur un
 * billet VIVANT et se déduit, elle, du produit de billetterie.
 *
 * Même motif que ses voisines : une référence tenue dans un `ref`, que l'URL et le corps relisent
 * au moment de l'appel.
 */
const remiseOuverte = ref(false)
/** La saisie, en EUROS. La conversion en centimes se fait au dernier moment, à l'envoi. */
const remiseEnEuros = ref('')
const remiseDemandee = ref(0)

/** Le prix de référence : c'est lui que la remise ne peut pas dépasser. */
const prixDuBilletEnCours = computed(() => getItemTotalAmount(billetEnCours.value))

/**
 * Les centimes saisis, ou `null` si la saisie n'est pas un montant recevable.
 *
 * ⚠️ `Math.round` et non une troncature : `parseFloat('12.10') * 100` vaut 1209.9999999999998 en
 * virgule flottante, et `Math.trunc` rendrait 1209 — un centime perdu à chaque remise, invisible
 * jusqu'au rapprochement bancaire.
 */
const remiseEnCentimes = computed(() => {
  const saisie = remiseEnEuros.value.replace(',', '.').trim()
  if (saisie === '') return 0

  const euros = Number.parseFloat(saisie)
  if (!Number.isFinite(euros) || euros < 0) return null

  const centimes = Math.round(euros * 100)
  return centimes > prixDuBilletEnCours.value ? null : centimes
})

const ouvrirLaRemise = (item: any) => {
  billetEnCours.value = item
  // On rouvre sur la remise EXISTANTE plutôt que sur un champ vide : modifier une remise de 5 €
  // commence par voir qu'elle vaut 5 €, et l'effacer est un geste de moins que la ressaisir.
  const remise = remiseDeLaLigne(item)
  remiseEnEuros.value = remise > 0 ? (remise / 100).toFixed(2) : ''
  remiseOuverte.value = true
}

const { execute: executerLaRemise, loading: remiseEnCours } = useApiAction(
  () => `/api/editions/${editionId}/ticketing/order-items/${billetEnCours.value?.id}/discount`,
  {
    method: 'PATCH',
    body: () => ({ discountAmount: remiseDemandee.value }),
    errorMessages: { default: $t('ticketing.orders.discount_error') },
    onSuccess: async () => {
      useToast().add({
        title:
          remiseDemandee.value > 0
            ? $t('ticketing.orders.discount_saved')
            : $t('ticketing.orders.discount_removed'),
        icon: 'i-heroicons-check-circle',
        color: 'success',
      })
      remiseOuverte.value = false
      await loadOrders()
    },
  }
)

const enregistrerLaRemise = (item: any, centimes: number) => {
  billetEnCours.value = item
  remiseDemandee.value = centimes
  executerLaRemise()
}

const validerLaRemise = () => {
  // Le bouton est déjà désactivé dans ce cas ; la garde protège la touche Entrée.
  if (remiseEnCentimes.value === null) return
  remiseDemandee.value = remiseEnCentimes.value
  executerLaRemise()
}

const basculerAnnulation = (item: any, annuler: boolean) => {
  billetEnCours.value = item
  annulationDemandee.value = annuler
  executerAnnulation()
}

const basculerRemboursement = (item: any, rembourser: boolean) => {
  billetEnCours.value = item
  remboursementDemande.value = rembourser
  executerRemboursement()
}

// Modal et logique de validation/invalidation d'entrée
const isValidateModalOpen = ref(false)
const itemToValidate = ref<any>(null)

const showValidateModal = (item: any) => {
  itemToValidate.value = item
  isValidateModalOpen.value = true
}

// Callback commun après validation/invalidation
const onValidationSuccess = async (isInvalidating: boolean) => {
  isValidateModalOpen.value = false
  itemToValidate.value = null
  await loadOrders()
  useToast().add({
    title: isInvalidating
      ? $t('ticketing.orders.entry_invalidated')
      : $t('ticketing.orders.entry_validated_success'),
    description: isInvalidating
      ? $t('ticketing.orders.entry_invalidated_description')
      : $t('ticketing.orders.entry_validated_description'),
    color: 'success',
    icon: 'i-heroicons-check-circle',
  })
}

// Action pour valider une entrée
const { execute: executeValidate, loading: isValidatingEntry } = useApiAction(
  () => `/api/editions/${editionId}/ticketing/validate-entry`,
  {
    method: 'POST',
    body: () => ({
      participantIds: [itemToValidate.value?.id],
      type: 'ticket',
    }),
    silentSuccess: true,
    errorMessages: { default: $t('ticketing.orders.validate_entry_error') },
    onSuccess: () => onValidationSuccess(false),
  }
)

// Action pour invalider une entrée
const { execute: executeInvalidate, loading: isInvalidatingEntry } = useApiAction(
  () => `/api/editions/${editionId}/ticketing/invalidate-entry`,
  {
    method: 'POST',
    body: () => ({
      participantId: itemToValidate.value?.id,
      type: 'ticket',
    }),
    silentSuccess: true,
    errorMessages: { default: $t('ticketing.orders.invalidate_entry_error') },
    onSuccess: () => onValidationSuccess(true),
  }
)

// État de chargement combiné
const isValidating = computed(() => isValidatingEntry.value || isInvalidatingEntry.value)

const validateEntry = () => {
  if (!itemToValidate.value) return
  if (itemToValidate.value.entryValidated) {
    executeInvalidate()
  } else {
    executeValidate()
  }
}

const lastSyncText = computed(() => {
  if (!lastSync.value) return 'Jamais'
  const now = new Date()
  const diff = now.getTime() - lastSync.value.getTime()
  const minutes = Math.floor(diff / 60000)
  const hours = Math.floor(minutes / 60)
  const days = Math.floor(hours / 24)

  if (days > 0) return `Il y a ${days} jour${days > 1 ? 's' : ''}`
  if (hours > 0) return `Il y a ${hours} heure${hours > 1 ? 's' : ''}`
  if (minutes > 0) return `Il y a ${minutes} minute${minutes > 1 ? 's' : ''}`
  return "À l'instant"
})

const formatDate = (date: string | Date) => {
  const d = new Date(date)
  return d.toLocaleDateString('fr-FR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

// Calculer le montant total d'un item (tarif + options)
// Conservé comme point d'entrée du gabarit ; la règle, elle, vit dans `montant-ligne-commande`.
const getItemTotalAmount = montantTotalDeLaLigne

/** Recherche et filtres en cours : la liste et l'export partent des mêmes. */
const criteresDeLaListe = computed(() => ({
  search: debouncedSearchQuery.value,
  ...requeteDesFiltres(filtres),
}))

// Charger les commandes avec pagination
const loadOrders = async () => {
  loading.value = true
  try {
    const response = await fetchOrders(editionId, {
      page: currentPage.value,
      limit: pageSize.value,
      ...criteresDeLaListe.value,
    })

    orders.value = response.data || []
    totalPages.value = response.pagination?.totalPages || 1
    totalOrders.value = response.pagination?.totalCount || 0

    // Mettre à jour les stats si elles sont retournées
    if (response.stats) {
      stats.value = response.stats
    }
  } catch (error) {
    console.error('Failed to load orders:', error)
    orders.value = []
  } finally {
    loading.value = false
  }
}

// Computed pour transformer les tarifs en items pour le select
/**
 * Le logo de chaque fournisseur de billetterie.
 *
 * Même convention que `TicketingTiersList.vue`, qui marque déjà les tarifs synchronisés — un
 * deuxième dessin pour la même idée finirait par diverger du premier.
 *
 * Seul HelloAsso importe aujourd'hui des tarifs ; les autres entrées attendent que ce soit le cas,
 * et un fournisseur sans logo retombera simplement sur l'icône « saisi à la main ».
 */
const tierSelectItems = computed(() => {
  return tiers.value.map((tier) => ({
    label: tier.name,
    value: tier.id,
    price: tier.price,
    // Chaque tarif porte un logo, sans exception : celui de son fournisseur, ou celui du site
    // quand il a été créé ici. Un libellé sans image romprait l'alignement de la liste, et
    // l'absence d'origine se lirait comme une origine inconnue.
    logo: logoDuFournisseur(tier.provider),
    origine: nomDuFournisseur(tier.provider)
      ? $t('ticketing.orders.tier_origin_external', {
          fournisseur: nomDuFournisseur(tier.provider),
        })
      : $t('ticketing.orders.tier_origin_manual'),
  }))
})

// Computed pour transformer les options en items pour le select
const optionSelectItems = computed(() => {
  return options.value.map((option) => ({
    label: option.name,
    value: option.id,
    price: option.price,
  }))
})

// Computed pour les noms de champs personnalisés
const customFieldNameItems = computed(() => {
  return distinctCustomFields.value.map((field) => ({
    label: field.name,
    value: field.name,
  }))
})

// Computed pour les valeurs du champ personnalisé sélectionné pour le nouveau filtre
const newFilterValueItems = computed(() => {
  if (!newFilterName.value) return []
  const field = distinctCustomFields.value.find((f) => f.name === newFilterName.value)
  if (!field) return []
  return field.values.map((value) => ({
    label: value,
    value: value,
  }))
})

// Ajouter un nouveau filtre de champ personnalisé
const addCustomFieldFilter = () => {
  if (!newFilterName.value || !newFilterValue.value) return
  // Éviter les doublons (même champ + même valeur)
  const alreadyExists = filtres.champsPersonnalises.some(
    (f) => f.name === newFilterName.value && f.value === newFilterValue.value
  )
  if (!alreadyExists) {
    filtres.champsPersonnalises.push({
      name: newFilterName.value,
      value: newFilterValue.value,
    })
  }
  // Réinitialiser le formulaire
  newFilterName.value = ''
  newFilterValue.value = ''
}

// Supprimer un filtre de champ personnalisé
const removeCustomFieldFilter = (index: number) => {
  filtres.champsPersonnalises.splice(index, 1)
}

// Compter le nombre de filtres actifs
const activeFiltersCount = computed(() => nombreDeFiltresActifs(filtres))

// Fonction pour réinitialiser tous les filtres
const resetFilters = () => {
  // `Object.assign` et non une énumération : un critère ajouté à `FiltresCommandes` est remis à
  // zéro sans qu'on ait à y penser. C'est l'oubli inverse — un filtre resté actif après un
  // « effacer » — qui ne se voit sur aucun écran.
  Object.assign(filtres, filtresVides())
  newFilterName.value = ''
  newFilterValue.value = ''
}

// Fonction pour gérer le changement de page
const onPageChange = (page: number) => {
  currentPage.value = page
  loadOrders()
}

/**
 * Recharger à la page 1 dès qu'une recherche ou un filtre bouge.
 *
 * On surveille l'objet `filtres` ENTIER, et non ses champs un par un. C'était la quatrième liste
 * de filtres tenue à la main — après celles que `filtres-commandes.ts` a réunies — et la seule que
 * ce regroupement n'avait pas absorbée : en oublier un ici laisse le contrôle changer à l'écran
 * sans que la liste se recharge.
 *
 * L'énumération était par ailleurs fautive. Deux des champs listés — le statut d'entrée et le mode
 * de combinaison des champs personnalisés — sont des chaînes : passées ainsi, Vue reçoit leur
 * VALEUR du moment, pas une source à observer. Ces deux-là n'étaient donc surveillés par personne.
 * Un objet réactif, lui, est une source valide, et couvre tous les champs — présents et à venir.
 */
watch(
  [debouncedSearchQuery, filtres],
  () => {
    currentPage.value = 1
    loadOrders()
  },
  { deep: true }
)

/**
 * L'adresse reflète ce qu'on regarde : filtres, recherche et page.
 *
 * Elle devient alors rafraîchissable et partageable — « regarde les commandes en attente de
 * paiement » se transmet par un lien plutôt que par une suite d'instructions à refaire à la main.
 *
 * `replace` et non `push` : chaque caractère tapé dans la recherche créerait sinon une entrée
 * d'historique, et le bouton « précédent » du navigateur remonterait la saisie lettre par lettre
 * au lieu de ramener à l'écran précédent.
 *
 * La comparaison avant écriture évite une navigation inutile quand rien n'a bougé dans l'adresse —
 * un changement de filtre qui n'en modifie pas la représentation, par exemple.
 */
watch(
  [filtres, debouncedSearchQuery, currentPage],
  () => {
    const parametres: Record<string, string> = parametresDUrl(filtres)
    if (debouncedSearchQuery.value) parametres.search = debouncedSearchQuery.value
    // La page 1 est l'état par défaut : l'écrire n'apprendrait rien et allongerait l'adresse.
    if (currentPage.value > 1) parametres.page = String(currentPage.value)

    const actuelle = new URLSearchParams(route.query as Record<string, string>).toString()
    const voulue = new URLSearchParams(parametres).toString()
    if (actuelle === voulue) return

    router.replace({ query: parametres })
  },
  { deep: true }
)

// Réinitialiser la valeur quand on change le nom du champ personnalisé (pour le formulaire d'ajout)
watch(newFilterName, () => {
  newFilterValue.value = ''
})

onMounted(async () => {
  if (!edition.value) {
    try {
      await editionStore.fetchEditionById(editionId, { force: true })
    } catch (error) {
      console.error('Failed to fetch edition:', error)
      return
    }
  }

  if (canAccess.value) {
    await loadData()
  }
})

const loadData = async () => {
  try {
    // Charger la configuration, les tarifs, les options et les champs personnalisés en parallèle
    const [configResponse, tiersData, optionsData, customFieldsData] = await Promise.all([
      $fetch(`/api/editions/${editionId}/ticketing/external`),
      fetchTiers(editionId),
      $fetch<any>(`/api/editions/${editionId}/ticketing/options`),
      $fetch<{ name: string; values: string[] }[]>(
        `/api/editions/${editionId}/ticketing/custom-fields/distinct`
      ),
    ])

    hasExternalTicketing.value = configResponse?.data?.hasConfig
    tiers.value = tiersData
    options.value = Array.isArray(optionsData?.data?.options) ? optionsData.data.options : []
    distinctCustomFields.value = customFieldsData || []

    if (configResponse?.data?.hasConfig) {
      lastSync.value = configResponse.data.config?.lastSyncAt
        ? new Date(configResponse.data.config.lastSyncAt)
        : null
    }

    // Charger les commandes paginées dans tous les cas (les stats seront aussi chargées si pas de recherche)
    await loadOrders()
  } catch (error) {
    console.error('Failed to load data:', error)
  }
}

// Permissions — gestion de la billetterie (droit dédié, édition ou convention).
const canAccess = computed(() => {
  if (!edition.value || !authStore.user?.id) return false
  return editionStore.canManageTicketing(edition.value, authStore.user.id)
})
</script>
