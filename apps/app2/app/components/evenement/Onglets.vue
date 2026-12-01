<template>
  <!-- Les sections publiques de l'événement, comme les onglets d'une édition d'app1. Rien à
       afficher s'il n'y a que la page d'informations. Dans l'application installée de
       l'événement, elles sont dans le menu latéral de l'en-tête (`EvenementMenuApplication`). -->
  <UNavigationMenu
    v-if="items.length > 1 && !applicationEvenement"
    :items="items"
    orientation="horizontal"
    highlight
    class="-mx-1 overflow-x-auto border-b border-default"
    :ui="{ list: 'min-w-max', link: 'whitespace-nowrap' }"
    aria-label="Sections de l'événement"
  />
</template>

<script setup lang="ts">
/**
 * Les onglets publics d'un événement Flowvent (`sectionsEvenement`). Les drapeaux viennent de qui
 * affiche les onglets (API publique sur la page de l'événement, store de l'édition sur les pages
 * des layers).
 */
import type { NavigationMenuItem } from '@nuxt/ui'

const props = defineProps<{
  publicId: string
  programme?: boolean
  carte?: boolean
  faq?: boolean
  benevoles?: boolean
}>()

const applicationEvenement = useApplicationEvenement()

const items = computed<NavigationMenuItem[]>(() => sectionsEvenement(props.publicId, props))
</script>
