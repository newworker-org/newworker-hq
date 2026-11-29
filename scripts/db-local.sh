#!/usr/bin/env bash
# A local PostgreSQL 16 without Docker.
#
#   scripts/db-local.sh start      start the server (first time: create it) and the database "hq"
#   scripts/db-local.sh stop       stop the server
#   scripts/db-local.sh reset      drop the database "hq" and create it empty
#   scripts/db-local.sh status     say where the data is and whether the server answers
#   scripts/db-local.sh fix-roles  once, for a server made before "hq" became a plain account
#
# After start or reset:  pnpm db:migrate && pnpm db:seed
# Address:               postgres://hq:hq@localhost:54329/hq
#
# Two accounts, as on a real host:
#   postgres  the server's own account. It may do anything. Only this script uses it.
#   hq        what the code connects as. It owns the database "hq", may create databases and
#             roles, and is otherwise a plain account, so row policies apply to it.
# Both passwords are the account's name. They are for this local database only, not secrets.
#
# The data lives in .pgdata/ in the main checkout (git ignores it). Git worktrees of the
# same repository share that one server, so several people or agents can work at once.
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
SUPER_USER="postgres"
SUPER_PASSWORD="postgres"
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

# psql_as <account> <password> <database> <psql arguments...>
psql_as() {
  local user="$1" password="$2" database="$3"
  shift 3
  PGPASSWORD="$password" "$BIN/psql" -h localhost -p "$PORT" -U "$user" -d "$database" \
    -v ON_ERROR_STOP=1 -qAt "$@"
}

# One statement as the server's own account.
sql() {
  psql_as "$SUPER_USER" "$SUPER_PASSWORD" postgres -c "$1"
}

is_up() {
  "$BIN/pg_isready" -q -h localhost -p "$PORT"
}

# True when this server was made by the first version of this script: "hq" may do anything.
old_layout() {
  [ "$(psql_as "$DB_USER" "$DB_PASSWORD" postgres \
    -c "select rolsuper from pg_roles where rolname = current_user" 2>/dev/null)" = "t" ]
}

ensure_account_and_database() {
  if ! sql "select 1" >/dev/null 2>&1; then
    if old_layout; then
      echo "This server was made by an older version of this script: \"hq\" may do anything on it," >&2
      echo "so row policies never apply. Run this once. It keeps all data:" >&2
      echo "  scripts/db-local.sh fix-roles" >&2
    else
      echo "Cannot sign in as \"$SUPER_USER\" on port $PORT. Is another PostgreSQL using this port?" >&2
    fi
    exit 1
  fi
  if [ "$(sql "select 1 from pg_roles where rolname = '$DB_USER'")" != "1" ]; then
    sql "create role $DB_USER login createdb createrole password '$DB_PASSWORD'"
  fi
  if [ "$(sql "select 1 from pg_database where datname = '$DB_NAME'")" != "1" ]; then
    sql "create database $DB_NAME owner $DB_USER"
  fi
  ensure_vector
}

# pgvector (migration 0009) is not a trusted extension: the plain account "hq" cannot create it, the server's own
# account must, once per database. It also goes into template1, so every database made later has it (the tests
# make their own). Without the package installed the server still starts, and migration 0009 will say why it stops.
ensure_vector() {
  if [ "$(sql "select 1 from pg_available_extensions where name = 'vector'")" != "1" ]; then
    echo "pgvector is not installed on this server: migration 0009 needs it (package postgresql-16-pgvector, or Docker)" >&2
    return 0
  fi
  local db
  for db in template1 "$DB_NAME"; do
    psql_as "$SUPER_USER" "$SUPER_PASSWORD" "$db" -c "create extension if not exists vector"
  done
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
    ensure_account_and_database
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
    echo "$SUPER_PASSWORD" >"$pwfile"
    chmod 644 "$pwfile"
    # No locale: text sorts by bytes, the same on every machine. The Docker file and CI do the same.
    as_pg "$BIN/initdb" -D "$DATA" --username="$SUPER_USER" --pwfile="$pwfile" \
      --auth-local=scram-sha-256 --auth-host=scram-sha-256 --encoding=UTF8 --no-locale >/dev/null
    rm -f "$pwfile"
  fi
  # Only this machine can connect, and only over TCP.
  as_pg "$BIN/pg_ctl" -D "$DATA" -l "$DATA/server.log" -w -t 30 \
    -o "-p $PORT -c listen_addresses=localhost -c unix_socket_directories=" start >/dev/null
  ensure_account_and_database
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
  ensure_account_and_database
  sql "drop database if exists $DB_NAME with (force)"
  sql "create database $DB_NAME owner $DB_USER"
  echo "database \"$DB_NAME\" is empty again. Next: pnpm db:migrate && pnpm db:seed"
}

status() {
  echo "data:   $DATA"
  echo "port:   $PORT"
  if ! is_up; then
    echo "server: not running"
  elif old_layout; then
    echo "server: answering, but \"hq\" may do anything. Run once: scripts/db-local.sh fix-roles"
  else
    echo "server: answering"
  fi
}

# Hands everything the old all-powerful "hq" owned in one database to the new plain "hq".
# Things that belong to an extension stay with the server's own account.
hand_over_sql() {
  cat <<'SQL'
-- 10 is the server's own account. "deptype = 'e'" means: belongs to an extension.
do $$
declare item record;
begin
  -- tables, views and the like. A table's own sequences follow it.
  for item in
    select o.oid::regclass::text as name
      from pg_class o join pg_namespace n on n.oid = o.relnamespace
     where o.relowner = 10 and o.relkind in ('r', 'p', 'v', 'm', 'f')
       and n.nspname !~ '^pg_' and n.nspname <> 'information_schema'
       and not exists (select 1 from pg_depend d where d.classid = 'pg_class'::regclass
                          and d.objid = o.oid and d.deptype = 'e')
  loop
    execute format('alter table %s owner to hq', item.name);
  end loop;

  -- sequences that stand alone
  for item in
    select o.oid::regclass::text as name
      from pg_class o join pg_namespace n on n.oid = o.relnamespace
     where o.relowner = 10 and o.relkind = 'S'
       and n.nspname !~ '^pg_' and n.nspname <> 'information_schema'
       and not exists (select 1 from pg_depend d where d.classid = 'pg_class'::regclass
                          and d.objid = o.oid and d.deptype in ('e', 'a', 'i'))
  loop
    execute format('alter sequence %s owner to hq', item.name);
  end loop;

  -- functions and procedures
  for item in
    select o.oid::regprocedure::text as name
      from pg_proc o join pg_namespace n on n.oid = o.pronamespace
     where o.proowner = 10
       and n.nspname !~ '^pg_' and n.nspname <> 'information_schema'
       and not exists (select 1 from pg_depend d where d.classid = 'pg_proc'::regclass
                          and d.objid = o.oid and d.deptype = 'e')
  loop
    execute format('alter routine %s owner to hq', item.name);
  end loop;

  -- named types: lists of values, and domains
  for item in
    select o.oid::regtype::text as name, o.typtype
      from pg_type o join pg_namespace n on n.oid = o.typnamespace
     where o.typowner = 10 and o.typtype in ('e', 'd')
       and n.nspname !~ '^pg_' and n.nspname <> 'information_schema'
       and not exists (select 1 from pg_depend d where d.classid = 'pg_type'::regclass
                          and d.objid = o.oid and d.deptype = 'e')
  loop
    execute format('alter %s %s owner to hq',
      case item.typtype when 'd' then 'domain' else 'type' end, item.name);
  end loop;

  -- schemas other than "public", which already follows the database's owner
  for item in
    select n.nspname as name
      from pg_namespace n
     where n.nspowner = 10
       and n.nspname !~ '^pg_' and n.nspname not in ('information_schema', 'public')
       and not exists (select 1 from pg_depend d where d.classid = 'pg_namespace'::regclass
                          and d.objid = n.oid and d.deptype = 'e')
  loop
    execute format('alter schema %I owner to hq', item.name);
  end loop;
end $$;
SQL
}

# For a server made when "hq" was the server's own account. Keeps all data.
#   before: hq may do anything, and no "postgres" account exists
#   after:  the old account is renamed "postgres", and a new plain "hq" owns the databases
fix_roles() {
  if ! is_up; then
    echo "The server is not running. Start it first: scripts/db-local.sh start" >&2
    exit 1
  fi
  if sql "select 1" >/dev/null 2>&1; then
    ensure_account_and_database
    echo "nothing to fix: \"$SUPER_USER\" is the server's own account and \"hq\" is a plain one"
    return
  fi
  if ! old_layout; then
    echo "Cannot sign in as \"hq\" with the local password on port $PORT, so nothing was changed." >&2
    exit 1
  fi

  # An account cannot rename itself, so a helper does it and is removed again.
  local helper="hq_fix_roles"
  psql_as "$DB_USER" "$DB_PASSWORD" postgres \
    -c "set client_min_messages = warning" \
    -c "drop role if exists $helper" \
    -c "create role $helper superuser login password '$helper'"
  # One transaction: there is no moment without an "hq" account.
  psql_as "$helper" "$helper" postgres <<SQL
begin;
alter role $DB_USER rename to $SUPER_USER;
alter role $SUPER_USER password '$SUPER_PASSWORD';
create role $DB_USER login createdb createrole password '$DB_PASSWORD';
-- The new hq may manage the roles the old hq made, as if it had made them itself.
do \$\$
declare other record;
begin
  for other in select rolname from pg_roles
                where rolname !~ '^pg_' and rolname not in ('$SUPER_USER', '$DB_USER', '$helper')
  loop
    execute format('grant %I to $DB_USER with admin true, inherit false, set false', other.rolname);
  end loop;
end \$\$;
commit;
SQL
  sql "drop role $helper"

  local database
  for database in $(sql "select datname from pg_database
                          where not datistemplate and datname <> 'postgres' order by datname"); do
    sql "alter database \"$database\" owner to $DB_USER"
    hand_over_sql | psql_as "$SUPER_USER" "$SUPER_PASSWORD" "$database"
    echo "handed to hq: database \"$database\""
  done
  ensure_account_and_database
  echo "done: \"hq\" is now a plain account. Connections opened before this keep the old rights"
  echo "until they reconnect."
  say_ready
}

case "${1:-}" in
  start) start ;;
  stop) stop ;;
  reset) reset ;;
  status) status ;;
  fix-roles) fix_roles ;;
  *)
    echo "usage: scripts/db-local.sh start | stop | reset | status | fix-roles" >&2
    exit 2
    ;;
esac
