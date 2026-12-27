<template>
  <UContainer class="max-w-2xl py-10">
    <UButton
      to="/dashboard"
      variant="link"
      color="neutral"
      icon="i-heroicons-arrow-left"
      label="Retour"
      class="-ml-2 mb-4"
    />
    <h1 class="mb-6 text-2xl font-bold">Créer un événement</h1>

    <UAlert
      v-if="creation && !creation.possible"
      color="warning"
      variant="soft"
      icon="i-heroicons-exclamation-triangle"
      title="Vous ne pouvez pas créer d'événement de plus pour l'instant"
      :description="creation.message ?? undefined"
      :actions="[
        { label: 'Voir les tarifs', to: '/pricing', icon: 'i-heroicons-credit-card' },
        { label: 'Mes événements', to: '/dashboard', color: 'neutral', variant: 'outline' },
      ]"
    />

    <UCard v-else>
      <UForm :state="state" :schema="schema" class="space-y-5" @submit="onSubmit">
        <UFormField label="Nom de l'événement" name="name" required>
          <UInput v-model="state.name" placeholder="Festival de jonglerie 2026" class="w-full" />
        </UFormField>

        <UFormField label="Description" name="description">
          <UTextarea
            v-model="state.description"
            :rows="4"
            placeholder="Décrivez votre événement…"
            class="w-full"
          />
        </UFormField>

        <UFormField label="Lieu" name="location">
          <UInput
            v-model="state.location"
            placeholder="Ville, salle…"
            icon="i-heroicons-map-pin"
            class="w-full"
          />
        </UFormField>

        <div class="grid gap-5 sm:grid-cols-2">
          <UFormField label="Début" name="debut" hint="Facultatif">
            <UInput v-model="state.debut" type="datetime-local" class="w-full" />
          </UFormField>
          <UFormField label="Fin" name="fin" hint="Facultatif">
            <UInput
              v-model="state.fin"
              type="datetime-local"
              :min="state.debut || undefined"
              class="w-full"
            />
          </UFormField>
        </div>
        <p class="text-sm text-muted">
          Pas encore de dates ? Vous pourrez les ajouter plus tard, dans la gestion de l'événement.
        </p>

        <UFormField
          label="Fuseau horaire"
          name="timezone"
          description="Celui du lieu de l'événement : toutes les heures y sont saisies et affichées."
          required
        >
          <TimezoneSelectMenu v-model="state.timezone" placeholder="Choisir un fuseau horaire" />
        </UFormField>

        <div class="flex justify-end gap-2">
          <UButton to="/dashboard" color="neutral" variant="ghost" label="Annuler" />
          <UButton
            type="submit"
            :loading="loading"
            label="Créer l'événement"
            icon="i-heroicons-check"
          />
        </div>
      </UForm>
    </UCard>
  </UContainer>
</template>

<script setup lang="ts">
import { z } from 'zod'

import { fuseauUtilisable } from '#core/shared/utils/fuseau-edition'
import { FIN_AVANT_DEBUT, finApresDebut, FUSEAU_PAR_DEFAUT } from '#shared/dates-evenement'

definePageMeta({ middleware: 'auth' })
useSeoMeta({ title: 'Nouvel événement — Flowvent' })

// Le plafond de la formule, dit avant la saisie et non après. Sans réponse, le formulaire s'ouvre :
// le serveur le vérifie de toute façon à l'envoi.
const { data: creation } = await useFetch<{ possible: boolean; message: string | null }>(
  '/api/events/creation'
)

const schema = z
  .object({
    name: z.string().trim().min(1, 'Le nom est requis').max(200),
    description: z.string().max(2000).optional(),
    location: z.string().max(200).optional(),
    debut: z.string().optional(),
    fin: z.string().optional(),
    timezone: z.string().min(1, 'Choisissez un fuseau horaire'),
  })
  .refine(finApresDebut, { message: FIN_AVANT_DEBUT, path: ['fin'] })

const state = reactive({
  name: '',
  description: '',
  location: '',
  debut: '',
  fin: '',
  timezone: FUSEAU_PAR_DEFAUT,
})

// Le fuseau du navigateur, le plus souvent celui de l'événement. Après le montage : le serveur ne
// le connaît pas.
onMounted(() => {
  const fuseau = fuseauUtilisable(Intl.DateTimeFormat().resolvedOptions().timeZone)
  if (fuseau) state.timezone = fuseau
})

const { execute: onSubmit, loading } = useApiAction<unknown, { event: { publicId: string } }>(
  '/api/events',
  {
    method: 'POST',
    body: () => ({
      name: state.name,
      description: state.description || undefined,
      location: state.location || undefined,
      debut: state.debut || null,
      fin: state.fin || null,
      timezone: state.timezone,
    }),
    successMessage: { title: 'Événement créé' },
    errorMessages: { default: "Impossible de créer l'événement" },
    redirectOnSuccess: (r) => `/events/${r.event.publicId}`,
  }
)
</script>
