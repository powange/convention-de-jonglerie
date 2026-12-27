#!/usr/bin/env bash
# Un Flowvent jetable : l'image de production et une base MySQL vide, pour le parcours de bout en bout
# (`playwright.flowvent.config.ts`). Rien n'est partagé avec le développement : conteneurs, réseau et
# base lui sont propres, et la base vit en mémoire.
#
#   docker build -f apps/app2/Dockerfile --target runtime -t flowvent-parcours .   # depuis la racine
#   apps/app1/scripts/flowvent-jetable.sh demarrer flowvent-parcours
#   (cd apps/app1 && npm run test:flowvent)
#   apps/app1/scripts/flowvent-jetable.sh arreter
set -euo pipefail

PREFIXE=flowvent-parcours
PORT="${FLOWVENT_PORT:-3399}"

arreter() {
  docker rm -fv "$PREFIXE-app" "$PREFIXE-db" >/dev/null 2>&1 || true
  docker network rm "$PREFIXE-reseau" >/dev/null 2>&1 || true
}

# attendre <secondes> <libellé> <commande…>
attendre() {
  local limite=$((SECONDS + $1)) libelle=$2
  shift 2
  until "$@" >/dev/null 2>&1; do
    if [ $SECONDS -ge "$limite" ]; then
      echo "::error::$libelle : pas de réponse dans le délai imparti"
      docker logs --tail 60 "$PREFIXE-app" 2>&1 || true
      return 1
    fi
    sleep 1
  done
}

demarrer() {
  local image=${1:?image manquante}
  arreter
  docker network create "$PREFIXE-reseau" >/dev/null
  docker run -d --name "$PREFIXE-db" --network "$PREFIXE-reseau" --tmpfs /var/lib/mysql \
    -e MYSQL_ROOT_PASSWORD=parcours -e MYSQL_DATABASE=flowvent \
    -e MYSQL_USER=flowvent -e MYSQL_PASSWORD=parcours mysql:8.0 >/dev/null
  attendre 90 "La base" docker exec "$PREFIXE-db" \
    mysql -h127.0.0.1 -uflowvent -pparcours flowvent -e 'select 1'

  # SEND_EMAILS absent : les courriels s'écrivent dans le journal, où le parcours lit le code et le
  # lien d'invitation. E2E_TEST relève les limites de tentatives.
  docker run -d --name "$PREFIXE-app" --network "$PREFIXE-reseau" -p "127.0.0.1:$PORT:3000" \
    -e MYSQL_USER=flowvent -e MYSQL_PASSWORD=parcours -e MYSQL_DATABASE=flowvent \
    -e DATABASE_HOST="$PREFIXE-db" -e E2E_TEST=true \
    -e NUXT_SESSION_PASSWORD=secret-jetable-du-parcours-de-bout-en-bout \
    -e NUXT_PUBLIC_SITE_URL="http://localhost:$PORT" "$image" >/dev/null
  # Le premier démarrage applique toutes les migrations.
  attendre 180 "Flowvent" curl -sf "http://localhost:$PORT/login"
  echo "Flowvent répond sur http://localhost:$PORT"
}

case "${1:-}" in
  demarrer) demarrer "${2:-}" ;;
  arreter) arreter ;;
  *)
    echo "Usage : $0 demarrer <image> | arreter" >&2
    exit 2
    ;;
esac
