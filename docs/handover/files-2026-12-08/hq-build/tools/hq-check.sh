#!/usr/bin/env bash
# Local checks for the HQ build while GitHub's own checks cannot start. Kept in the project's
# files, not in the repository. Written 6 Dec 2026 by the controller of "Continue the HQ v1 build".
#
#   hq-check.sh setup                 once in a fresh container: database server, pgvector, packages
#   hq-check.sh fast [base]           in a worktree: lint, types, and only the tests the change touches
#   hq-check.sh full                  in a worktree: the whole "pnpm check", one at a time on this machine
#   hq-check.sh batch <branch>...     merge the branches onto main in a throwaway worktree, run "full" once
#
# Why it is shaped like this (measured 6 Dec, 4 cores): the whole check takes 8 minutes when it runs
# alone. Wave 4 was slow because several agents ran whole suites at once and timed each other out.
# So: builders and fixers run "fast" (1 to 3 minutes), the whole check runs once per batch of
# reviewed pull requests, and never two whole checks at the same time (a lock makes the second wait).
# A red line is never waved through: "full" and "batch" print every failing test by name.
set -euo pipefail

MAIN="${HQ_MAIN:-/home/user/newworker-hq}"
LOGS="${HQ_CHECK_LOGS:-/tmp/hq-check}"
mkdir -p "$LOGS"
export DATABASE_URL="${DATABASE_URL:-postgres://hq:hq@localhost:54329/hq}"

say() { printf '\n== %s ==\n' "$1"; }

# At most two database test runs at once, and a whole check holds both places.
with_db_place() {
  ( flock -n 8 || { flock -n 9 || { echo "waiting for a free database place"; flock 8; }; }
    "$@"
  ) 8>"$LOGS/db-place-1.lock" 9>"$LOGS/db-place-2.lock"
}

setup() {
  cd "$MAIN"
  # PostgreSQL's own package source: Ubuntu's pgvector is 0.6.0, which lacks "halfvec" and made two
  # meaning-index tests fail on every local run. GitHub's image has a current pgvector; 0.8.7 here passes them.
  if ! dpkg -s postgresql-16-pgvector 2>/dev/null | grep -q '^Version: 0\.[89]'; then
    scripts/db-local.sh stop || true
    sudo install -d /usr/share/postgresql-common/pgdg
    sudo curl -sS --max-time 60 -o /usr/share/postgresql-common/pgdg/apt.postgresql.org.asc \
      https://www.postgresql.org/media/keys/ACCC4CF8.asc
    echo "deb [signed-by=/usr/share/postgresql-common/pgdg/apt.postgresql.org.asc] https://apt.postgresql.org/pub/repos/apt noble-pgdg main" \
      | sudo tee /etc/apt/sources.list.d/pgdg.list >/dev/null
    sudo apt-get update -qq
    sudo DEBIAN_FRONTEND=noninteractive apt-get install -y -qq postgresql-16 postgresql-16-pgvector
    sudo pg_ctlcluster 16 main stop 2>/dev/null || true # the package's own server is not used
  fi
  scripts/db-local.sh start
  for db in template1 hq; do
    psql "postgres://postgres:postgres@localhost:54329/$db" -qAtc "alter extension vector update" || true
  done
  pnpm install --frozen-lockfile
  uv sync --locked --project services/record
  pnpm db:migrate && pnpm db:seed && pnpm db:logins
  echo "setup done"
}

fast() {
  local base="${1:-origin/main}"
  git fetch -q origin main || true
  local changed
  changed="$(git diff --name-only "$base"...HEAD; git diff --name-only; git ls-files --others --exclude-standard)"
  [ -d node_modules ] || pnpm install --frozen-lockfile

  if grep -qE '^(db/migrations|docs/contracts|packages/contracts|db/probes|scripts/|config/|workers/|pnpm-lock.yaml)' <<<"$changed"; then
    echo "This change touches the contract, the database, config or the scripts: run 'hq-check.sh full' as well."
  fi

  say "lint and format"
  pnpm exec biome ci .
  say "types"
  pnpm typecheck

  say "tests the change touches (no database)"
  pnpm exec vitest run --changed "$base" --passWithNoTests
  pnpm --filter @hq/contracts exec vitest run --changed "$base" --passWithNoTests
  pnpm --filter @hq/access exec vitest run --exclude "test/db/**" --changed "$base" --passWithNoTests
  pnpm --filter @hq/app exec vitest run --changed "$base" --passWithNoTests

  if grep -qE '^(services/access/|packages/contracts/|db/|config/|workers/)' <<<"$changed"; then
    say "database tests the change touches (a fresh database of its own)"
    with_db_place pnpm with-db pnpm --filter @hq/access exec vitest run test/db/ --changed "$base" --passWithNoTests
  fi

  if grep -qE '^services/record/' <<<"$changed"; then
    say "the file reader: lint, types, tests"
    (cd services/record && uv run --locked ruff check . && uv run --locked ruff format --check . \
      && uv run --locked mypy && uv run --locked pytest -q)
  fi
  printf '\nfast: passed at %s\n' "$(git rev-parse --short HEAD)"
}

full() {
  [ -d node_modules ] || pnpm install --frozen-lockfile
  local log="$LOGS/full-$(git rev-parse --short HEAD)-$(date +%H%M%S).log"
  echo "whole check on $(git rev-parse --short HEAD), log: $log"
  local status=0
  (
    flock 8; flock 9 # both database places: nothing else heavy runs beside a whole check
    SECONDS=0
    pnpm check >"$log" 2>&1 || exit 1
  ) 8>"$LOGS/db-place-1.lock" 9>"$LOGS/db-place-2.lock" || status=1
  grep -E '^== |Test Files|^ +Tests |passed in|check: all' "$log" | cut -c1-160 || true
  if [ "$status" -ne 0 ]; then
    echo "--- failing tests ---"
    grep -E '^ FAIL |^FAILED |AssertionError|TimeoutError' "$log" | sort -u | cut -c1-240 || true
    echo "full: FAILED (read the assertion in $log before calling anything load)"
    return 1
  fi
  echo "full: all 8 steps passed"
}

batch() {
  [ "$#" -ge 1 ] || { echo "usage: hq-check.sh batch <branch>..." >&2; exit 2; }
  cd "$MAIN"
  git fetch -q origin main "$@"
  local wt="/home/user/wt/batch-$(date +%H%M%S)"
  git worktree add -q --detach "$wt" origin/main
  cd "$wt"
  local b
  for b in "$@"; do
    if ! git merge -q --no-edit "origin/$b"; then
      echo "batch: $b does not merge cleanly onto main with the branches before it. Take it out or fix it."
      git merge --abort || true
      return 1
    fi
    echo "merged $b"
  done
  if full; then
    echo "batch: these may be merged in this order: $*"
  else
    echo "batch: red. Run 'batch' on half of the branches to find the one that breaks it."
    return 1
  fi
}

case "${1:-}" in
  setup) setup ;;
  fast) shift; fast "$@" ;;
  full) full ;;
  batch) shift; batch "$@" ;;
  *) sed -n 2,9p "${BASH_SOURCE[0]}"; exit 2 ;;
esac
