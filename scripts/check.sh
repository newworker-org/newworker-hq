#!/usr/bin/env bash
# Everything a pull request must pass. The same script runs on a laptop and in CI.
# It needs a PostgreSQL 16 server: scripts/db-local.sh start (or the Docker file in infra/).
# It never touches the database "hq": the database part runs in a fresh one and drops it.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."

export DATABASE_URL="${DATABASE_URL:-postgres://hq:hq@localhost:54329/hq}"

step() {
  printf '\n== %s ==\n' "$1"
}

step "1/8 lint and format: TypeScript (Biome)"
pnpm exec biome ci .

step "2/8 lint and format: Python (ruff)"
(cd services/record && uv run --locked ruff check . && uv run --locked ruff format --check .)

step "3/8 types: TypeScript (tsc)"
pnpm typecheck

step "4/8 types: Python (mypy)"
(cd services/record && uv run --locked mypy)

step "5/8 tests: TypeScript (vitest)"
pnpm test

step "6/8 tests: Python (pytest)"
(cd services/record && uv run --locked pytest -q)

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
# The same two for the staging copy (the section env.staging of each settings file).
(cd services/access && WRANGLER_SEND_METRICS=false pnpm exec wrangler deploy --dry-run \
  --env staging --outdir "$worker_out/staging")
(cd services/access && WRANGLER_SEND_METRICS=false pnpm exec wrangler deploy --dry-run \
  --containers-rollout none --env staging --config ../../infra/record/wrangler.jsonc \
  --outdir "$worker_out/record-staging")
rm -rf "$worker_out"

step "8/8 database: migrations, seed, drift test, access and record service tests, leak probes, old rows, the three logins"
pnpm exec tsx scripts/check-db.ts

printf '\ncheck: all 8 steps passed\n'
