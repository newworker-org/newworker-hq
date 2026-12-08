# Run 6: rehearsal without a key, and the run sheet for the first real model run

Written 7 Dec 2026 by a run6 subagent. Code: `origin/main` at `84f393a` (PR 181, H1c merged).
Nothing was written into the repository. No key was looked for, made up or used. No provider was called.
Scripts: `/home/user/wt/run6-tools/` (outside the repository).

## Part 1. The rehearsal, without a key

### What was run

- A fresh database `hq_run6` on the local server (port 54329), owned by `hq`, with `vector`.
  Migrated (27 migrations), seeded, three logins made, `ornek@example.com` added, `pnpm workers:sync` (14 cards).
- The test archive: `pnpm archive:make --size ci --seed 1`. 44 files, 1.5 MB, 123 pages: 5 text PDFs,
  1 mixed PDF, 2 scans, 1 picture, 5 sheets, 4 CSV, 1 slide deck, 5 Word files, password and damaged PDFs,
  3 ZIPs, never-load folders, a hidden file, 1 clash group (5 clashes), 83 planted personal values.
  `ci` already has everything asked for, so no larger size was needed.
- One more Örnek file for the parts upload: a 12 MiB CSV of made-up stock moves.
- The HQ page built (`pnpm --filter @hq/app build`). The access service on port 8796 (development,
  `DEV_SIGN_IN_EMAIL`), the record runner, local file storage in `run6-tools/storage`.
- A Brain "Örnek Yapı" made through `POST /api/brains`. The level 3 switch turned on (`POST privacy`).
- The upload through the HTTP API as the screen does it (`run6-tools/upload.py`): `POST batches`,
  `POST files/seen`, one `POST files` per file, and the 12 MiB file in parts: `POST uploads`,
  `PUT uploads/:id/parts/:n` (8 MiB, four at a time), `GET uploads/:id`, `POST uploads/:id/finish`.
  The screen itself sends parts only for files over 50 MiB.
- `pnpm work:run` with no key. Then the same loop with a fake model provider in the same process
  (`run6-tools/fake-loop.mts`): it records each request the money wrapper would send and then fails
  it on purpose. It never opens a network connection.

### How far a file gets without a model

| Stage | What happened | Time |
|---|---|---|
| Upload | 41 kept (201), 1 copy answered `skipped: seen`, 2 refused `never_load` (`exam/`, `eval/`). The 12 MiB file in 2 parts, then 201 | 10 to 40 ms a file; the parts 85 ms and 44 ms |
| Storage | `GET storage`: 14,040,400 bytes used of 50 GB, level `ok` | |
| Reading (record runner, no model) | 27 `parsed` (Okundu), 11 `skipped`, 3 `needs_ocr`. The 60-page PDF was cut into 2 page ranges and joined. 6 files had personal data found | 41 files in 69 s from the first upload (runner started 14 s late). About 1 to 1.5 s a file, one at a time |
| Reader (needs the model) | Each parsed file gets a Reader task. **Every file stops here.** | |
| Checker, Sorter, Matcher, review summary, Ask, Düzeltici | Never reached: they need facts, and facts need the Reader | |

The ten-page PDF (`Teklif 0001.pdf`) was parsed 26 s after it was kept, 12 s after the runner started.

Against the key's expected end states, every file matched except the four Excel files (finding 1).

### What the API says about waiting

- `GET batches/:id` (the review): `settled: false`, `summary: null`, counts by state
  (`file:parsed 27`, `file:skipped 11`, `file:needs_ocr 3`, `pii 6`, `upload:refused:never_load 2`, `upload:seen 1`).
  It does not say why the files wait.
- `GET files?batch=…&filter=problems`: each problem file with its reason code (`damaged`, `password`,
  `unsupported`, `needs_ocr`, `no_text`).
- The loop: with no key it funds the follow-ups (`queued with 0.25 dollars`) and writes one wait note a
  reason a Brain on one of the Brain's tasks: `model_down` ("waiting: no model key") and, with the switch
  on, `held_back` ("waiting: this Brain holds level 3 text back"). `GET live` shows both steps; the screen
  turns the reason into Turkish (`model bekleniyor`, `kişisel veri modele gönderilmiyor`).
- `GET teams`: 27 queued under Beyin ekibi and also under Araştırma (finding 8).
- `GET month`: `spent_usd 0`, `cap_usd 150`. `GET queue`: empty.
- `POST ask`: `503 {"error":"model_down"}`. `POST changes` (Düzeltici): `202`, and the set shows as
  `proposed` with 0 lines while it waits (finding 6).

### The level 3 switch, with real traffic

With `hold_level3` on and a model "present" (the fake provider), three loop ticks:
- took no task, tried 0 calls (`provider: 0 counts, 0 calls tried`),
- wrote one `held_back` note per tick,
- left all 27 Reader tasks `queued` with `spent_usd 0` and `held_usd 0`,
- and the step table held no step with a model and no step of kind `model` at all.

So held work waits and nothing is recorded as sent. Then the switch was turned off and the same loop
tried 33 Reader calls and 1 Düzeltici call. In those 33 requests every real personal value was masked
(14 phones, 14 e-mails, 12 TC numbers as `[[kind-n]]`); only the 3 planted decoys went as written, as
designed. The people sheet was not in them because of finding 1.

Note: every passage of every dropped file is level 3 (11,797 of 11,797). The switch therefore holds back
**all** model work of the Brain, not only files with personal data (finding 3).

### What the Reader would send (from the 33 captured requests)

Every Reader call: `claude-haiku-5-5`, `max_tokens 12000`, `effort low`, no `thinking`, no `tool_choice`,
the card's instructions as a cached system block. 4,100 to 12,200 characters a request (about 1,400 to
4,000 tokens). The worst case the wrapper holds for one call is about $0.0062. The Düzeltici's first call:
`claude-haiku-5-5`, `max_tokens 2000`, `effort low`.

The Reader cuts the archive (without the 12 MiB CSV) into 35 batches, so 35 Reader calls; about 40
once the 4 Excel files read. The 12 MiB CSV alone is 2,329 batches (finding 9).

## Findings

Numbered. **Must-fix-before-run** means the run would waste its money or could not show what it is for.

1. **Must-fix-before-run. Every Excel file is "damaged" after an upload.** All 4 `.xlsx` files ended
   `skipped: damaged: this Excel file cannot be read (InvalidFileException)`. The same file read
   straight from the archive reads fine (`State read`, 2 pages). The stored copy has no file-name
   extension (`brains/<id>/raw/<sha256>` here; `raw` in `services/record/src/record_service/r2.py`,
   `copy_of`, on R2), the reading child's copy keeps that empty suffix (`reading/isolate.py`,
   `_hand_over`), and `openpyxl.load_workbook` refuses a path that does not end in `.xlsx`.
   It hits production as well. It loses the archive's only clash group (`kg-c1`: Fiyat Listesi 2025
   against v2, 5 clashes), the people list (TC numbers, IBANs, plates) and the summary sheet. Without
   it the run cannot test clashes, Bekleyen or the review's "Seni bekleyen". Fix in the record
   service: give the copy the record's own extension (or open the workbook from a file object).
2. **Must-fix-before-run. A Reader task whose calls fail ends `done` and the file is stuck.** With
   every call failing, single-batch tasks ended `done` with "Read 0 of 1 batches. Kept 0 facts"; the
   multi-batch ones `stopped` after "3 errors in a row". In both cases the record stays `parsed`, no
   task is queued again, the batch never settles and its review is never final. One overloaded or
   timed-out call in the real run leaves a file behind silently. The way back by hand is
   `pnpm engine:read <record id>`. Fix: a run that read fewer batches than it has ends `failed` (or
   queues itself again), so it shows in Sorunlar and can be retried.
3. **Run rule (design; can-wait).** Every dropped file is level 3, so `hold_level3` on stops all model
   work of that Brain. For the run the switch must be off. Whether it should hold only passages with
   personal data is a question for the lead.
4. **Can-wait.** `pnpm work:run --until-idle` stopped after funding 20 of 27 follow-ups: 7 stayed
   `waiting` with no money until the next run. Use plain `pnpm work:run` for the run.
5. **Can-wait.** The wait-note limit (one a reason a Brain) is kept in the process's memory, so every
   new `work:run` process writes the notes again (4 notes after two one-tick runs). On a host that
   starts the loop afresh each time, notes pile up.
6. **Can-wait.** The Düzeltici is accepted with no model (202; the set shows `proposed`, 0 lines) while
   Ask answers 503. After a failed call its handover says "The first call gave no answer (refused)",
   but nothing refused it; the set's note is just "error".
7. **Can-wait. English in API replies.** `400 never_load` carries `"\"eval\" is never loaded into a
   Brain"`; the wait notes' text on Live is English. The screen uses the codes, so only raw readers see it.
8. **Can-wait.** `GET /api/teams` counts the Reader's tasks under Araştırma as well as Beyin ekibi (the
   Reader is in two teams in `config/teams.yaml`), so Araştırma shows 27 working with no research.
9. **Can-wait (keep out of the run).** A 12 MiB sheet gives 11,643 passages and 2,329 Reader batches,
   and the Reader writes one fact a table row. The Reader's card cap ($0.25 a task) stops it early with
   a spend item; the Checker would follow with thousands of facts. No big sheet in the first run.
10. **Can-wait (watch).** `stop_reason: "refusal"` is not handled by name (only `max_tokens` is,
    `work/reply.ts`). Haiku 5.5 has no server-side fallback, so a refused batch reads as "not the one
    form" and is asked once more. Watch the step table for it.
11. **Can-wait (watch).** Haiku 5.5 and Opus 5.5 think by default and thinking counts against
    `max_tokens`. Small caps: `model:try` 256, the Düzeltici 2000, the review's map 3000. Watch for
    `max_tokens` cuts.
12. **Info.** A call that fails without a status is counted at its worst case ("may have been billed").
    That is safe, and it means failures spend the run's cap.
13. **Info.** The parts upload works: 2 parts, `GET` showed `done: [1, 2]`, finish 201, the file read.
14. **Info.** The 3 ZIPs are `skipped: unsupported`, as the key expects today (the screen opens ZIPs).

### Model ids and prices in `config/models.yaml`

Checked against the provider's prices as known on 7 Dec 2026 (no page was fetched; the file's own date
is 26 Nov 2026). Haiku 5.5 $0.10/$0.50 (cache read $0.01; $0.50/$2.50 above 100K tokens), Sonnet 5.5
$2/$10 (cache read $0.10), Opus 5.5 $4/$20 (cache read $0.20), Fable 5.2 $8/$40 (cache read $0.20).
Cache writes at 1.25 times input (5 minutes) and 2 times (1 hour). All agree. No id or price looks out of
date. The request shape suits these models: no `temperature`, no `budget_tokens`, no disabled thinking,
no forced `tool_choice` (all would be refused). Nothing was changed.

## Part 2. The run sheet for the first real run

Do this only after findings 1 and 2 are merged, on a fresh database. The key must already be in the
environment of every shell (`ANTHROPIC_API_KEY`). Every command runs from the worktree.

### 0. Before any call

1. On the provider's console, set a monthly spend limit of 20 dollars on this key (`docs/deploy.md`, step 5).
   That is the second lock.
2. Bring the worktree to the merged main and install:

   ```sh
   git -C /home/user/newworker-hq fetch origin main
   git -C /home/user/wt/run6 checkout --detach origin/main
   cd /home/user/wt/run6 && pnpm install --frozen-lockfile && uv sync --locked --project services/record
   pnpm --filter @hq/app build
   ```

3. A fresh database (never `hq`), then the settings. `run-env.sh` never sets or clears the key:

   ```sh
   PGPASSWORD=postgres psql -h localhost -p 54329 -U postgres -d postgres \
     -c "drop database if exists hq_firstrun" -c "create database hq_firstrun owner hq"
   PGPASSWORD=postgres psql -h localhost -p 54329 -U postgres -d hq_firstrun -c "create extension if not exists vector"
   . /home/user/wt/run6-tools/run-env.sh
   pnpm db:migrate && pnpm db:seed && pnpm db:logins
   pnpm people:add ornek@example.com "Örnek Kişi"
   pnpm workers:sync
   ```

### The caps (d): no more than 20 dollars, without SQL

| Lock | Setting | How |
|---|---|---|
| Provider | 20 dollars a month on the key | the console, step 0.1 |
| The run | 1 dollar for step (a), 15 dollars for step (b). Every call counts, from any command, worker or Brain. At 80 percent one `flagged` step; at 100 percent every call is refused before it is sent and the loop takes no model task | `pnpm engine:run start proof --cap 1`, later `pnpm engine:run stop` and `pnpm engine:run start proof --cap 15` (the `proof` line in `config/runs.yaml` is 20; `--cap` may only lower it). Check with `pnpm engine:run show` |
| The month | 150 dollars (`config/budgets.yaml`, `month`) | leave it: the run cap is lower |
| A task | each card's `budget.usd`: Reader 0.25, Checker 0.5, Sorter 0.5, Düzeltici 1, Answerer 0.5, Reporter 1.5, model-try 0.01 | `workers/*.yaml`, loaded by `pnpm workers:sync` |
| A question | `ask: 0.5` | `config/budgets.yaml` |

1 + 15 = 16 dollars at most, under the 20-dollar lock. Never run two runs: one is open at a time.
Do not edit `config/` for the run; if a lower month cap is wanted anyway, change `month` in
`config/budgets.yaml` in a branch and load it with `pnpm db:seed --overwrite`.

### (a) One call: `pnpm model:try`

```sh
. /home/user/wt/run6-tools/run-env.sh
pnpm engine:run start proof --cap 1
pnpm model:try
pnpm engine:run show
pnpm engine:run stop
```

- What it does: one call, job `read` (`claude-haiku-5-5`), "Say hello in Turkish in three words.",
  `max_tokens 256`, effort low, in a test task of our own Brain with the card's cap of $0.01.
- Measure: tokens in and out (printed), cost (printed, and `spent` in `engine:run show`), seconds (the
  step's `ms`, `measure.sh`).
- Pass: exit 0, a line `claude-haiku-5-5 answered: <Turkish words>`, cost above 0 and well under one cent
  (about $0.0001), the step on `GET /api/live` with the same cost, and `engine:run show` spent equal to it.
- Fail: exit 1 `No answer (…)`. A 401 means the key; a 400 means the request shape (stop and report the
  error text); `(no text)` with a `max_tokens` cut means thinking ate the 256 tokens (finding 11).
  Do not go on to (b) until (a) passes.

### (b) The smallest end-to-end pass on the Örnek archive

1. Open the run for this step:

   ```sh
   pnpm engine:run start proof --cap 15
   ```

2. Start three processes, each in its own shell after `. /home/user/wt/run6-tools/run-env.sh`, with
   logs. Write down each process id: they are stopped by id at the end.

   ```sh
   cd /home/user/wt/run6/services/access && npx tsx src/server.ts > /home/user/wt/run6-tools/fr-access.log 2>&1 &
   cd /home/user/wt/run6 && uv run --project services/record python -m record_service.runner > /home/user/wt/run6-tools/fr-record.log 2>&1 &
   cd /home/user/wt/run6 && pnpm work:run > /home/user/wt/run6-tools/fr-loop.log 2>&1 &
   ```

   The access log must say "Ask runs the Answerer here". Use plain `pnpm work:run`, not `--until-idle`
   (finding 4).
3. The archive and the Brain. The switch must say `false` (finding 3):

   ```sh
   pnpm archive:make --size ci --seed 1 --out /home/user/wt/run6-tools/fr-archive
   B=http://127.0.0.1:8796/api; H='-H content-type:application/json -H sec-fetch-site:same-origin'
   curl -s -X POST $B/brains $H -d '{"name":"Örnek Yapı","kind":"company"}'
   curl -s $B/brains/ornek-yapi | grep -o '"hold_level3":[a-z]*'
   ```

4. Upload (read and sort and check follow by themselves). Note the time and the `BATCH_ID` line:

   ```sh
   date -u +%T; python3 -I /home/user/wt/run6-tools/upload.py $B ornek-yapi /home/user/wt/run6-tools/fr-archive/files/ornek-yapi
   ```

   No `--parts` file: the parts upload was proven in Part 1, and a big sheet costs (finding 9).
5. Watch until the batch is settled and the loop is quiet. Every few minutes:

   ```sh
   curl -s $B/brains/ornek-yapi/batches/<BATCH_ID>
   pnpm engine:run show
   /home/user/wt/run6-tools/measure.sh
   ```

   Read: about 40 Reader calls (Haiku). Check: the Checker on each file with facts (Haiku). Sort: the
   Sorter on checked facts (Haiku); clashes go to Bekleyen. Link: the Matcher runs on its own (no model);
   then, free:

   ```sh
   pnpm engine:match ornek-yapi
   pnpm engine:links ornek-yapi          # a dry count, writes nothing
   ```

6. One upload review: the loop's review round writes the batch summary (Reporter, `claude-sonnet-5-5`)
   at 1, 4, 16, 64 … live facts and once the batch is settled.

   ```sh
   curl -s $B/brains/ornek-yapi/batches/<BATCH_ID>       # summary: lead + notable sentences, changed
   curl -s "$B/queue?brain=ornek-yapi"                   # Bekleyen: the clash group of the two price lists
   time curl -s -o /dev/null $B/brains/ornek-yapi/batches/<BATCH_ID>
   ```

7. One question, as the screen asks it (Answerer, `claude-opus-5-5`; words only, no meaning server).
   The key's fact `f-000037` says 45 days:

   ```sh
   curl -s -X POST $B/brains/ornek-yapi/ask $H -d '{"question":"Çerçeve Sözleşme 2025-07 için ödeme vadesi kaç gün?"}'
   curl -s $B/brains/ornek-yapi/answers/<answer_id>      # until it is finished
   ```

8. One Düzeltici fix (job `fix`, Haiku), approved once:

   ```sh
   curl -s -X POST $B/brains/ornek-yapi/changes $H -d '{"instruction":"Çerçeve Sözleşme 2025-07 için ödeme vadesi 45 gün değil, 60 gün."}'
   curl -s $B/brains/ornek-yapi/changes                  # until the set is proposed with lines
   curl -s $B/brains/ornek-yapi/changes/<set id>
   curl -s -X POST $B/brains/ornek-yapi/changes/<set id>/approve $H
   ```

9. End: `pnpm engine:run show`, then `pnpm engine:run stop`. Stop the three processes by their ids
   (`kill <id>`; the runner gives its task back on Ctrl-C or SIGINT). Keep `hq_firstrun` for reading;
   drop it later as in step 0.3.

If a file stays `parsed` after its Reader task ended (finding 2, if not fixed yet), read it again by hand:
`pnpm engine:read <record id>`.

### (c) What to measure, and (e) what passes

`/home/user/wt/run6-tools/measure.sh` reads the step table (calls, tokens in, out, cache read and write,
dollars, average and longest seconds, by worker and model), the refused and failed steps, tasks and money,
files and facts by state, and the times of the ten-page PDF. `pnpm engine:run show` gives spent and held.

| Step | Measure | Pass | Fail |
|---|---|---|---|
| Read | Reader calls, tokens, dollars; seconds a call; facts kept and refused by reason | about 40 calls, every parsed file `read` or with facts; no task `done` with "Read 0 of"; under $0.50 | a file left `parsed`; refusals mostly one reason; `max_tokens` cuts |
| Check | Checker calls; holds, broken, not sure | most facts `holds`; under $0.50 | many `not_sure` on table rows; facts never checked |
| Sort | Sorter calls; Bekleyen items by kind | the 5 clashes of `kg-c1` as one clash group; risky İnsanlar and Para ve kurallar facts waiting; under $1 | no clash found; every fact waiting |
| Link | `engine:match` and `engine:links` counts | merges of the same thing across files, no wrong merges in a look at ten | 0 merged on 30 files |
| Review | summary edition, its sentences, changed lines; seconds of `GET batches/:id` | Turkish lead and 3 to 5 sentences, each with facts; `settled: true`; the read under 1 s; under $2 | no summary after settled; English text |
| Ask | Answerer calls and dollars; seconds to the answer; Known | Known says 45 gün with the contract as source; under $0.50 (the ask cap) | no source; made-up value; refused for cap |
| Düzeltici | its calls; set lines; apply | a set with the payment-term fact(s), approved, the new fact live, undo offered; under $0.30 | 0 lines; touches other facts |
| Caching | `tokens_cache_read` of the Reader | above 0 after the first call | 0 every call: the cached system block is under the model's minimum, so caching does nothing |

The speed targets of the plan (measured on staging in P1; here only a first look on a laptop):

- First fact of a 10-page PDF on screen within 60 s: from `kept` to `first_fact` of `Teklif 0001.pdf`
  in `measure.sh`. In Part 1 the parse alone took 26 s from the upload, mostly the queue.
- 50 ordinary files at rest within 10 minutes: `ci` has 30 files in `ordinary_50`; take the time from the
  batch's `made_at` to `settled: true`. One loop runs one task at a time and a Reader reads its batches
  one after another, so if this misses, run a second `pnpm work:run` and measure again.
- The review page under 1 s at 10,000 facts: `ci` gives a few hundred; only the read time of
  `GET batches/:id` is taken here.
- A 1 GB file: not in this run.

### What it should cost

Worked out from the 33 captured requests and the batch count, at the prices in `config/models.yaml`.

| Work | Model | Calls | Expected |
|---|---|---|---|
| `model:try` | Haiku 5.5 | 1 | under $0.001 |
| Reader | Haiku 5.5 | about 40 | $0.05 to $0.20 (worst case held: $0.25) |
| Checker and Sorter | Haiku 5.5 | about 30 to 300 | $0.10 to $0.50 |
| Upload review | Sonnet 5.5 | up to 13 an edition, a few editions | $0.50 to $2 |
| One question | Opus 5.5 (and Haiku for rewrites) | 2 to 4 | $0.05 to $0.50 |
| One Düzeltici fix | Haiku 5.5 | 2 to 10 | under $0.10 |
| All | | | **about $1 to $3**; the caps stop it at $16 |

### (f) What from Part 1 must be fixed before the run is worth its money

- Finding 1 (Excel files read as damaged). Without it there is no clash, no people sheet, and the review
  has nothing to put in Seni bekleyen.
- Finding 2 (a Reader task that read nothing ends `done`). Without it one failed call loses a file without
  a word, and "at rest" and the review are never reached. If it is not fixed, the run can still go, with
  `pnpm engine:read <record id>` by hand for each stuck file.
- And one rule, no code: the Brain's level 3 switch off (finding 3).

Everything else can wait.
