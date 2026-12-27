import { EventEmitter } from 'node:events'
import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PassThrough } from 'node:stream'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * La création d'une sauvegarde et la tâche de nuit, sur un vrai dossier : seuls `mysqldump`, `tar`
 * et `du` sont doublés.
 */
const doubles = vi.hoisted(() => ({
  spawn: vi.fn(),
  execFile: vi.fn(),
  dossier: '',
  restauration: false,
  libres: 10 * 1024 ** 3,
  notifier: vi.fn(),
}))

vi.mock('child_process', async (original) => {
  const vrai = await original<typeof import('child_process')>()
  const mod = { ...vrai, spawn: doubles.spawn, execFile: doubles.execFile }
  return { ...mod, default: mod }
})
vi.mock('fs/promises', async (original) => {
  const vrai = await original<typeof import('fs/promises')>()
  const mod = { ...vrai, statfs: async () => ({ bavail: doubles.libres, bsize: 1 }) }
  return { ...mod, default: mod }
})
vi.mock('../../../../../../layers/backup/server/utils/backup-files', () => ({
  backupsDir: () => doubles.dossier,
}))
vi.mock('../../../../../../layers/backup/server/utils/backup-restore-job', () => ({
  restaurationEnCours: () => doubles.restauration,
}))
vi.mock('#server/utils/notification-service', () => ({
  NotificationService: { create: doubles.notifier },
  safeNotify: (f: () => Promise<unknown>) => f().catch(() => null),
}))

const { creerSauvegarde } =
  await import('../../../../../../layers/backup/server/utils/backup-creation')
const prismaMock = (globalThis as any).prisma

const AUTO = (jour: number) =>
  `sauvegarde-test-auto-2026-12-${String(jour).padStart(2, '0')}T02-45-00-000Z.tar.gz`
const MANUELLE = 'sauvegarde-test-backup-2020-01-01T00-00-00-000Z.tar.gz'

let codeDump = 0
let codeTar = 0

async function lancerTache() {
  ;(globalThis as any).defineTask = (tache: unknown) => tache
  const { default: tache } =
    await import('../../../../../../layers/backup/server/tasks/sauvegarde-automatique')
  return (tache as any).run({})
}

beforeEach(async () => {
  doubles.dossier = await mkdtemp(join(tmpdir(), 'sauvegardes-'))
  doubles.restauration = false
  doubles.libres = 10 * 1024 ** 3
  doubles.notifier.mockReset().mockResolvedValue({})
  codeDump = 0
  codeTar = 0
  vi.stubEnv('DATABASE_URL', `mysql://u:${encodeURIComponent('p@ss#1')}@db:3306/b`)
  vi.stubEnv('SAUVEGARDES_AUTO_CONSERVEES', '')
  prismaMock.$queryRaw = vi.fn().mockResolvedValue([{ octets: 1000n }])
  prismaMock.user.findMany.mockResolvedValue([{ id: 1 }, { id: 2 }])
  doubles.spawn.mockReset().mockImplementation(() => {
    const p = new EventEmitter() as any
    p.stdout = new PassThrough()
    p.stderr = new PassThrough()
    p.stdout.end('-- dump')
    p.stdout.on('end', () => setImmediate(() => p.emit('close', codeDump)))
    return p
  })
  doubles.execFile.mockReset().mockImplementation((commande: string, args: string[], ...reste) => {
    const rappel = reste.at(-1)
    if (commande === 'du') return rappel(null, { stdout: '4\t/uploads', stderr: '' })
    // Même en échec, `tar` a pu commencer à écrire.
    void writeFile(args[1]!, 'archive').then(() =>
      codeTar
        ? rappel(Object.assign(new Error('tar'), { code: codeTar }))
        : rappel(null, { stdout: '', stderr: '' })
    )
  })
})

afterEach(async () => {
  vi.unstubAllEnvs()
  await rm(doubles.dossier, { recursive: true, force: true })
})

describe('creerSauvegarde', () => {
  it('ne laisse que l’archive terminée, et passe le mot de passe en clair à mysqldump', async () => {
    const { filename } = await creerSauvegarde({ automatique: false })

    expect(filename).toMatch(/-backup-/)
    expect(await readdir(doubles.dossier)).toEqual([filename])
    expect(doubles.spawn.mock.calls[0]![2].env.MYSQL_PWD).toBe('p@ss#1')
  })

  it.each([
    ['le dump', () => (codeDump = 2)],
    ['l’archive', () => (codeTar = 2)],
  ])('ne laisse aucun fichier derrière elle quand %s échoue', async (_nom, casser) => {
    casser()
    await expect(creerSauvegarde({ automatique: false })).rejects.toThrow()
    expect(await readdir(doubles.dossier)).toEqual([])
  })

  it('accepte un fichier déposé modifié pendant l’archivage (code 1 de tar)', async () => {
    codeTar = 1
    const { filename } = await creerSauvegarde({ automatique: false })
    expect(await readdir(doubles.dossier)).toEqual([filename])
  })

  it('refuse avant de rien écrire quand le disque est presque plein', async () => {
    doubles.libres = 100 * 1024 ** 2
    await expect(creerSauvegarde({ automatique: false })).rejects.toMatchObject({ statut: 507 })
    expect(doubles.spawn).not.toHaveBeenCalled()
  })

  it('refuse pendant une restauration', async () => {
    doubles.restauration = true
    await expect(creerSauvegarde({ automatique: false })).rejects.toMatchObject({ statut: 409 })
  })

  it('efface le dossier de travail laissé par un serveur arrêté en pleine sauvegarde', async () => {
    await mkdir(join(doubles.dossier, 'en-cours-abc'))
    const { filename } = await creerSauvegarde({ automatique: false })
    expect(await readdir(doubles.dossier)).toEqual([filename])
  })

  it('deux demandes simultanées ne lancent qu’un dump', async () => {
    const [a, b] = await Promise.all([
      creerSauvegarde({ automatique: false }),
      creerSauvegarde({ automatique: false }),
    ])
    expect(a).toBe(b)
    expect(doubles.spawn).toHaveBeenCalledTimes(1)
  })
})

describe('la tâche de nuit', () => {
  const poser = (...noms: string[]) =>
    Promise.all(noms.map((n) => writeFile(join(doubles.dossier, n), 'x')))

  it('après une réussite, garde le nombre demandé et ne touche pas aux manuelles', async () => {
    vi.stubEnv('SAUVEGARDES_AUTO_CONSERVEES', '2')
    await poser(AUTO(1), AUTO(2), AUTO(3), MANUELLE)

    const { result } = await lancerTache()

    const restantes = await readdir(doubles.dossier)
    expect(restantes.sort()).toEqual([AUTO(3), MANUELLE, result.filename].sort())
    expect(doubles.notifier).not.toHaveBeenCalled()
  })

  it('après un échec, n’efface rien et prévient chaque administrateur sans détail technique', async () => {
    vi.stubEnv('SAUVEGARDES_AUTO_CONSERVEES', '1')
    await poser(AUTO(1), AUTO(2))
    codeDump = 2

    await expect(lancerTache()).rejects.toThrow(/mysqldump/)

    expect((await readdir(doubles.dossier)).sort()).toEqual([AUTO(1), AUTO(2)])
    expect(doubles.notifier.mock.calls.map(([n]) => n.userId)).toEqual([1, 2])
    expect(doubles.notifier.mock.calls[0]![0].messageText).not.toContain('mysqldump')
  })

  it('dit au moins la place qui manque quand c’est la raison', async () => {
    doubles.libres = 0
    await expect(lancerTache()).rejects.toThrow()
    expect(doubles.notifier.mock.calls[0]![0].messageText).toContain('Espace disque insuffisant')
  })

  it('« 0 » l’éteint', async () => {
    vi.stubEnv('SAUVEGARDES_AUTO_CONSERVEES', '0')
    await lancerTache()
    expect(doubles.spawn).not.toHaveBeenCalled()
  })
})
