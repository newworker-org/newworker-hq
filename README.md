# newworker HQ

newworker's own intelligence HQ. Start with `docs/plan.md`, then the four pages in `docs/contracts/`.

- The plan and phases: `docs/plan.md`
- The shared rules: `docs/contracts/`
- What is being worked on: `docs/board.md`
- Rules for working here: `CLAUDE.md`
- The approved look: `design/`

## Commands

You need Node 22, pnpm 10, Python 3.13 with uv, and PostgreSQL 16 (or Docker).

### Once

```sh
pnpm install                             # TypeScript: apps/hq, services/access, packages/contracts
uv sync --project services/record        # Python: services/record
cp .env.example .env                     # settings. The database scripts read DATABASE_URL from it
```

Adding a package: `pnpm add <name> --filter @hq/access` or `cd services/record && uv add <name>`.
A release must be 7 days old before it installs here, and no package runs its own install
script. Both are set in `pnpm-workspace.yaml` and `services/record/pyproject.toml`.

### The database

```sh
scripts/db-local.sh start                # start PostgreSQL 16 on port 54329, database "hq"
pnpm db:migrate                          # apply db/migrations/*.sql, each once
pnpm db:seed                             # load config/ and make our own Brain. Safe to repeat
```

The address is `postgres://hq:hq@localhost:54329/hq`. More:

| Command | What it does |
|---|---|
| `scripts/db-local.sh stop` | Stop the server |
| `scripts/db-local.sh status` | Where the data is, and whether the server answers |
| `pnpm db:reset` | Empty the database "hq", then migrate and seed again |
| `pnpm db:seed --overwrite` | Also put model routes and budgets back to the files in `config/` |
| `pnpm with-db <command>` | Run a command against a fresh, migrated, seeded database, then drop it |
| `docker compose -f infra/docker-compose.yml up -d` | The same database with Docker, instead of `db-local.sh` |

The data sits in `.pgdata/` in the main checkout. Git worktrees share that one server.
Tests that write rows should run through `pnpm with-db`, so two people never share rows.

### Check everything

```sh
pnpm check
```

This is what a pull request must pass, and what CI runs. It needs the database server to be up.
It does lint and format (Biome, ruff), types (tsc, mypy), tests (vitest, pytest), the HQ build,
and on a fresh database: the migrations twice, the seed twice, and the drift test between the
tables and `packages/contracts`.

Parts of it, when you want one:

| Command | What it does |
|---|---|
| `pnpm lint` | Biome: lint and format check for TypeScript, JSON and CSS |
| `pnpm format` | Biome: fix what it can |
| `pnpm typecheck` | `tsc` in every package |
| `pnpm test` | vitest in every package |
| `pnpm --filter @hq/access test` | One package: `@hq/access`, `@hq/app` or `@hq/contracts` |
| `cd services/record && uv run pytest` | Python tests. Also `uv run ruff check .`, `uv run ruff format .`, `uv run mypy` |

### Run each service

| Command | Where |
|---|---|
| `pnpm dev:access` | The access service: http://localhost:8787/api/health |
| `pnpm dev:hq` | The HQ page: http://localhost:5173 (it sends `/api` to the access service) |
| `pnpm dev:record` | The record service: http://localhost:8788/health |
