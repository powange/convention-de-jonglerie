import { describe, expect, it } from 'vitest'

import {
  aPurger,
  CONSERVEES_PAR_DEFAUT,
  estAutomatique,
  MARGE_DISQUE_OCTETS,
  nomArchive,
  nombreAConserver,
  octetsNecessaires,
} from '../../../../../layers/backup/server/utils/backup-automatique'
import { connexionMysql } from '../../../../../layers/backup/server/utils/backup-connexion'

const nom = (jour: number, automatique = true) =>
  nomArchive({
    prefixe: 'flowvent',
    environnement: 'production',
    automatique,
    date: new Date(Date.UTC(2026, 11, jour, 3, 45)),
  })

describe('la purge des sauvegardes automatiques', () => {
  it('garde les plus récentes, quel que soit l’ordre de lecture du dossier', () => {
    const fichiers = [nom(3), nom(9), nom(1), nom(7), nom(5)]
    expect(aPurger(fichiers, 3)).toEqual([nom(3), nom(1)])
  })

  it('n’efface JAMAIS une sauvegarde manuelle, importée ou renommée', () => {
    const intouchables = [
      nom(1, false),
      'juggling-convention-production-backup-2020-01-01T00-00-00-000Z.tar.gz',
      `uploaded-2020-01-01T00-00-00-000Z-${nom(1)}`,
      `copie de ${nom(1)}`,
      `${nom(1)}.bak`,
      'avant-migration.sql',
      'restore-state.json',
      '.gitkeep',
    ]
    expect(intouchables.filter(estAutomatique)).toEqual([])
    expect(aPurger([...intouchables, nom(2), nom(3)], 1)).toEqual([nom(2)])
  })

  it('n’efface rien tant que le compte n’est pas dépassé, ni quand la tâche est éteinte', () => {
    expect(aPurger([nom(1), nom(2)], 2)).toEqual([])
    expect(aPurger([nom(1), nom(2)], 0)).toEqual([])
  })

  it('une valeur illisible rend le défaut, seul « 0 » éteint', () => {
    expect([undefined, '', ' ', 'sept', '-1', '2.5'].map(nombreAConserver)).toEqual(
      Array(6).fill(CONSERVEES_PAR_DEFAUT)
    )
    expect(nombreAConserver('0')).toBe(0)
    expect(nombreAConserver(' 14 ')).toBe(14)
  })

  it('la place demandée compte le dump, l’archive et la marge', () => {
    expect(octetsNecessaires({ base: 10, fichiers: 5 })).toBe(25 + MARGE_DISQUE_OCTETS)
  })
})

describe('la connexion transmise aux outils MySQL', () => {
  it('décode un mot de passe ponctué, encodé dans l’URL par l’entrypoint', () => {
    const motDePasse = 'p@ss#/:%é 1'
    const url = `mysql://${encodeURIComponent('u@x')}:${encodeURIComponent(motDePasse)}@db:3307/ma_base`
    expect(connexionMysql(url)).toEqual({
      hote: 'db',
      port: '3307',
      utilisateur: 'u@x',
      motDePasse,
      base: 'ma_base',
    })
  })

  it('laisse intact un mot de passe simple, ou un « % » écrit sans encodage', () => {
    expect(connexionMysql('mysql://u:simple@db/b')).toMatchObject({
      motDePasse: 'simple',
      port: '3306',
    })
    expect(connexionMysql('mysql://u:50%@db/b').motDePasse).toBe('50%')
  })
})
