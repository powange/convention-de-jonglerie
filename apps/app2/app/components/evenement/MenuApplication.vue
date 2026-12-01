<template>
  <!-- Le bouton du menu est l'icône de l'événement — celle de son application sur le téléphone —,
       ou une icône de menu quand l'événement n'en a pas. Il remplace le logo de Flowvent : le
       nom de l'événement est déjà celui de l'application. -->
  <UDrawer v-model:open="ouvert" direction="left" :ui="{ content: 'w-72 max-w-[85vw]' }">
    <UButton
      color="neutral"
      variant="ghost"
      class="-ml-2 p-1"
      :aria-label="`Menu de ${evenement?.name ?? 'l’événement'}`"
    >
      <img
        v-if="evenement?.icone"
        :src="evenement.icone"
        alt=""
        class="size-9 rounded-lg object-cover"
      />
      <UIcon v-else name="i-heroicons-bars-3" class="size-7" />
    </UButton>

    <template #body>
      <div class="space-y-4">
        <div v-if="evenement" class="flex items-center gap-3 px-2">
          <img
            v-if="evenement.icone"
            :src="evenement.icone"
            alt=""
            class="size-10 shrink-0 rounded-lg object-cover"
          />
          <p class="font-semibold text-highlighted">{{ evenement.name }}</p>
        </div>
        <!-- Des entrées à la taille du doigt : le menu ne vit que dans l'application installée,
             donc d'abord sur un téléphone (par défaut : texte de 14 px, icône de 20 px). -->
        <UNavigationMenu
          :items="items"
          orientation="vertical"
          aria-label="Sections de l'événement"
          :ui="{ link: 'gap-3 py-3 text-lg', linkLeadingIcon: 'size-6' }"
        />
      </div>
    </template>
  </UDrawer>
</template>

<script setup lang="ts">
/**
 * Le menu latéral de l'application INSTALLÉE d'un événement, posé par `AppHeader` à la place du
 * logo de Flowvent : les sections publiées de l'événement (les onglets du navigateur, qui y sont
 * cachés) et, pour qui a accès à sa gestion, « Gérer l'événement ».
 *
 * Il lit lui-même l'API publique de l'événement plutôt que de dépendre de la page affichée : il est
 * ainsi le même sur toutes les pages de l'application (informations, programme, carte, bénévoles,
 * connexion…). Rendu dans le navigateur seulement (la marque de l'application n'existe qu'après
 * le montage), d'où `server: false`.
 */
import type { NavigationMenuItem } from '@nuxt/ui'

const props = defineProps<{ reference: string }>()

interface MenuEvenement {
  evenement: { publicId: string; name: string; icone: string | null }
  programme: boolean
  carte: boolean
  faq: boolean
  benevoles: unknown
  droits: unknown
}

// Clé propre : la page d'informations lit la même adresse avec d'autres options.
const { data } = useFetch<MenuEvenement>(() => `/api/events/${props.reference}/public`, {
  key: `menu-application-${props.reference}`,
  server: false,
  lazy: true,
})

const evenement = computed(() => data.value?.evenement ?? null)

// Le tiroir se referme dès qu'on choisit une entrée — y compris la page déjà affichée, que la
// route ne voit pas changer.
const ouvert = ref(false)
const fermer = () => {
  ouvert.value = false
}

const items = computed<NavigationMenuItem[][]>(() => {
  const d = data.value
  // Avant la réponse (ou sans accès), au moins le retour à l'événement.
  const sections: NavigationMenuItem[] = d
    ? sectionsEvenement(d.evenement.publicId, {
        programme: d.programme,
        carte: d.carte,
        faq: d.faq,
        benevoles: !!d.benevoles,
      })
    : sectionsEvenement(props.reference, {})
  const gestion: NavigationMenuItem[] = d?.droits
    ? [
        {
          label: "Gérer l'événement",
          icon: 'i-heroicons-squares-2x2',
          to: `/events/${d.evenement.publicId}/gestion`,
        },
      ]
    : []
  return [sections, gestion]
    .filter((groupe) => groupe.length)
    .map((groupe) => groupe.map((item) => ({ ...item, onSelect: fermer })))
})
</script>
