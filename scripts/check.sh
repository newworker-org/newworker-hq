#!/usr/bin/env bash
# Everything a pull request must pass. The same script runs on a laptop and in CI.
# It needs a PostgreSQL 16 server: scripts/db-local.sh start (or the Docker file in infra/).
# It never touches the database "hq": the database part runs in a fresh one and drops it.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."

export DATABASE_URL="${DATABASE_URL:-postgres://hq:hq@localhost:54329/hq}"

# With no argument it runs everything, in order: "pnpm check". CI runs the same steps as parts,
# side by side (.github/workflows/ci.yml), by naming them:
#   scripts/check.sh lint      steps 1 to 4 and 7: lint, format, types, build
#   scripts/check.sh unit-ts   step 5: TypeScript tests
#   scripts/check.sh unit-py   step 6: Python tests
#   scripts/check.sh db-1      step 8, part 1 of 4 (and db-2, db-3, db-4)
# The seven parts together are the whole check, each step once.
parts=("$@")
if [ ${#parts[@]} -eq 0 ]; then
  parts=(all)
fi
for part in "${parts[@]}"; do
  case "$part" in
    all | lint | unit-ts | unit-py | db-1 | db-2 | db-3 | db-4) ;;
    *)
      echo "usage: scripts/check.sh [lint|unit-ts|unit-py|db-1|db-2|db-3|db-4 ...]" >&2
      exit 2
      ;;
  esac
done
wants() {
  local part
  for part in "${parts[@]}"; do
    if [ "$part" = all ] || [ "$part" = "$1" ]; then return 0; fi
  done
  return 1
}

step() {
  printf '\n== %s ==\n' "$1"
}

if wants lint; then
  step "1/8 lint and format: TypeScript (Biome)"
  pnpm exec biome ci .

  step "2/8 lint and format: Python (ruff)"
  (cd services/record && uv run --locked ruff check . && uv run --locked ruff format --check .)

  step "3/8 types: TypeScript (tsc)"
  pnpm typecheck

  step "4/8 types: Python (mypy)"
  (cd services/record && uv run --locked mypy)
fi

if wants unit-ts; then
  step "5/8 tests: TypeScript (vitest), and the bench's browser test (apps/hq/e2e)"
  pnpm test
  # The browser test needs a Chromium: $HQ_E2E_CHROMIUM, or /opt/pw-browsers/chromium. Without one
  # it is skipped, and says so here (exit 3 from the test means "no Chromium").
  e2e_status=0
  pnpm --filter @hq/app e2e || e2e_status=$?
  if [ "$e2e_status" -eq 3 ]; then
    echo "e2e: SKIPPED, no Chromium on this machine. Set HQ_E2E_CHROMIUM to run the bench's browser test."
  elif [ "$e2e_status" -ne 0 ]; then
    exit "$e2e_status"
  fi
fi

if wants unit-py; then
  step "6/8 tests: Python (pytest)"
  (cd services/record && uv run --locked pytest -q)
fi

if wants lint; then
  step "7/8 build: the HQ page, the Worker around it, and the file reader's Worker (wrangler, nothing is sent)"
  pnpm --filter @hq/app build
  worker_out="$(mktemp -d)"
  (cd services/access && WRANGLER_SEND_METRICS=false pnpm exec wrangler deploy --dry-run --env= --outdir "$worker_out")
  # config/teams.yaml must travel inside the Worker (a text module, see services/access/wrangler.jsonc "rules").
  compgen -G "$worker_out/*teams.yaml" >/dev/null || { echo "the Worker bundle holds no teams.yaml" >&2; exit 1; }
  # The file reader's container image is not built here (it needs docker): only its Worker and
  # its settings are checked. The deploy builds the image.
  # "--env=" names the top level (production) on purpose: with a section "env" in the file, wrangler
  # warns "Multiple environments are defined" when no environment is named.
  (cd services/access && WRANGLER_SEND_METRICS=false pnpm exec wrangler deploy --dry-run --env= \
    --containers-rollout none --config ../../infra/record/wrangler.jsonc --outdir "$worker_out/record")
  # The test copy (infra/test/, docs/test-copy.md): one Worker, one container.
  (cd services/access && WRANGLER_SEND_METRICS=false pnpm exec wrangler deploy --dry-run \
    --containers-rollout none --config ../../infra/test/wrangler.jsonc --outdir "$worker_out/test-copy")
  # Its small version, for an account without containers.
  (cd services/access && WRANGLER_SEND_METRICS=false pnpm exec wrangler deploy --dry-run \
    --config ../../infra/test/wrangler.small.jsonc --outdir "$worker_out/test-copy-small")
  # The outside watcher (infra/watch/), production and staging.
  (cd services/access && WRANGLER_SEND_METRICS=false pnpm exec wrangler deploy --dry-run --env= \
    --config ../../infra/watch/wrangler.jsonc --outdir "$worker_out/watch")
  (cd services/access && WRANGLER_SEND_METRICS=false pnpm exec wrangler deploy --dry-run --env staging \
    --config ../../infra/watch/wrangler.jsonc --outdir "$worker_out/watch-staging")
  # The same two for the staging copy (the section env.staging of each settings file).
  (cd services/access && WRANGLER_SEND_METRICS=false pnpm exec wrangler deploy --dry-run \
    --env staging --outdir "$worker_out/staging")
  (cd services/access && WRANGLER_SEND_METRICS=false pnpm exec wrangler deploy --dry-run \
    --containers-rollout none --env staging --config ../../infra/record/wrangler.jsonc \
    --outdir "$worker_out/record-staging")
  rm -rf "$worker_out"
fi

if wants all; then
  step "8/8 database: migrations, seed, drift test, access and record service tests, leak probes, old rows, the three logins"
  pnpm exec tsx scripts/check-db.ts
else
  # The database step in DB_PARTS parts (scripts/check-db.ts --part). CI runs one a job.
  DB_PARTS=4
  for n in $(seq 1 "$DB_PARTS"); do
    if wants "db-$n"; then
      step "8/8 database, part $n of $DB_PARTS (part 1 also: migrations, seed, drift, leak probes, old rows, logins; part 2 also: the record service's database tests)"
      pnpm exec tsx scripts/check-db.ts --part "$n/$DB_PARTS"
    fi
  done
fi

if wants all; then
  printf '\ncheck: all 8 steps passed\n'
else
  printf '\ncheck: %s passed\n' "${parts[*]}"
fi
