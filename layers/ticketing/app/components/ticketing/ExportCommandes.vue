<template>
  <UDropdownMenu :items="choix" :disabled="disabled || enCours">
    <UButton
      icon="i-heroicons-arrow-down-tray"
      color="neutral"
      variant="soft"
      size="lg"
      trailing-icon="i-heroicons-chevron-down"
      :loading="enCours"
      :disabled="disabled"
      :label="$t('common.export')"
    />
  </UDropdownMenu>
</template>

<script setup lang="ts">
import { useEditionStore } from '~/stores/editions'

import {
  tableauDesCommandes,
  tableauDesParticipants,
  toutesLesCommandes,
} from '../../utils/ticketing/export-commandes'

import { exporterTableauEnPdf } from '#core/app/utils/export-pdf-tableau'
import { telechargerFichier } from '#core/app/utils/telechargement'
import { nomDeFichierCsv, versCsv } from '#core/shared/utils/csv'
import { texteImprimable } from '#core/shared/utils/texte-imprimable'

/** Exporte la sélection en cours, toutes pages comprises : par commande ou par participant. */
const props = defineProps<{
  editionId: number
  /** La recherche et les filtres posés à l'écran. */
  criteres: Parameters<typeof toutesLesCommandes>[1]
  disabled?: boolean
}>()

type Contenu = 'orders' | 'participants'

const { t } = useI18n()
const toast = useToast()
const { formatDateTime } = useDateFormat()
const editionStore = useEditionStore()
const enCours = ref(false)
const edition = computed(() => editionStore.getEditionById(props.editionId))

/** À l'heure de l'événement, comme sur place. */
const formater = (valeur: string | Date) =>
  formatDateTime(new Date(valeur).toISOString(), edition.value?.timezone)

const entree = (contenu: Contenu, pdf: boolean) => ({
  label: t(`ticketing.orders.export.${contenu}_${pdf ? 'pdf' : 'csv'}`),
  icon: pdf ? 'i-heroicons-document-arrow-down' : 'i-heroicons-table-cells',
  onSelect: () => exporter(contenu, pdf),
})
const choix = computed(() => [
  [entree('orders', false), entree('orders', true)],
  [entree('participants', false), entree('participants', true)],
])

async function exporter(contenu: Contenu, pdf: boolean) {
  if (enCours.value) return
  enCours.value = true
  try {
    const commandes = await toutesLesCommandes(props.editionId, props.criteres)
    const composer = contenu === 'orders' ? tableauDesCommandes : tableauDesParticipants
    const { entetes, lignes } = composer(commandes, { date: formater, t }, pdf)
    if (lignes.length === 0) {
      toast.add({ title: t('ticketing.orders.export.empty'), color: 'warning' })
      return
    }

    const nom = `${contenu === 'orders' ? 'commandes' : 'participants'}-edition-${props.editionId}`
    if (pdf) {
      await exporterTableauEnPdf({
        nomFichier: nom,
        titre: texteImprimable(
          t(contenu === 'orders' ? 'gestion.ticketing.orders_title' : 'common.participants')
        ),
        sousTitre: texteImprimable(
          [edition.value?.convention?.name, edition.value?.name].filter(Boolean).join(' - ')
        ),
        mention: texteImprimable(
          `${formater(new Date())} - ${t('ticketing.orders.export.count', lignes.length)}`
        ),
        entetes: entetes.map((entete) => texteImprimable(entete)),
        lignes: lignes.map((ligne) => ligne.map((valeur) => texteImprimable(valeur))),
      })
    } else {
      telechargerFichier(nomDeFichierCsv(nom), versCsv(entetes, lignes), 'text/csv;charset=utf-8')
    }
    toast.add({ title: t('common.export_success'), color: 'success' })
  } catch (erreur: unknown) {
    console.error("Échec de l'export des commandes :", erreur)
    toast.add({ title: t('ticketing.orders.export.error'), color: 'error' })
  } finally {
    enCours.value = false
  }
}
</script>
