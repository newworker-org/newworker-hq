# newworker HQ

newworker's own intelligence HQ. Start with the pages in `docs/contracts/`. The plan is outside this repository: `newworker-hq/product/master-plan.md` and `backlog.md` in the project's files.

- The plan: `docs/plan.md` points to it
- The shared rules: `docs/contracts/`
- What is being worked on: the board (`docs/board.md` points to it)
- Rules for working here: `CLAUDE.md`
- The approved look: `design/`

## Commands

You need Node 22, pnpm 10, Python 3.13 with uv, and PostgreSQL 16 (or Docker).

### Once

```sh
pnpm install                             # TypeScript: apps/hq, services/access, packages/contracts
uv sync --project services/record        # Python: services/record
cp .env.example .env                     # settings. Without it the database scripts use the local address below
```

Adding a package: `pnpm add <name> --filter @hq/access` or `cd services/record && uv add <name>`.
A release must be 7 days old before it installs here, and no package runs its own install
script. Both are set in `pnpm-workspace.yaml` and `services/record/pyproject.toml`.

Python packages install from ready-made wheels only, so installing one never runs its code.
`services/record/pyproject.toml` names every outside package in `no-build-package`. The plain
switch `no-build = true` would do the same, but it also refuses to install our own `src/`
folder as a link, which the reader command needs. So after `uv add <name>`, run
`uv lock --no-build`: the lock is then made without building anything, and a package that
ships no wheel makes it fail. Then add the new names to the list.
`tests/test_packaging.py` fails when `uv.lock` holds a name that is missing from it.

### Try it, with a made-up model

```sh
pnpm demo                      # HQ on this machine: order a run for an invented brand and watch it. Ctrl-C ends it
pnpm demo --run-seconds 10     # a faster run (a run takes about 120 seconds when left out)
pnpm demo --door               # the first page names the invented people, one press signs in as one of them
pnpm demo --port 8800          # another port. The customer's workspace stands at /c/alan: the demo prints who signs in
pnpm hub:samples               # the two invented customers of the hub, into the local database. Again without harm
```

No key and no money: model, search and web are invented, and every page says so. The first time it needs the internet, for the packages.
The customer's hub stands at `/c` with two invented customers. No mail leaves: the code of a sign-in is printed in the terminal. Our side of it stands at `/musteriler`.
It starts the database server when that is down, makes a database of its own and drops it at the end. It reads no `.env`.

### The database

```sh
scripts/db-local.sh start                # start PostgreSQL 16 on port 54329, database "hq"
pnpm db:migrate                          # apply db/migrations/*.sql, each once
pnpm db:seed                             # load config/ and make our own Brain. Safe to repeat
pnpm db:logins                           # make the three accounts the services sign in with. Safe to repeat
```

The owner's address is `postgres://hq:hq@localhost:54329/hq`. More:

| Command | What it does |
|---|---|
| `scripts/db-local.sh stop` | Stop the server |
| `scripts/db-local.sh status` | Where the data is, and whether the server answers |
| `scripts/db-local.sh fix-roles` | Once, for a server made before "hq" became a plain account. Keeps the data |
| `pnpm db:reset` | Empty the database "hq", then migrate, seed and make the three accounts again |
| `pnpm db:logins` | Make the three accounts the services sign in with, or put them right. Run it after `pnpm db:migrate`, and after a restore |
| `pnpm db:seen-drift [--brain <slug>]` | Check that the stored rows saying who may see a passage (`record_seen`, migration 0012) equal the rule worked out from the facts, in every Brain or one. Counts only. Signs in as `hq_access` (`ACCESS_DATABASE_URL`). Run it after every `pnpm db:migrate` and every restore: anything but 0 stops the deploy |
| `pnpm loop:status` | What the worker loop and the queues are doing: counts and times only, no name or text. Read only. Signs in as `hq_access` (`ACCESS_DATABASE_URL`). In the deploy workflow it is the last step, and the input "status only" runs just that (`docs/deploy.md`, "See what the worker loop is doing") |
| `pnpm db:seed --overwrite` | Also put model routes and budgets back to the files in `config/` |
| `pnpm with-db <command>` | Run a command against a fresh, migrated, seeded database, then drop it |
| `docker compose -f infra/docker-compose.yml up -d` | The same database with Docker, instead of `db-local.sh` |

The data sits in `.pgdata/` in the main checkout. Git worktrees share that one server.
Tests that write rows should run through `pnpm with-db`, so two people never share rows.
Ctrl-C drops that database too. One that is still left behind is dropped an hour later, by the next run.

The server has two accounts to begin with. "hq" owns the database and its tables. It is a plain
account: it may create databases and accounts, and it is not a superuser, so the Brain seal holds
for it too. Migrations, the seed and tests use it (`DATABASE_URL`). "postgres" (password
"postgres") is the server's own account, for the scripts above only.

The services do not sign in as "hq". `pnpm db:logins` makes four more accounts, one per use:

| Account | Used for | Address in |
|---|---|---|
| `hq_access` | the access service | `ACCESS_DATABASE_URL` |
| `hq_guest` | requests through a share link | `GUEST_DATABASE_URL` |
| `hq_record` | the record service | `RECORD_DATABASE_URL` |
| `hq_customer` | a customer's person in the hub | `HUB_DATABASE_URL` |

On this machine each one's password is its own name, and the script says so. Anywhere else it
stops unless `HQ_ACCESS_DB_PASSWORD`, `HQ_GUEST_DB_PASSWORD` and `HQ_RECORD_DB_PASSWORD` are set. Without
`HQ_HUB_DB_PASSWORD` it makes the other three there and says that the hub stays closed.
The accounts belong to the whole server, so every database on it shares them. The script never
drops one. What each account may do is in `docs/contracts/data.md`.

A migration file is `db/migrations/NNNN_short_name.sql` with the next free number. Each file runs
in one transaction. So the runner cannot run `create index concurrently`, and it refuses a file
with its own `commit`.

The owner of the tables is held to the Brain seal too. A migration that names `record`,
`passage`, `thing`, `claim`, `claim_tie` or `section_summary` anywhere, to read or to change,
must have this line as its first statement:

```sql
set local hq.all_brains = 'on';
```

Without it the file would read and change no row there, and say nothing. The runner refuses
such a file.

Only one runner works on a database at a time. A second one waits up to 30 seconds for the
first, then stops and names the session that holds the lock.

### Check everything

```sh
pnpm check
```

This is what a pull request must pass, and what CI runs. It needs the database server to be up.
It does lint and format (Biome, ruff), types (tsc, mypy), tests (vitest, pytest), the HQ build, the Worker's build (`wrangler deploy --dry-run`),
and on a fresh database: the migrations twice, the seed twice, the drift test between the
tables and `packages/contracts`, the access service's own database tests (signed in as
`hq_access`), the record service's own database tests (signed in as `hq_record`), the leak probes in `db/probes/seal.sql` (each one tries
something the Brain seal must refuse), a database that held rows before migration 0002, and the
three accounts above, signed in for real. It fails when `DATABASE_URL` logs in as a superuser.

CI runs the same steps as parts side by side: `bash scripts/check.sh lint` (lint, types,
build), `unit-ts`, `unit-py`, and `db-1` to `db-4` (the database step in four parts, each on its
own server). On a pull request a part is skipped when no changed file can reach it
(`scripts/lib/ci-parts.ts`); on main every part runs. You can name one or more parts on a laptop too.

Parts of it, when you want one:

| Command | What it does |
|---|---|
| `pnpm lint` | Biome: lint and format check for TypeScript, JSON and CSS |
| `pnpm format` | Biome: fix what it can |
| `pnpm typecheck` | `tsc` in every package |
| `pnpm test` | vitest in every package, one package after the other: a test that measures time must not share the machine with another package's tests |
| `pnpm --filter @hq/access test` | One package: `@hq/access`, `@hq/app` or `@hq/contracts` |
| `pnpm with-db pnpm --filter @hq/contracts test:db` | The drift test and the other contract tests that need a database |
| `pnpm with-db pnpm --filter @hq/access test:db` | The access service's tests that need a database: sign-in, sessions, the Brains calls, the seal from the service's side, Live, the month's money, the money wrapper with a fake model, the beat, `model:try`, the worker loop, `workers:sync` |
| `cd services/record && uv run pytest` | Python tests. Also `uv run ruff check .`, `uv run ruff format .`, `uv run mypy` |
| `pnpm with-db bash -c "cd services/record && uv run pytest tests_db"` | The record service's tests that need a database: taking tasks, the lease, reading files into passages, the child's limits, the seal from the runner's side |
| `pnpm pictures check` | The screen book's frozen pictures: walk the ruled sitting 1 and compare every picture with its baseline. Not part of `pnpm check`; CI runs it in its own job, in one pinned image (`design/screen-book/sitting-1/README.md`) |

### Run each service

| Command | Where |
|---|---|
| `pnpm dev:access` | The access service: http://localhost:8787/api/health |
| `pnpm dev:hq` | The HQ page: http://localhost:5173 (it sends `/api` to the access service) |
| `pnpm hub:preview` | The customer's hub over a played server with invented customers, as static files in `apps/hq/dist-preview/` |
| `pnpm dev:record` | The record service: http://localhost:8788/health |
| `pnpm record:run` | The record runner: takes the tasks of the workers `parser` and `fetcher`, and reads each kept file into text and passages. Ctrl-C stops it and gives its task back |
| `docker build -f infra/record/Dockerfile -t hq-record .` | The record runner's container image, as production runs it (docs/deploy.md, "The file reader"). Settings go in with `docker run -e`, never into the image |

The access service signs in to the database as `hq_access` (`ACCESS_DATABASE_URL`) and refuses
to start as the owner. It also serves the built HQ page from `apps/hq/dist`
(`pnpm --filter @hq/app build`), at http://localhost:8787.

### The access service as a Worker, on a laptop

The same app runs on Cloudflare as a Worker (`services/access/src/worker.ts`, settings in
`services/access/wrangler.jsonc`). To try the Worker itself, after `pnpm --filter @hq/app build`:

```sh
cd services/access
CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE=postgres://hq_access:hq_access@localhost:54329/hq \
  pnpm exec wrangler dev --var HQ_ENV:development --var DEV_SIGN_IN_EMAIL:ornek@example.com
```

It answers on http://localhost:8787. Without `HQ_ENV:development` it is production, and then it
refuses to serve without the two Cloudflare Access values, and with `DEV_SIGN_IN_EMAIL`: every
request gets 503 and the reason is in its log. `pnpm exec wrangler deploy --dry-run` builds it
without sending anything.

### Going live

`docs/deploy.md`: what to set up on Cloudflare, Neon, Anthropic and GitHub, click by click, and
the manual workflow `deploy` that does the rest.

### People who may sign in

| Command | What it does |
|---|---|
| `pnpm people:add <email> <name> [role]` | Add a person, or switch one back on. The role is `founder` (the default), `engineer` or `guest`. A guest cannot sign in: guests come through share links |
| `pnpm people:off <email>` | Switch a person off and end their sessions |

Both sign in as `hq_access`, like the service. The address is kept with A to Z in small letters;
one with a space, a tab or a line break inside is refused. On a laptop, `DEV_SIGN_IN_EMAIL` signs
every request in as that person, who must have been added first. With `HQ_ENV=production`, or with
`CF_ACCESS_TEAM_DOMAIN` set, the service refuses to start when `DEV_SIGN_IN_EMAIL` is set.
Cloudflare Access (`CF_ACCESS_TEAM_DOMAIN`, `CF_ACCESS_AUD`) is only for `HQ_ENV=production`;
there every request needs a good Access token, also with a session cookie.

### Drop files from a laptop

```sh
pnpm file:keep <brain-slug> <file-or-folder>   # keep them: step 1 of a file drop
pnpm file:keep <brain-slug> <file-or-folder> --passages-only   # the same, and no Reader task follows (big test Brains)
pnpm file:title-facts <brain> --test-brain <brain>   # test Brain only: one code-made title fact for each passages-only record
pnpm record:run                                # read them: step 2. Leave it running
```

`file:keep` signs in as `hq_access`. It copies each file, exactly as it is, into `STORAGE_DIR`
(`.storage/` in the repository root by default), and writes a record for it: dropped, level 3,
waiting to be read. A folder is one batch, and each file keeps its folder path. A file already
in that Brain is skipped and said so. Hidden files and links are left out. A file over 50 MB is
not kept, and a drop of more than 500 files is refused. Our own Brain's slug is `newworker`.
Sorting is not built yet.

The runner signs in as `hq_record` and refuses to start as the owner. It reads one file at a
time, in a child process that is stopped after `HQ_READ_TIMEOUT_SECONDS` (150) and may use at
most `HQ_READ_MEMORY_MB` (1536). The memory cap works on Linux only; elsewhere the runner says
so when it starts. A file that has no text yet waits as "needs text recognition"; one the reader
does not read is skipped, with the reason. More runners can run at once: each task goes to one.

A worker whose switch is off (`worker_switch`) takes no task until it is on again. When a file
is read into text, the runner starts a waiting task for each worker whose card in `workers/`
(`HQ_WORKERS_DIR`) has `record.parsed` in its `starts_on`, if that worker's current card in the
database says so too. Such a task has no money and nobody takes it yet: the access service's
worker loop gives it its budget (task A2). A document that states no date of its own takes
the day of `record.file_date` in UTC: the file's modification time, which `file:keep` writes.

### A customer's cases

A customer that bought only an agent team has no Brain. Its team, its cases and their score go in with these commands
(`docs/contracts/customer-files.md`). They print ids and numbers only.

| Command | What it does |
|---|---|
| `pnpm customer:load <folder> --by <who>` | Put in a customer from `customer.yaml`, or bring it to what the file says |
| `pnpm team:check <folder>` | List every fault of a team's folder. Needs no database |
| `pnpm team:load <folder> --product <id> --by <who>` | Save the folder as the product's next version |
| `pnpm sites:load <file> --by <who>` | Save the list of sites whose terms somebody read. One for all teams |
| `pnpm sites:to-read <file>` | Write down the sites opened for one brand that still wait for somebody to read their terms |
| `pnpm case:open --product <id> --mode <key> --name <name> [--address <web address>] --by <who>` | Open a case. The same address is refused, the same name is asked about |
| `pnpm case:add <case> <file>`, `pnpm case:check <case> <file>` | Take a researcher's claims or a checker's verdicts, score again, move the case on. `case:add` also takes the writer's lines, which change no score |
| `pnpm case:answer <case> --about <key> --answer <answer> [--test] --by <who>` | Take a person's answer to a signal's question or a stop rule |
| `pnpm case:move <case> --to <state> --by <who>` | Move a case by hand. Closing also needs `--result` |
| `pnpm case:show <case>` | Where a case stands |
| `pnpm case:write <case> <file>`, `pnpm case:read <file> --by <who>` | Write a whole case to a file outside the repository, and put it into another database. Reading signs in as the owner |
| `pnpm case:page <written case> <html file> --customer <folder>` | Make the page of a written case, to look at. No database |
| `pnpm case:erase-person <case> <label> [--name <name>] --by <who>` | Erase a person from a case, for good. Signs in as the owner |
| `pnpm customer:erase <customer id> [--short <its short name>] --by <who>` | Count a customer's rows, or erase all of them, for good. Signs in as the owner |

### Model calls

| Command | What it does |
|---|---|
| `pnpm model:try` | One real model call through the money wrapper (job `read`, a tiny fixed prompt), in a task for our own Brain with a cap of $0.01. The step shows on Live with its cost. It needs the key in `ANTHROPIC_API_KEY`, or in `HQ_MODEL_KEY` (read when the first is empty or still fake); without one, or with the fake one from `.env.example`, it says so and calls nothing |
| `pnpm workers:sync` | Write the cards in `workers/` into the database. A new card is version 1 and runs at once. A changed card is a new version and runs at once; the old one is retired. The pull request that changed the file is the yes. A file that is not a card stops it, and nothing is written. Safe to repeat |
| `pnpm run:work` | Works on the runs that customers' teams were ordered (`docs/case-run.md`), until Ctrl-C. `--until-idle` stops when none is due. It needs the model's key and `PARALLEL_API_KEY`. Without one it says so and takes no run |
| `pnpm case:run <case> --setup <a\|b> --limit <dollars> --by <who>` | Orders a run for a case, and says what it will do before anything is paid. `--dry` only says it. `pnpm run:show <run>`, `run:stop` and `run:go-on` are for a run that was ordered (`docs/case-run.md`) |
| `pnpm work:run` | The worker loop: gives waiting follow-up tasks their money, then takes the next due task and runs its worker. Runs until Ctrl-C. `--once` for one round, `--until-idle` to stop when nothing is due. Without the key (`ANTHROPIC_API_KEY` or `HQ_MODEL_KEY`) it runs only the workers that call no model (change-apply, matcher); the others' tasks wait, with a note. No worker has its code in the loop yet, so today it only gives follow-up tasks their money |
| `pnpm engine:match <brain>` | Runs the Matcher once on one Brain (slug or id) and prints how many things it merged, suggested and kept apart. It calls no model, so it needs no key. Run `pnpm workers:sync` first so the Matcher's card is current |
| `pnpm engine:things <brain> [--list <file>] [--report <file.md>] [--numbers \| --suggest] [--apply <file> --by <e-mail>]` | Our own Brain's count (T8-5), read only: things, subgroups, candidates, one-sign things, things named as a source's title, the Brain's own name as more than one ball, and the merge list (same name folded, never A.Ş. with Ltd.). `--report` writes the count and the list as a page to read; `--list` writes the list as JSON for `--apply`, which merges what is left in it as that person, each undone exactly by its match row (undoMerge; no HQ button yet). `--numbers` prints numbers only (for a public log); `--suggest` makes the list into "Aynı mı?" cards in Bekleyen, at most 20 open, never a pair twice, nothing merged without a yes. No model, no money |
| `pnpm engine:relink <brain> --plan` / `--run --cap <usd>` | The link step for sources read before it was on for the Brain (S1.5). `--plan` prints how many sources have no link task, their pieces and the expected cost (pieces times `piece_usd` of `config/links.yaml`), and queues nothing. `--run` queues one link task for each, by hand, with the link step's card budget; refused, with nothing queued, without a cap, when the expected cost is over it, or when `config/links.yaml` does not name the Brain. Safe to repeat. Numbers only. It calls no model; the worker loop runs the tasks |
| `pnpm engine:samples draw --brain <slug> --sets <set map> --out <folder>` | Draws, with a fixed seed, the samples for the other three numbers (100 Checked facts and 20 Broken, 50 pairs, 10 text pieces) and writes a sheet for each. `read --marks <folder>` prints what the filled sheets say. No key needed. `pnpm engine:results --brain <slug> --marks <folder> --out <file.html>` writes the plain results page in Turkish |
| `pnpm engine:plant make --from-brain <slug> --out <folder> [--seed <n>]` / `score --brain <slug> --key <exam folder>` | Planted facts. `make` copies about 60 passages of a Brain, hides one made-up "Örnek" fact in 50 and one trap in 10, and writes `<folder>/files` (to load) and `<folder>/exam/key.yaml` (the key; the load refuses it). The folder must be outside the repository. `score` counts, after the files were loaded into a fresh Brain and read and checked, how many facts were caught, under the right thing and under a wrong thing, where the rest went, and how many traps came back Checked in the caught form. No model call |
| `pnpm engine:links-a <brain> [--sample <n> --seed <n> --sheet <file>] [--undo <task id>]` | The links the Reader's end dates wrote (switch `reader_end_dates`, off). Prints counts: facts with an end date, links, drafts holding one (must be 0), and counts by reason. With `--sample` it writes a sheet of that many links, old fact, new fact and both quotes, with no verdict. `--undo` clears what one Checker run wrote. No model call, no key |
| `pnpm engine:replace <brain> --dry` / `--undo <task id>` | Step (c), the replaced-fact pass (switch `replace_on_write`, off). `--dry` runs only the code part (refusals of the new side, candidate filters, both directions) and prints counts: facts seen, refusals by code, facts that would get a model call, pairs, and what each filter dropped. Nothing is written. `--undo` clears what one replace run wrote. No model call, no key |
| `pnpm engine:replace <brain> --write [--force-off-switch]` / `--sample N --seed S --sheet <file>` / `--traps <file>` | Step (c) with its model call (job `check`, card `workers/replacer.yaml`). `--write` calls once per held fact with candidates and writes the marks, one task and one note. It is refused while `replace_on_write` is false, unless `--force-off-switch` is given (only on a copy Brain). It stops at `max_calls_per_run` or `usd_cap`. `--sample` writes a blind sheet of N marks (no verdict). `--traps` runs the call and the decision on hand-written pairs and prints only `wrong replacement N of M`. Paid: needs the key and a written go |
| `pnpm engine:reading-check --brain <slug> [--files]` | The free check of how files were read and cut, from the stored passages alone: per file format, the text no passage holds (gaps and overlaps), ligature letters (ﬁ, ﬂ), words broken by a hyphen at a line end, soft hyphens, and lines repeated in five passages or more of one record (headers and footers). Counts only, no passage text, no key, no model call (`--files` prints file names, which are customer data for a customer Brain). It is not a full measure: text the reader never kept leaves no trace in a passage |
| `pnpm engine:settle-read` | A one-off for a database from before task R2: every file left `parsed` whose Reader task is done and read every batch (or that has no text) moves to `read`, so its drop settles. The rest stay `parsed` for `pnpm engine:read`. No model call, no migration; a second run moves nothing |
| `pnpm reading:cover <file or folder> ...` | Reads files again with the record service's reader (no model, no database) and counts, per file and in all, the sentences that lie whole inside one passage, the ones cut at a line break (a table cut between rows), the ones not inside, and the characters between passages. Counts only. It checks the cutting of the file as it is now, not a stored Brain |
| `pnpm engine:answer-check --file <questions.yaml> [--brain <slug>] [--n <count>]` | The live check of the Answerer that answers from passages (A6). Asks the first n questions of a measure question file (Q1), each as the file's asker, with the real model, and prints counts only: Known filled, cost and seconds of each answer, refused steps by reason. Needs an open run and the key. It never prints a question, an answer or a source |
| `pnpm engine:run start <name> [--cap <dollars>]` | Opens a run with its own money cap, the line for `<name>` in `config/runs.yaml` (`proof`: 20 dollars). `--cap` takes a lower cap for this window, never a higher one. `engine:read`, `engine:check`, `engine:ask`, `engine:exam run` and `engine:measure` refuse to start with no run open; `--no-run` goes on without one. When the cap refuses a call, the exam and the measures stop at once, say "stopped at the run's cap: N of M answered" and exit 1. While it is open, every model call counts against it, from any command, worker or Brain. At 80 percent the call that gets there writes one step `flagged` and the command prints it. At 100 percent every further call is refused before anything is sent ("run cap reached"), and the loop takes no more tasks of workers that call a model; they wait, queued. One run is open at a time. `stop` closes it: nothing more counts. `show [name]` prints its money: spent, held, cap, percent. No key needed |
| `pnpm engine:exam load <file> --brain <slug> --by <e-mail> [--exam <name>]` | Writes the exam's questions, frozen. `--exam` names the set (brain, team or system; `guard` and `run` default to brain, `load` to the file's `exam:` line). `guard --brain <slug>` checks no passage holds a true answer. `run --brain <slug>` runs the exam through the Answer worker and writes a marking sheet (needs a key; it makes real calls). `marks <sheet> --by <e-mail>` reads the filled sheet back. `key-mark --brain <slug> --exam <name> --file <questions.yaml> --out <folder>` marks the latest answers by the file's `answer_key`, counts on screen and `key-marks.json` (no text) in the folder. It also prints the scoreboard, in all and by kind: right and partly; wrong when answered (filled and not right or partly, out of filled; a filled answer the key did not mark counts as wrong and is counted beside it); refused rightly (absent questions with no Known, out of the absent ones); right passage found (a source quote is cut at its ellipsis only and its file at "+"; a piece under 3 words is joined to the next, a quote under 3 words in all is not checkable and counted apart; all pieces among the passages sent is the headline, at least one piece is beside it); seconds an answer (middle and slowest); dollars an answer (from the run's steps); short searches (answers sent fewer than 20 passages). The passages sent are read from `message.passages` of the answer's latest `sent` step (kind note, target passages); any other shape counts as no sent step and is counted apart. It goes in `key-marks.json` as `scoreboard` Folders in `config/exam-folders.yaml` are never loaded into a Brain by `pnpm file:keep` |
| `pnpm measure run --brain <slug> --file <questions.yaml> --set <name> --by <e-mail> [--compare <result id>] [--paid]` | One measure, one result row (table `measure_result`, page 2 of the plan). It shows the price first (questions times `answer_usd` in `config/measure.yaml`); without `--paid` it runs nothing. `--out` (default a folder `exam` under the system's temporary folder) must be outside the repository and under a never-load folder, checked before anything runs. With `--paid` it refuses when the Brain's exam does not hold the file's questions, or when this Brain's measuring this month plus the price would pass `brain_month_cap_usd` (the house cap `month_cap_usd` is not enforced here yet: the seal shows one Brain at a time), then runs `engine:exam run` (a run with its cap must be open, as there) and `key-mark`, and writes one row (also when the run or the marking stops, with the estimate as cost): counts and marks by question id, cost, seconds, commit, a hash of `config/`. `--compare` weighs it against an earlier row by the keep rule (wins against losses by a sign test, no new made-up answer, no leak; a question that went from right to worse needs a yes) and writes keep, drop or needs_yes. `compare --brain <slug> <old> <new>`, `list --brain <slug>`, `decide --brain <slug> <id> yes\|no --by <e-mail>`. Only ids and counts are printed |
| `pnpm measure brain --brain <slug> --set <M1\|M2\|H\|A> --key <path> [--text <folder>] [--marks <file>] [--unknown-out <file>] [--by <e-mail>] [--how hand\|change\|schedule] [--change <ref>] [--compare <result id>]` | The counting half of the Brain line (S2.2, `eval/brain-line/README.md`). Counts a set a local database has already read, against a key kept outside the repository (a path inside it is refused), and prints each number beside its pass mark from `config/brain-line.yaml`: PASS, FAIL or "no mark"; "wrong" links wait for a person's marks. Writes one `measure_result` row (kind `maker` for M1 and M2, `reading` for H, cost 0). Free: it reads no file into the Brain and calls no model. Reading the set costs money and needs the lead's go. Only numbers are printed: never a name, quote or key line |
| `pnpm engine:measure make --brain <slug> --out <folder>/exam/q1-<seed>.yaml [--seed <n>] [--count <n>]` | Draws about 300 Checked facts (a seed, at most a thirtieth of the count from one file, every kind present) and has the small model write one question for each: half in the fact's own words, half reworded. The file holds real company text, so `--out` must sit under a folder named `exam` or `eval`. `found --brain <slug> --questions <file>` asks, with no Opus call, whether the source fact is among the 40 the Answerer would send. `grid --brain <slug> --questions <file>` scores every cell of the search setting (word weight, k, rewrites, cut words) in one pass: one sort call and one rewrite call a question, counts only, and names the cell it picks (`config/search.yaml` holds the setting). `used ... [--used <n>]` runs the full answer for a seeded few and asks whether a Known sentence names the source. All three make real calls (need a key) |

Every model call goes through `services/access/src/model/`. It takes the model from
`model_route` by job and the price from `model_price` for the day (UTC). Before a call it checks
three caps: the worker's own (`budget.usd` on its card in `workers/`, per run), the run's
(`task.budget_usd`) and the month's (`budget` row `month`, over the calendar month in UTC), and a
fourth while a named run is open (`pnpm engine:run`). Over a
cap, or with no price, it makes no call: it writes the step as `skipped`, stops the task, and opens
a `spend` item in the Queue. It signs in as `hq_access`, like the service.

A call holds its worst case in `task.spent_usd` from just before it is sent until its step is
written, so calls at the same time cannot pass a cap together. Each call is sent once and never
again by itself: a failed call is a `failed` step, and whoever asked decides whether to ask again.
If the step of a billed call cannot be written, the task is set to `failed` with a handover that
says what was billed, and its hold stays counted.

### Search by meaning

Needs pgvector in PostgreSQL (migration 0009). `scripts/db-local.sh start` makes the extension; Docker and CI use the image `pgvector/pgvector:pg16`. The plain owner cannot create it, so on a server you set up yourself run once, as the server's own account: `create extension vector` in the database and in `template1`.

```sh
pnpm meaning:fetch                       # once: BGE-M3 (2.3 GB) from Hugging Face, checked by sha256
pnpm meaning:serve                       # the model on 127.0.0.1:8790 (HQ_MEANING_URL in .env)
pnpm meaning:fill --brain <slug>         # give a Brain's facts and passages their meaning. Safe to repeat
pnpm meaning:shares export <brain> --dir <folder> [--shares <n>]   # cut the passages with no meaning into share files
pnpm meaning:shares work <share number> --dir <folder>   # work one share out: needs no database, only the meaning server
pnpm meaning:shares import <brain> --dir <folder> [--share share-NNN]   # put the vectors back (refuses another model, build or changed text); --share: only that share
DATABASE_URL=<owner url> pnpm exec tsx scripts/meaning-index.ts <brain>   # a Brain's own meaning index, built concurrently (owner only)
```

`config/ask.yaml` holds `tap_next_turn` (default `false`). With `true`, a tap on a question back makes the next turn of the conversation: the same question, asked again with the choice stored. With `false`, a tap is only stored. Nothing asks back by itself yet.

The Answerer uses meaning when `HQ_MEANING_URL` is set and `config/search.yaml` says `meaning: true`. Otherwise it searches by words alone.

### Read one file

```sh
uv run --project services/record python -m record_service.reader <file>
```

It prints what the reader found: the state, the kind, the title, the language, the pages, and
the first passages (`--passages 10` for more). It changes nothing and opens no network.

### Test archives

Fake company archives for scale tests. Every name starts with "Örnek". Nothing here is real.

```sh
pnpm archive:make --size ci --seed 1 --out /tmp/ornek-ci
pnpm archive:verify --out /tmp/ornek-ci --sample 200
```

Three sizes: `ci` (1 company, about 45 files, under 6 MB, in a second), `scale` (2 companies,
about 1,200 files, about 300 MB) and `large` (3 companies, about 3,800 files, about 3.7 GB, with a
scanned PDF of about 930 MiB). `--dry-run` prints the plan and writes nothing. `--jobs N` writes
files in parallel; the bytes do not change. `--companies N` makes fewer companies.

The output has two parts. `<out>/files/<company>/...` is what a company drops on a Brain (one
company folder, one Brain). `<out>/exam/manifest.json` is the key: every file, every planted
fact and personal value with its place, the clashes, updates and duplicates, what each file
should end as, and the named subsets for the speed targets. It sits in `exam/`, which is on the
never-load list, so it is never loaded by mistake. `--out` must be outside the repository, must
not be a never-load folder name, and must be empty or new. Never commit an archive.

The same seed gives the same bytes, except the password PDFs (`"deterministic": false`). Password
Word and Excel files and password ZIPs are not made (see `not_covered` in the key). The code is in
`services/record/tools/ornek_archive/` and is checked by `pnpm check`.
