<template>
  <header class="sticky top-0 z-10 border-b border-default bg-default/75 backdrop-blur">
    <UContainer class="flex h-16 items-center justify-between gap-4">
      <!-- Dans l'application installée d'un événement, son icône ouvre le menu de ses sections. -->
      <EvenementMenuApplication v-if="applicationEvenement" :reference="applicationEvenement" />
      <!-- Le logo mène à l'accueil, connecté ou non (le tableau de bord a son bouton). -->
      <NuxtLink v-else to="/" class="flex items-center gap-2">
        <AppLogo class="h-8 w-auto text-highlighted" />
        <span class="flex flex-col leading-tight">
          <span class="text-lg font-semibold">Flow<span style="color: #ff6a00">vent</span></span>
          <span class="text-[11px] text-muted max-sm:hidden">Le flow de vos événements</span>
        </span>
      </NuxtLink>

      <nav class="flex items-center gap-2">
        <template v-if="loggedIn">
          <UButton
            v-if="!applicationEvenement"
            to="/dashboard"
            variant="ghost"
            color="neutral"
            icon="i-heroicons-squares-2x2"
            label="Tableau de bord"
            class="max-sm:hidden"
          />
          <UButton
            v-if="!applicationEvenement"
            to="/pricing"
            variant="ghost"
            color="neutral"
            icon="i-heroicons-credit-card"
            label="Tarifs"
            class="max-sm:hidden"
          />
          <!-- Même place et mêmes boutons que dans la barre de la gestion : juste avant le compte. -->
          <AppNotifications />
          <UColorModeButton />
          <AppUserMenu />
        </template>
        <template v-else>
          <!-- Un seul bouton pour entrer : « Connexion » et « Créer un compte » menaient à la même
               page (`/login` demande l'adresse, puis connecte ou crée le compte), et les deux ensemble
               débordaient de l'écran d'un téléphone. « Tarifs » y est caché : l'accueil y renvoie. -->
          <UButton
            v-if="!applicationEvenement"
            to="/pricing"
            variant="ghost"
            color="neutral"
            label="Tarifs"
            class="max-sm:hidden"
          />
          <UColorModeButton />
          <UButton
            :to="connexion"
            color="primary"
            icon="i-heroicons-arrow-right-end-on-rectangle"
            label="Connexion"
          />
        </template>
      </nav>
    </UContainer>
  </header>
</template>

<script setup lang="ts">
const { loggedIn } = useUserSession()
const applicationEvenement = useApplicationEvenement()
const accueil = computed(() =>
  applicationEvenement.value ? `/events/${applicationEvenement.value}/app` : '/'
)
// Dans l'application d'un événement, la connexion y ramène.
const connexion = computed(() =>
  applicationEvenement.value ? `/login?returnTo=${encodeURIComponent(accueil.value)}` : '/login'
)
</script>
