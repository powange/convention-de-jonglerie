<template>
  <div class="space-y-4">
    <div class="flex items-center gap-2 pb-2 border-b border-gray-200 dark:border-gray-700">
      <UIcon name="i-heroicons-user" class="text-primary-600 dark:text-primary-400" />
      <h4 class="font-semibold text-gray-900 dark:text-white">
        {{ title }}
      </h4>
    </div>

    <!--
      ⚠️ CHAQUE `UInput` PORTE `w-full`. Sans lui, le champ garde sa largeur propre et flotte dans
      sa colonne : prénom, nom et adresse paraissaient tous trop étroits, et une adresse un peu
      longue sortait rognée. C'est le motif de la maison — 195 champs du dépôt le portent —, et
      cette section l'avait manqué sur ses quatre champs.
    -->
    <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
      <div>
        <p class="text-xs text-gray-500 dark:text-gray-400 mb-1">
          {{ $t('ticketing.participant.first_name') }}
        </p>
        <UInput
          :model-value="firstName"
          type="text"
          :placeholder="$t('ticketing.participant.first_name')"
          icon="i-heroicons-user"
          size="sm"
          class="w-full"
          :readonly="fige(originalFirstName)"
          :ui="fige(originalFirstName) ? { base: 'cursor-default' } : undefined"
          @update:model-value="$emit('update:firstName', $event)"
        />
      </div>
      <div>
        <p class="text-xs text-gray-500 dark:text-gray-400 mb-1">
          {{ $t('ticketing.participant.last_name') }}
        </p>
        <UInput
          :model-value="lastName"
          type="text"
          :placeholder="$t('ticketing.participant.last_name')"
          icon="i-heroicons-user"
          size="sm"
          class="w-full"
          :readonly="fige(originalLastName)"
          :ui="fige(originalLastName) ? { base: 'cursor-default' } : undefined"
          @update:model-value="$emit('update:lastName', $event)"
        />
      </div>
      <!--
        Une adresse VÉRIFIÉE ne se corrige plus ici.

        Ce champ existe pour rattraper la faute de frappe d'une personne ajoutée à la main, dont
        le compte vient d'être créé et n'a jamais servi. Dès que l'adresse est vérifiée, le compte
        appartient à quelqu'un : le réécrire depuis le guichet permettait d'en demander la
        réinitialisation du mot de passe, donc de le prendre.

        Le champ est montré en lecture seule plutôt que masqué : savoir quelle adresse est
        enregistrée sert au comptoir, et une case qui disparaît se lit comme un défaut.
      -->
      <!--
        ⚠️ EMAIL ET TÉLÉPHONE PRENNENT CHACUN UNE LIGNE ENTIÈRE, prénom et nom restant côte à côte.
        En demi-colonne, l'adresse sortait rognée et le téléphone — indicatif de pays PUIS numéro,
        donc deux champs dans un — perdait la fin du numéro. Les deux renseignements qu'on vient
        vérifier au guichet étaient précisément les deux qu'on ne pouvait pas lire en entier.
      -->
      <div v-if="isEmailVerified" class="md:col-span-2">
        <p class="text-xs text-gray-500 dark:text-gray-400 mb-1">
          {{ $t('edition.ticketing.email') }}
        </p>
        <UInput
          :model-value="email"
          type="email"
          icon="i-heroicons-envelope"
          size="sm"
          readonly
          class="w-full"
          :ui="{ base: 'cursor-default' }"
        />
      </div>
      <EmailValidationInput
        v-else
        ref="emailInput"
        class="md:col-span-2"
        :model-value="email"
        :original-email="originalEmail"
        :user-id="userId"
        @update:model-value="$emit('update:email', $event)"
      />
      <div class="md:col-span-2">
        <p class="text-xs text-gray-500 dark:text-gray-400 mb-1">
          {{ $t('ticketing.participant.phone') }}
        </p>
        <UiPhoneInput
          :model-value="phone"
          placeholder="06 12 34 56 78"
          size="sm"
          :disabled="fige(originalPhone)"
          @update:model-value="$emit('update:phone', $event)"
        />
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import EmailValidationInput from './EmailValidationInput.vue'

const props = defineProps<{
  title: string
  firstName: string | null
  lastName: string | null
  email: string | null
  /**
   * L'adresse du compte est-elle vérifiée ?
   *
   * Absente, on suppose qu'elle NE l'est PAS — le champ reste donc modifiable. C'est le serveur
   * qui tranche pour de bon : une interface trop permissive fait échouer une écriture, une
   * interface trop stricte empêche la correction qui justifie ce champ.
   */
  isEmailVerified?: boolean
  phone: string | null
  originalEmail: string
  /**
   * Ce que le compte porte déjà. Sur un compte en usage, une valeur présente ne se réécrit pas au
   * guichet — le serveur l'ignorerait — et se montre donc en lecture seule ; une valeur absente se
   * complète. Non fourni : le champ reste modifiable (téléphone d'un bénévole, propre à
   * l'événement).
   */
  originalFirstName?: string | null
  originalLastName?: string | null
  originalPhone?: string | null
  userId: number
}>()

defineEmits<{
  'update:firstName': [value: string | null]
  'update:lastName': [value: string | null]
  'update:email': [value: string | null]
  'update:phone': [value: string | null]
}>()

const fige = (dejaSurLeCompte?: string | null) => !!props.isEmailVerified && !!dejaSurLeCompte

// Référence au composant de validation d'email pour accès externe
const emailInput = ref<InstanceType<typeof EmailValidationInput> | null>(null)

// Exposer la référence pour que les parents puissent y accéder
defineExpose({
  emailInput,
})
</script>
