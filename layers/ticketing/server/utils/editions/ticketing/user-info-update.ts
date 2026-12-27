import {
  comptesCorrigeables,
  identiteAEcrire,
  selectionTitulaire,
} from '#core/server/utils/compte-tiers'
import { getEmailHash } from '#server/utils/email-hash'
import {
  adresseAEcrire,
  comptesQuiRefusent,
} from '#ticketing/shared/utils/adresse-modifiable-au-guichet'

export interface UserInfoUpdate {
  firstName?: string | null
  lastName?: string | null
  email?: string | null
  phone?: string | null
}

/**
 * Reporte sur les comptes ce que le guichet a saisi en validant une entrée.
 *
 * Le compte est commun à tous les événements. Deux cas :
 *
 * - compte créé par un ajout à la main, jamais activé, et connu de ce seul événement : le guichet
 *   CORRIGE tout — c'est là qu'on s'aperçoit de la faute de frappe, la personne est devant vous ;
 * - tous les autres : il COMPLÈTE ce qui manque (prénom, nom, téléphone) et ne réécrit rien.
 *
 * ⚠️ Une adresse IDENTIQUE à celle enregistrée n'est pas un changement. L'écran pré-remplit ces
 * champs et les envoie à chaque validation : refuser sur leur seule présence bloquerait la file.
 *
 * @param editionId - L'événement dont on tient le guichet
 * @param userIds - Comptes à mettre à jour, déjà limités aux personnes de cet événement
 * @param userInfo - La saisie
 * @throws 409 si l'adresse est déjà prise, 403 si elle ne se modifie plus ici
 */
export async function updateUserInfo(
  editionId: number,
  userIds: number[],
  userInfo: UserInfoUpdate
) {
  if (!userInfo || Object.keys(userInfo).length === 0 || userIds.length === 0) return

  // Les comptes tels qu'ils sont AUJOURD'HUI : c'est la comparaison qui distingue une saisie d'un
  // renvoi des champs pré-remplis.
  const lus = await prisma.user.findMany({
    where: { id: { in: userIds } },
    select: { ...selectionTitulaire, email: true, prenom: true, nom: true, phone: true },
  })
  const corrigeables = await comptesCorrigeables(editionId, lus)
  const comptes = lus.map((c) => ({ ...c, corrigeable: corrigeables.has(c.id) }))

  if (comptesQuiRefusent(comptes, userInfo.email).length > 0) {
    throw createError({
      status: 403,
      message:
        "L'adresse de ce compte ne peut plus être modifiée ici. La personne peut la changer depuis son profil.",
    })
  }

  const nouvelleAdresse = adresseAEcrire(comptes, userInfo.email) ? userInfo.email!.trim() : null
  // L'unicité n'est vérifiée que si l'on écrit réellement : renvoyer sa propre adresse ne demande
  // rien.
  if (nouvelleAdresse) {
    const dejaPrise = await prisma.user.findFirst({
      where: { email: nouvelleAdresse, id: { notIn: userIds } },
    })
    if (dejaPrise) {
      throw createError({
        status: 409,
        message: `L'email ${nouvelleAdresse} est déjà utilisé par un autre utilisateur`,
      })
    }
  }

  for (const compte of comptes) {
    const data = {
      ...identiteAEcrire(
        compte,
        { prenom: userInfo.firstName, nom: userInfo.lastName, phone: userInfo.phone },
        compte.corrigeable
      ),
      // L'empreinte du gravatar suit l'adresse, comme dans `profile/update.put.ts`.
      ...(nouvelleAdresse
        ? { email: nouvelleAdresse, emailHash: getEmailHash(nouvelleAdresse) }
        : {}),
    }
    if (Object.keys(data).length) await prisma.user.update({ where: { id: compte.id }, data })
  }
}
