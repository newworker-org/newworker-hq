#!/usr/bin/env bash
# A local PostgreSQL 16 without Docker.
#
#   scripts/db-local.sh start    start the server (first time: create it) and the database "hq"
#   scripts/db-local.sh stop     stop the server
#   scripts/db-local.sh reset    drop the database "hq" and create it empty
#   scripts/db-local.sh status   say where the data is and whether the server answers
#
# After start or reset:  pnpm db:migrate && pnpm db:seed
# Address:               postgres://hq:hq@localhost:54329/hq
#
# The data lives in .pgdata/ in the main checkout (git ignores it). Git worktrees of the
# same repository share that one server, so several people or agents can work at once.
# "hq" as user and password is for this local database only. It is not a secret.
#
# Settings, all optional:
#   HQ_PGDATA      another data folder
#   HQ_DB_PORT     another port (default 54329)
#   HQ_PG_BIN      the folder with initdb, pg_ctl and psql
#   HQ_PG_OS_USER  when run as root, the system user that runs the server (default postgres)
set -euo pipefail

PORT="${HQ_DB_PORT:-54329}"
DB_NAME="hq"
DB_USER="hq"
DB_PASSWORD="hq"
OS_USER="${HQ_PG_OS_USER:-postgres}"

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
git_common="$(git -C "$here" rev-parse --path-format=absolute --git-common-dir 2>/dev/null || true)"
if [ -n "$git_common" ] && [ "$(basename "$git_common")" = ".git" ]; then
  root="$(dirname "$git_common")"
else
  root="$(dirname "$here")"
fi
DATA="${HQ_PGDATA:-$root/.pgdata}"

find_bin() {
  local dir
  for dir in "${HQ_PG_BIN:-}" /usr/lib/postgresql/16/bin /opt/homebrew/opt/postgresql@16/bin \
    /usr/local/opt/postgresql@16/bin; do
    if [ -n "$dir" ] && [ -x "$dir/initdb" ]; then
      echo "$dir"
      return 0
    fi
  done
  if command -v initdb >/dev/null 2>&1; then
    dirname "$(command -v initdb)"
    return 0
  fi
  return 1
}

if ! BIN="$(find_bin)"; then
  echo "PostgreSQL 16 is not installed here (no initdb found). Set HQ_PG_BIN, or use Docker:" >&2
  echo "  docker compose -f infra/docker-compose.yml up -d" >&2
  exit 1
fi

# PostgreSQL refuses to run as root, so root hands the server to another system user.
as_pg() {
  if [ "$(id -u)" -eq 0 ]; then
    runuser -u "$OS_USER" -- "$@"
  else
    "$@"
  fi
}

sql() {
  PGPASSWORD="$DB_PASSWORD" "$BIN/psql" -h localhost -p "$PORT" -U "$DB_USER" -d postgres \
    -v ON_ERROR_STOP=1 -qAt -c "$1"
}

is_up() {
  "$BIN/pg_isready" -q -h localhost -p "$PORT"
}

ensure_database() {
  if [ "$(sql "select 1 from pg_database where datname = '$DB_NAME'")" != "1" ]; then
    sql "create database $DB_NAME"
  fi
}

say_ready() {
  echo "database ready: postgres://$DB_USER:$DB_PASSWORD@localhost:$PORT/$DB_NAME"
}

# Two starts at the same moment must not both create the server. One waits for the other.
take_lock() {
  local lock="$DATA.lock" tries=0
  mkdir -p "$(dirname "$DATA")"
  until mkdir "$lock" 2>/dev/null; do
    tries=$((tries + 1))
    if [ "$tries" -ge 60 ]; then
      echo "another start seems stuck. If none is running, remove $lock and try again." >&2
      exit 1
    fi
    sleep 1
  done
  trap "rmdir '$lock' 2>/dev/null || true" EXIT
}

start() {
  take_lock
  if is_up; then
    echo "a server already answers on port $PORT, using it"
    ensure_database
    say_ready
    return
  fi
  if [ ! -s "$DATA/PG_VERSION" ]; then
    echo "creating a new PostgreSQL in $DATA"
    mkdir -p "$DATA"
    chmod 700 "$DATA"
    if [ "$(id -u)" -eq 0 ]; then chown "$OS_USER" "$DATA"; fi
    local pwfile
    pwfile="$(mktemp)"
    echo "$DB_PASSWORD" >"$pwfile"
    chmod 644 "$pwfile"
    # No locale: text sorts by bytes, the same on every machine. The Docker file and CI do the same.
    as_pg "$BIN/initdb" -D "$DATA" --username="$DB_USER" --pwfile="$pwfile" \
      --auth-local=scram-sha-256 --auth-host=scram-sha-256 --encoding=UTF8 --no-locale >/dev/null
    rm -f "$pwfile"
  fi
  # Only this machine can connect, and only over TCP.
  as_pg "$BIN/pg_ctl" -D "$DATA" -l "$DATA/server.log" -w -t 30 \
    -o "-p $PORT -c listen_addresses=localhost -c unix_socket_directories=" start >/dev/null
  ensure_database
  say_ready
}

stop() {
  if [ -f "$DATA/postmaster.pid" ]; then
    as_pg "$BIN/pg_ctl" -D "$DATA" -m fast -w stop >/dev/null
    echo "stopped"
  else
    echo "no server is running from $DATA"
  fi
}

reset() {
  if ! is_up; then start >/dev/null; fi
  sql "drop database if exists $DB_NAME with (force)"
  sql "create database $DB_NAME"
  echo "database \"$DB_NAME\" is empty again. Next: pnpm db:migrate && pnpm db:seed"
}

status() {
  echo "data:   $DATA"
  echo "port:   $PORT"
  if is_up; then echo "server: answering"; else echo "server: not running"; fi
}

case "${1:-}" in
  start) start ;;
  stop) stop ;;
  reset) reset ;;
  status) status ;;
  *)
    echo "usage: scripts/db-local.sh start | stop | reset | status" >&2
    exit 2
    ;;
esac
