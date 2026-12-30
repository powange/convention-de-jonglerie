import { normaliserTexte } from '#core/shared/utils/recherche-texte'

/** Ce qu'il faut savoir d'un tarif pour reconnaître son double. */
export interface TarifComparable {
  id: number
  name: string
  /** Le nom chez HelloAsso, quand `name` porte déjà le nom personnalisé. */
  originalName?: string | null
  customName?: string | null
  price: number
  helloAssoTierId: number | null
}

export interface PaireDeTarifs<T extends TarifComparable = TarifComparable> {
  manuel: T
  importe: T
}

const nomsDe = (tarif: TarifComparable) =>
  [tarif.name, tarif.originalName, tarif.customName]
    .map((nom) => normaliserTexte(nom).replace(/\s+/g, ' '))
    .filter(Boolean)

/**
 * Les tarifs saisis à la main qui portent le nom d'un tarif importé de HelloAsso.
 *
 * C'est une PROPOSITION : le nom ne prouve pas que ce sont les mêmes, l'organisateur tranche.
 * Quand plusieurs tarifs importés portent ce nom, le prix départage ; s'il n'y suffit pas, rien
 * n'est proposé plutôt qu'un choix au hasard.
 */
export function tarifsARattacher<T extends TarifComparable>(tarifs: T[]): PaireDeTarifs<T>[] {
  const importes = tarifs.filter((tarif) => tarif.helloAssoTierId !== null)
  return tarifs
    .filter((tarif) => tarif.helloAssoTierId === null)
    .flatMap((manuel) => {
      const noms = nomsDe(manuel)
      const homonymes = importes.filter((importe) =>
        nomsDe(importe).some((nom) => noms.includes(nom))
      )
      const candidats =
        homonymes.length > 1 ? homonymes.filter((t) => t.price === manuel.price) : homonymes
      return candidats.length === 1 ? [{ manuel, importe: candidats[0]! }] : []
    })
}
