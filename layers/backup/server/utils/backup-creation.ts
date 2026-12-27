import { execFile, spawn } from 'child_process'
import { createWriteStream } from 'fs'
import { mkdir, mkdtemp, readdir, rename, rm, stat, statfs, unlink } from 'fs/promises'
import path from 'path'
import { pipeline } from 'stream/promises'
import { promisify } from 'util'

import { aPurger, nomArchive, octetsNecessaires } from './backup-automatique'
import { connexionMysql, type ConnexionMysql } from './backup-connexion'
import { backupsDir } from './backup-files'
import { restaurationEnCours } from './backup-restore-job'

import { createLogger } from '#core/server/utils/logger'
import { synchronisationUnique } from '#server/utils/synchronisation-unique'

const journal = createLogger('SAUVEGARDE')
const execFileAsync = promisify(execFile)

/** Un refus que l'administrateur doit pouvoir lire, avec le statut HTTP qui lui correspond. */
export class SauvegardeRefusee extends Error {
  constructor(
    readonly statut: 409 | 507,
    message: string
  ) {
    super(message)
    this.name = 'SauvegardeRefusee'
  }
}

export interface SauvegardeCreee {
  filename: string
  path: string
  size: number
  includesUploads: boolean
}

/** Dossier de travail d'une sauvegarde en cours ; la liste ne lit que les fichiers à la racine. */
const PREFIXE_TRAVAIL = 'en-cours-'

const enMo = (octets: number) => `${Math.ceil(octets / 1024 / 1024)} Mo`

/**
 * ⚠️ UNE SEULE SAUVEGARDE À LA FOIS — constat O1 : deux clics lançaient deux mysqldump. Le second
 * appel reçoit le RÉSULTAT du premier plutôt qu'un refus. La clé est commune au bouton et à la
 * tâche de nuit : il n'y a qu'une base par processus.
 */
export function creerSauvegarde(options: { automatique: boolean }): Promise<SauvegardeCreee> {
  return synchronisationUnique('sauvegarde', () => produireSauvegarde(options.automatique))
}

async function produireSauvegarde(automatique: boolean): Promise<SauvegardeCreee> {
  // Pendant une restauration, la base est à moitié écrite : la copier donnerait une archive
  // d'apparence saine et inutilisable.
  if (restaurationEnCours()) {
    throw new SauvegardeRefusee(409, 'Une restauration est en cours : sauvegarde impossible.')
  }

  const databaseUrl = process.env.DATABASE_URL
  if (!databaseUrl) throw new Error('Configuration de base de données manquante')
  const connexion = connexionMysql(databaseUrl)

  const config = useRuntimeConfig()
  const montageUploads = config.fileStorage?.mount || '/uploads'
  // Le site d'origine en tête du nom (`runtimeConfig.sauvegarde.prefixe`, fixé par chaque app).
  const prefixe = (config.sauvegarde as { prefixe?: string } | undefined)?.prefixe || 'sauvegarde'
  const archive = nomArchive({
    prefixe,
    environnement: process.env.NODE_ENV || 'development',
    automatique,
    date: new Date(),
  })

  const dossier = backupsDir()
  await mkdir(dossier, { recursive: true })
  await effacerTravauxAbandonnes(dossier)

  const uploads = path.isAbsolute(montageUploads)
    ? montageUploads
    : path.join(process.cwd(), montageUploads)
  const avecUploads = await stat(uploads).then(
    () => true,
    () => false
  )
  if (!avecUploads) journal.info("aucun dossier d'uploads trouvé, sauvegarde SQL uniquement")

  await exigerEspaceDisque(dossier, connexion.base, avecUploads ? uploads : null)

  /*
   * Dump et archive se font dans un dossier de travail, et l'archive ne rejoint la liste qu'une
   * fois COMPLÈTE. Un fichier tronqué à côté des vraies sauvegardes serait pris pour l'une d'elles,
   * et la purge de nuit le compterait parmi celles à garder.
   */
  const travail = await mkdtemp(path.join(dossier, PREFIXE_TRAVAIL))
  try {
    const nomSql = archive.replace(/\.tar\.gz$/, '.sql')
    await ecrireDump(connexion, path.join(travail, nomSql))

    const enCours = path.join(travail, archive)
    const args = ['-czf', enCours, '-C', travail, nomSql]
    if (avecUploads) {
      // Les chemins absolus sont archivés depuis la racine : la restauration les y cherche.
      args.push(
        '-C',
        path.isAbsolute(montageUploads) ? '/' : process.cwd(),
        montageUploads.replace(/^\//, '')
      )
    }
    await archiver(args)

    const definitif = path.join(dossier, archive)
    await rename(enCours, definitif)
    const { size } = await stat(definitif)
    journal.info('archive de sauvegarde créée', { fichier: archive })
    return { filename: archive, path: definitif, size, includesUploads: avecUploads }
  } finally {
    await rm(travail, { recursive: true, force: true }).catch(() => {})
  }
}

/** Le serveur arrêté en pleine sauvegarde laisse son dossier de travail : il occupe le disque. */
async function effacerTravauxAbandonnes(dossier: string) {
  for (const entree of await readdir(dossier, { withFileTypes: true })) {
    if (entree.isDirectory() && entree.name.startsWith(PREFIXE_TRAVAIL)) {
      await rm(path.join(dossier, entree.name), { recursive: true, force: true })
    }
  }
}

async function exigerEspaceDisque(dossier: string, base: string, uploads: string | null) {
  const [ligne] = await prisma.$queryRaw<{ octets: unknown }[]>`
    SELECT COALESCE(SUM(DATA_LENGTH), 0) AS octets
    FROM information_schema.TABLES WHERE TABLE_SCHEMA = ${base}`
  let fichiers = 0
  if (uploads) {
    const { stdout } = await execFileAsync('du', ['-sk', uploads])
    fichiers = Number.parseInt(stdout, 10) * 1024
  }

  const necessaires = octetsNecessaires({ base: Number(ligne?.octets ?? 0), fichiers })
  const disque = await statfs(dossier)
  const libres = disque.bavail * disque.bsize
  if (libres < necessaires) {
    throw new SauvegardeRefusee(
      507,
      `Espace disque insuffisant : ${enMo(libres)} libres, ${enMo(necessaires)} nécessaires.`
    )
  }
}

/**
 * ⚠️ LE DUMP VA SUR LE DISQUE EN FLUX, et ne passe pas par la mémoire — constat O1. `execFile`
 * capturait toute la sortie dans un tampon de 50 Mo, au-delà duquel la sauvegarde échouait net.
 *
 * Les arguments restent un tableau (aucune injection de shell possible) et `MYSQL_PWD` garde le mot
 * de passe hors de la liste des processus.
 */
async function ecrireDump(connexion: ConnexionMysql, sqlPath: string) {
  const dump = spawn(
    'mysqldump',
    [
      `-h${connexion.hote}`,
      `-P${connexion.port}`,
      `-u${connexion.utilisateur}`,
      '--single-transaction',
      '--add-drop-table',
      '--quick',
      '--extended-insert',
      '--no-tablespaces',
      connexion.base,
    ],
    { env: { ...process.env, MYSQL_PWD: connexion.motDePasse } }
  )

  // La sortie d'erreur est LUE (un tuyau plein bloquerait mysqldump sans fin) et BORNÉE.
  let erreurDump = ''
  dump.stderr.setEncoding('utf8')
  dump.stderr.on('data', (morceau: string) => {
    if (erreurDump.length < 4096) erreurDump += morceau
  })

  const sortieDump = new Promise<void>((resolve, reject) => {
    dump.on('error', reject)
    dump.on('close', (code) => {
      if (code === 0) resolve()
      else reject(new Error(`mysqldump a terminé avec le code ${code} : ${erreurDump.trim()}`))
    })
  })

  // Les deux ensemble : si l'écriture échoue, on n'attend pas la fin du dump pour le savoir.
  await Promise.all([pipeline(dump.stdout, createWriteStream(sqlPath)), sortieDump])
}

async function archiver(args: string[]) {
  try {
    await execFileAsync('tar', args, { maxBuffer: 1024 * 1024 * 10 })
  } catch (erreur) {
    /*
     * Code 1 de GNU tar : « un fichier a changé pendant la lecture ». L'archive est complète, à ce
     * fichier près. Quelqu'un qui dépose une photo pendant la nuit ne doit pas annuler la
     * sauvegarde. Une vraie erreur (disque plein, lecture impossible) rend 2.
     */
    if ((erreur as { code?: unknown }).code !== 1) throw erreur
    journal.warn("un fichier déposé a changé pendant l'archivage")
  }
}

/** Efface les plus anciennes sauvegardes AUTOMATIQUES. À n'appeler qu'après une réussite. */
export async function purgerSauvegardesAutomatiques(conservees: number): Promise<string[]> {
  const dossier = backupsDir()
  const anciennes = aPurger(await readdir(dossier), conservees)
  for (const fichier of anciennes) await unlink(path.join(dossier, fichier))
  return anciennes
}
