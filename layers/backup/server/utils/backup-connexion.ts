/** De quoi appeler `mysqldump` et `mysql`, lu dans une `DATABASE_URL`. */
export interface ConnexionMysql {
  hote: string
  port: string
  utilisateur: string
  motDePasse: string
  base: string
}

/**
 * `new URL()` rend l'identifiant et le mot de passe ENCODÉS (« p@ss » → « p%40ss »), et les
 * `entrypoint.sh` encodent bien ce qu'ils y mettent. Transmis tels quels aux outils MySQL, qui
 * n'attendent pas une URL, ils étaient refusés dès que le mot de passe portait une ponctuation.
 */
function decoder(valeur: string): string {
  try {
    return decodeURIComponent(valeur)
  } catch {
    // Un « % » écrit à la main sans encodage (un `.env` de développement) : la valeur est brute.
    return valeur
  }
}

export function connexionMysql(databaseUrl: string): ConnexionMysql {
  const url = new URL(databaseUrl)
  return {
    hote: url.hostname,
    port: url.port || '3306',
    utilisateur: decoder(url.username),
    motDePasse: decoder(url.password),
    base: decoder(url.pathname.slice(1)),
  }
}
