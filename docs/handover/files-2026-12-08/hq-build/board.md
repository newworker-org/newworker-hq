# HQ v1: the board

One row per job. A lead updates the state the moment it changes; a thread starts from `plan.md`, this page and its brief. States: waiting (for a job or for esad), ready, building, review, CI running, done. Size: S under half a day, M a day, L two days or more. Briefs go in `hq-build/briefs/<id>.md`.

Branch per job in `newworker-org/newworker-hq`: `t/<id>-<short-name>`, one PR. Since 6 Dec 1:57 AM the lead merges a PR that is finished, reviewed by a fresh reviewer and green; esad does not need to approve.

State column corrected 7 Dec 2026 2:00 PM UTC against merged PRs 127 to 195 (fourth "Continue the HQ v1 build" controller). Earlier: last updated 6 Dec 2026 (phase two controller, thread "Build HQ v1 phase two"): wave 1 = B3b, F1, F2, F3 merged (PRs 141 to 144); wave 2 = B4A, B8A, T7, B1c merged (PRs 145 to 148), main 2c859cc. Hand-over 6: `../hq-handoff/2026-12-06-hq-v1-build-handoff-6.md`. Phase one done: PRs 128 to 139 merged; G5 PR 140 merged (main 9d1c474). Phase two brief: `../hq-handoff/2026-12-06-hq-v1-build-handoff-5.md`.

## Ground

| Id | Task | Needs | Who builds | Size | State |
|---|---|---|---|---|---|
| G0 | Planning pack: plan, board, contracts, gold drafts | | lead | | done (go 5 Dec 19:39, final plan 6 Dec 1:54) |
| G1 | Contract PR: migrations 0016 to 0018, contract pages, `packages/contracts`, seal probes for new tables | esad's yes on contracts-v1 | Sonnet, Opus reads | L | done: PR 127 |
| G2 | Staging: second Worker, Neon branch, Access, deploy from any branch to staging only; click-by-click guide | esad's accounts | Sonnet | M | done: PR 128 merged 6 Dec |
| G3 | Deploy main to the live HQ (applies 0015); add Alp | | esad | S | waiting on esad |
| G4 | Gold sets corrected; exam loaded into our Brain's exam tables; research gold kept private | esad and Alp | lead and esad | S | waiting on esad |
| G5 | Contract PR 2: all 24 changes in one PR (new migrations, contract pages, `packages/contracts`, a seal probe for every new column). The only job that touches contract files | esad's yes (given 6 Dec) | Sonnet, fresh Opus reads | L | done: PR 140 merged 6 Dec (main 9d1c474) |
| P0 | Generator of Örnek test archives: thousands of files, PDFs, sheets, slides, scans, planted clashes and personal data | | Sonnet | M | done, PR 139 merged 6 Dec |

## Brain

B3b (S): done, PR 141 merged. Group proposals built but OFF until W6 re-records the measure guard in model.test.ts.
B1c (S): phase calls, done: PR 148 merged. Auto-tick writers: p0-dis-beyin W6, p0-not B7, p2-paket and p3-yukleme B2b, p4-sinav B9, p1-hesap no job yet, p3-sorular source for the lead to define.

| Id | Task | Needs | Who builds | Size | State |
|---|---|---|---|---|---|
| B1a | Frame in the app: top bar with Brain picker, tabs by scope, counts; rail that opens on hover | G1 | Sonnet | L | done: PR 132 merged. Bugün is a 'soon' page until a real one exists |
| B1b | Frame: side zone pinned or tucked, strip and deck (Şimdi, Sırada, Sorunlar), small company card always on screen, phases for newworker only | B1a | Sonnet | L | done: PR 134 merged 6 Dec |
| B2 | Upload: the two calls, Ekle panel over the Map with Geldi, Okundu, Ayrıldı, Anlaşıldı | G1 | Sonnet | M | done: PR 135 merged 6 Dec |
| B3 | Sorter: five kinds wait in Bekleyen, the rest live as onaysız, spot check capped at 10 a review; `needs_you` to Bekleyen | G1 | Sonnet | M | done, PR 138 merged 6 Dec |
| B4 | Sheets: thing, bilgi, source; fix by hand | B1a | Sonnet | L | done: PRs 145, 150, 171, 173 |
| B5 | Types: core file, first packs, Reader and Matcher set `thing.type`, group proposals, the left panel area, group, thing | G1 | Sonnet | L | done, PR 136 merged 6 Dec. Group proposals turn on after G5 |
| B6 | Reports: `reporter` card, the report page at three levels with Bilmediklerimiz, rewrite trigger | B5 | Sonnet | L | B6A reads done: PR 190. B6B writer and trigger, B6C report page: ready (brief B6.md) |
| B7 | Toplantı: paste or upload, Debriefer card, one approval, graded | B8, T7 | Sonnet | M | waiting |
| B8 | Bekleyen: fixed approval form, a reason on every rejection, clash groups decided once, decide in place | B1b, G5 | Sonnet | M | done: PRs 146, 151, 160, 168. Screen walk B1, B2 still open (screen wave lane 1) |
| B2b | Upload review "Bu yükleme Beyne ne kattı" (layered, eleven kinds, at most ten decisions, opens while reading) and the preflight | B2, B3, B8, G5 | Sonnet | M | done: PRs 152, 154, 182, 192 (summary at level 3) |
| B10 | Düzeltici and file actions, each a change set approved once and undone once | B4, B8, G5 | Sonnet | M | done: PRs 153, 155, 163, 169, 178. Screen walk S1 (Düzeltici from a fact's sheet) open |
| B9 | Load our real documents into our Brain; run the exam with context lines on, then off; record the score | B2b, F2, G4 | lead | S | waiting |

## Big files

| Id | Task | Needs | Who builds | Size | State |
|---|---|---|---|---|---|
| F1 | Upload in parts with resume (8 MiB, four at a time, files up to 2 GB), ZIP opened in the browser, background queue | B2, G5 | Sonnet | M | done: PR 144 merged 6 Dec |
| F2 | Reading in page ranges side by side; page and position on every passage; reader at standard-1, up to 3 at once | G5 | Sonnet | L | done: PR 143 merged 6 Dec (pii joined with F3) |
| F3 | Personal data finders at the door, masked in anything shared | B2 | Sonnet | S | done: PR 142 merged 6 Dec (no cards: contract has no `card` kind) |

## Web

| Id | Task | Needs | Who builds | Size | State |
|---|---|---|---|---|---|
| W1 | Compare search providers; esad picks | | Sonnet research | S | done: Serper first, Claude web search as fallback (`research-flow.md`); bake-off on staging once the key is in Cloudflare |
| W2 | Fetcher in the record service: pages and PDFs, robots.txt, pace per site, AI-addressed text flagged, never LinkedIn or Instagram | G1 | Sonnet | L | done: PR 130 merged |
| W3 | Searcher with the picked provider; `found` steps with price | W1, W2 | Sonnet | M | done: PR 133 merged 6 Dec |
| W4 | Research rounds: `research-plan` card, depth, holes first and Bilmediklerimiz, skip read pages, loops for gaps | W3 | Sonnet; card text by lead | L | done, PR 137 merged 6 Dec |
| W5 | Start window and "Bir tur daha": depth, instructions, card fields, Sunum tick (Standart, Derin) | W4, B1a | Sonnet | M | W5A done: PR 189. W5B start window, W5C rounds and Bir tur daha: ready (brief W5.md) |
| W6 | Close of a round: card filled, pack picked, groups proposed, first report frozen, graded | W4, B5, B6, T7 | Sonnet; card text by lead | M | waiting |
| W7 | Grade on ADASTEC, IDEMA, Akhan Un against hand research; tune; record on the board | W6, G4 | lead | M | waiting |

## Workbench

| Id | Task | Needs | Who builds | Size | State |
|---|---|---|---|---|---|
| T1 | `config/teams.yaml` for Araştırma, Toplantı, Sunum, Beyin ekibi; team reads. Marks AR, TO, SU, BE | G1 | Sonnet | S | done: PR 131 merged 6 Dec |
| T7 | Rubrics on cards and a grader in its own context for Araştırma, Toplantı, Sunum | T1, G5 | Sonnet | M | done: PR 147 merged 6 Dec |
| T2 | Team window: floating, up to three, Sohbet and İşler tabs, few details | T1, B1a | Sonnet | L | waiting |
| T3 | Task trace: steps by station, time, stops; money folded, newworker only | T1 | Sonnet | M | waiting |
| T4 | Card editor: versions, approve in Bekleyen, "Test on the gold set" (dry run); a rejection with its fix becomes a gold case | T1, B8, G5 | Sonnet | L | waiting |
| T5 | Analiz: quality per week, where it goes wrong, money (the E7 measures) | T3, T4 | Sonnet | M | waiting |
| T6 | Pause from Sorunlar and the team window; Archive a Brain | B1b | Sonnet | S | waiting |

## Sunum

| Id | Task | Needs | Who builds | Size | State |
|---|---|---|---|---|---|
| S1 | The kit from the approved Adastec PDF: fixed pages and the slots the Brain fills | the PDF | Sonnet | M | done: PR 129 merged |
| S2 | `deck` worker: fills the slots from checked bilgi, Fable critic pass, PDF drawn in the access service (Cloudflare Browser Run, C9), graded against the Sunum rubric; the kit's `deck:check` tells the worker which slot overflows | S1, W6, B6, T7 | Sonnet; card text by lead | L | waiting |
| S3 | Outputs: kept, approved in Bekleyen, frozen | S2, B8 | Sonnet | S | waiting |
| S4 | Share link with code, five days, extend, the prospect's page `/p/<token>` with its closing questions | B6 | Sonnet | M | S4A guest door done: PR 191. S4B links, S4C prospect page, S4D Paylaş, S4E Cloudflare: ready (brief S4.md); S4E has two steps for esad |

## Launch

| Id | Task | Needs | Who | State |
|---|---|---|---|---|
| P1 | Speed and scale run on staging with P0's archives; every speed target in `plan.md` measured | G2, F1, F2, B2b | lead | waiting |
| L1 | Go-live list on staging: probes, gates, caps, pause, backup restored, failures in Sorunlar | all lanes, P1 | lead | waiting |
| L2 | esad's demo on staging | L1 | esad | waiting |
| L3 | Merge to main, deploy, two weeks of real use; daily digest at 18:00 | L2 | lead | waiting |

## Waiting on esad

- Staging accounts (guide is in PR 128) and the deploy of main (G3)
- Alp's address
- The Serper key in Cloudflare as `HQ_SERPER_KEY` on hq-access, once staging is up
- Gold sets (G4): the three disagreements in `gold/exam-newworker-v0.md`, the research grading set in `gold/research-INDEX.md`
- One number: the storage allowance per package, in GB

## Logged for later (from the G1 review, 5 Dec)
- An approved or sent deck is not frozen yet (S3 should freeze it like a report).
- A room edition does not record who approved it (`frozen_by`); B-lane report task.
- `report.scope_key` for a thing is not checked to be a thing of the same Brain; B-lane report task.
- CI check took close to its 10 minutes; raised to 15 in PR 127. Look at speeding it up if it passes 12.
- The seed could add a core or pack key that a Brain's own type already uses; the seed should refuse that.
- Next contract PR (needs esad's yes): `record.meta` keys from W2 (`http_status`, `final_url`, `content_type`, `duplicate_of`, `detail`, `ai_addressed`, `ai_lines`, `ai_hidden`, the new `reason` words); the team list rules now in `docs/teams.md` (T1) move into api.md C6. (These are changes 2 and 3 of G5.)
- W2 extractor is the standard library (lxml would change how openpyxl reads Office files); compare with trafilatura after W7 grading.
- Sales documents E1 (counting rule), M9 (Tanıtım numbers), M5 (demo script) and M7 (glossary) go to a sales thread, not this one.
- Spot check capped at 10 a review (B3), kept per Brain as an accuracy number.

## Logged in phase two (6 Dec)
- Contract needs for the coordinator and esad (none blocks): intake.md Sorter line; data.md change_kind "in the statement that sorts" (live facts need a second statement); keyOfLabel dash/underscore wording; upload name regex should refuse NUL and `/`; abort of a closed upload answers 409 `upload_closed` (api.md lists only 404); `record.meta.sha256_claim` as a safer hash channel than R2 metadata; `card` in PII_KINDS; index `claim (brain_id, to_id)` for relations; sheet additions (fact origin/replaces/replaced_by/about, paged facts on a thing sheet, paged pages on a source sheet); queue line `other_claim_ids`, a list `total`, a single item's note; meeting grade with neither report_id nor output_id; phase null 404 and repeat tick wording.
- Question for esad: the Reader sends passages holding personal data to the model provider.
- P1 must check on staging: `x-amz-meta-sha256` comes back on an R2 S3 GET; P0 `large` (600-page PDF) through F2.
- P0: `archive:make --size scale` fails with default jobs (FileNotFoundError on a `.part` file); `--jobs 1` works.
- B10: a hand fix does not carry the old fact's ties (a hole can reopen, a clash item stays open).
- W7: the Debriefer and the grader both run on Opus (self-grading risk).
- Local tests share one database: record-service tests_db failed 6 to 7 tests when four builders ran at once; pass alone. Never use `git stash` in worktrees (one stash is shared; it mixed F1 code into B3b once, caught and cleaned before push).
- **Investigate first in wave 3 (B8A, merged as PR 146):** `test/db/queue.test.ts` "a group decision and a decision on one of its items at once leave the facts agreeing" failed once in 7 local runs (run beside sheets.test.ts, 6 Dec 07:50 UTC); passed 6 times. Either a real race left in decideGroup/decideItem or a timing assumption in the test. Get the failing assertion, do not loosen the test.

## Logged in wave 3 (6 Dec, controller of "Build HQ v1 phase two wave 3")
- B8A concurrency test: not a race. Every failure was `Test timed out in 5000ms` (4 of 42 local runs); the test takes 4.4 to 5.5 s. PR 149 gives it 30 s.
- New flake seen once in CI (PR 149, run 47627259436, 08:32 UTC): `test/db/loop-upkeep.test.ts` all three tests timed out (the first at 60 s, "one tick folds a Brain with more than 1,000 deltas", the next two at 5 s, likely a knock-on). Main at 2c859cc passed the same suite. Re-run once; if it comes back, investigate the fold tick for a lock wait.
- Local setup in a fresh container: `sudo apt-get install -y postgresql-16-pgvector`, then `create extension vector` as postgres in `template1` and `hq`, then migrate, seed, logins.
- Wave 3 merged (6 Dec): PR 149 (test limits), 150 B4B, 151 B8B, 152 B2bA. Open at hand-over: 153 B10A, 154 B2bB; B10B built, reviewed, fixed on `t/B10B-duzeltici` (bundle `B10B.bundle`), PR after 153.
- Contract wording needs added in wave 3: claim reply lacks `origin`/`replaces` (the "Elle düzeltildi" mark is lost on reload); queue `total`; the batch report's `changed` list (LISTS_IN_BODY off); the pair of an update (no link from an `updated` fact to the older one); queue `batch=` filter and rank; a read of a drop's facts; a server preflight estimate; `ReportView.lines` in api.md vs api.ts; `countsReply` spot right/wrong; `fileLine.area`; `record.summary` has no writer; the deferred `report_cites_linked` check cannot pass for the access service (B2bA makes it immediate inside the write; B6 will meet it); B10 `unique (brain_id, sha256)` keeps a removed file from coming back (needs a partial index `where removed_at is null`); Düzeltici in worker.md and a `fix` job; change set stale-line and undo rules; `upload.replaces` column; POST changes refusal status for the per-Brain fix limits (B10B answers 409 `too_many_fixes`; api.md lists no 429).
- B10B choices to know: judge calls grouped by level; a new fact keeps at least the replaced fact's level; card time 5,400 s (212 calls at 25 s); per Brain at most 2 fixes preparing and 20 a day; the asker's view is level 4 on the real route today, as Ask's.
- App audit of 6 Dec: `/mnt/project-files/hq-audit/2026-12-06-app-audit.md`. Blockers: the Map's `place()` is quadratic (3,000 things hang ~2 min), clash decisions are blind (no old vs new, no undo), no "waiting for the model" state. Put these and the English-on-screen fixes first in wave 4.

## Logged after hand-over 8 (6 Dec night, controller of "Continue the HQ v1 build")
- PR 173 H3e merged after a fresh review (5 should-fix, all fixed). Main b0d3e9a.
- Check tool: `hq-build/tools/hq-check.sh` (setup, fast, full, batch). Local PostgreSQL 16.16 with pgvector 0.8.7 from apt.postgresql.org: the two `meaning-index-script` tests pass locally now.
- Whole check alone takes 8 minutes on this machine (4 cores). Never run two whole checks at once.
- Tests on main that cannot be trusted (fix first): `test/db/duzeltici.ts:1168` always red (pins index names; the planner uses `claim_about_live` since 0025); by chance in `model.test.ts` (Q1 measure `filled.ok`, Düzeltici eval 5 s limit, hold sweep at 1533 and 1568) and `review.test.ts:1165` (model calls 0, expected 4): they share the month budget row with other files in one scratch database; clock time in `apps/hq/src/map/place.test.ts:360` (400 ms limit, 470 measured).
- `pnpm check` stops at its first red step, so a red step 5 hides step 8.

## Wave 5 (6 to 7 Dec, controller of "Continue the HQ v1 build")
- esad 6 Dec 11:39 PM: go on the proposed order; repo stays public until customers start (his call); "give the best calls". The removed-file change is still NOT allowed (needs his words).
- Merged, each fresh-reviewed (a second review on privacy and large fixes), on GitHub's green check: 174 N0 real company names out of main; 175 H3b Brain card `holes`, `hold_level3`; 176 H2 storage 50 GB (lock per Brain, re-check at finish); 177 H1b identifiers masked before every model call (parity fixture with the Python finders, split blocks, citations); 178 B10D change screens; 179 T0 and 183 T0b trustworthy tests (ten files and the queue scale test get a database of their own); 180 H3f team counts; 181 H1c level 3 switch (held work waits and runs again); 184 C0 a timer cleared on unmount. 182 A3C upload waiting words: last to merge.
- How it ran: builders (Sonnet; Opus for T0 and privacy fixes) from briefs plus `agent-prompts/builder-common-2.md`; reviewers (Opus) with `reviewer-common-2.md`; fixers with `fixer-common-2.md`; local `tools/hq-check.sh fast`, GitHub judges the whole check. 86 review findings across 11 pull requests, all ruled.
- Contract needs gathered (for one contract PR, needs esad's yes): `storage_full` in REASON_CODES and under finish in api.md; an idempotency key on `POST changes`; lapsed tasks in the team counts; indexes `queue_item (task_id) where state = 'open'` and `task (worker, state)`; the fixed text of the loop's held-back wait note; a hash read for seen files (A3 need 1).
- For the board: `openTotal` runs one query per Brain (global 100th page 144 to 150 ms over 319 Brains, budget 100 ms). `ask.test.ts` "GET /api/live/today" failed once on GitHub beside other files (line 836, 4 lines for 2): watch. A held Brain stops all its model work, because no caller states a level yet. Where the level 3 switch sits on a desk screen is esad's call (shots/H1c/).
- Still open from before: H3e leftovers none; S10 Git search; S14 wording; minors M1, M4, M5, M10, M11, M14, M15, M16, P1, P3 to P6; PRs 125 and 126 (126's branch names real companies in a public repo; deleting it needs esad's yes).

## Wave 6, first real model run (7 Dec, controller of the third "Continue the HQ v1 build" thread)
- esad 7 Dec 11:42 AM: model key is in the cloud environment as `CALUDE_API` (typo; `run6/tools/run-env.sh` maps it to `HQ_MODEL_KEY` in the shell only). "do the tests". 11:44 AM: YES, a call that never connected costs 0 (Money rule 4 third case; text change still goes in the contract PR).
- PR 187 merged (d43b3cb) after fix round 3 (cf5e3e7) and a fourth narrow review `reviews/R2-review-4.md`: 0 must, 1 should NOT fixed, ruled follow-up: `fail.ts` config-400 match is now narrow, so three real setting errors (max_tokens vs thinking.budget_tokens, temperature with top_p, unexpected anthropic-beta header) fail the task instead of waiting. Failing is the safe side and we send none of those; add the phrases with a test row each after checking the API's error wording.
- Run tools rebuilt and kept: `hq-build/run6/tools/` (run-env.sh, rehearse-env.sh, upload.py, measure.sh, start.sh, stop.sh). Result table: `run6/first-run/measure.txt`.
- THE RUN (main + PR 187, Örnek archive `ci` seed 1, database hq_firstrun, cap 15): total cost 0.136 USD, 105 model calls, 0 refused or failed steps. 41 files kept, 31 read (4 Excel read now), 224 facts, batch settled 5 min after upload, all tasks done 7 min after upload. Reader 45 calls 0.041; Checker 30 calls 0.018; Sorter 24 calls 0.013; Ask (Opus) 0.063, right answer 45 gün with both contract versions as sources, 4.6 s; Düzeltici 0.0006, one replace line, approved, new fact live, old superseded. Bekleyen 69 items: 13 clash, 31 risky area, 3 low confidence, 3 spot checks.
- FAULTS FOUND, no task yet:
  1. MUST: the upload review summary is never written. `data/review.ts` factsOfFiles takes only `sensitivity <= 2`, and every fact of a dropped file is level 3, so the last edition's Reporter task fails with "the drop has no facts to write a summary from yet" (two running editions end "no sorted fact yet"). `GET batches/:id` summary stays null. Needs a ruling: which level may go into the summary (masked text of level 3?) or why every dropped fact is level 3.
  2. Speed: first fact of the 10-page PDF came 141 s after upload (target 60 s). Parse took 17 s; the wait is the single loop doing one task at a time.
  3. Caching: Checker and Sorter calls read 0 cached tokens (Reader's cache works). The shared instructions are probably under the model's minimum or not marked.
  4. Ask answered from passages; `facts: []`, `used: 0` on a question whose fact is waiting in Bekleyen. Right by the rules, but the answer shows no fact link.
  5. The run sheet's Düzeltici test line cannot match: the payment-term facts are `proposed` (risky area Para ve kurallar and clash), so the set ends `failed: no_match`. Right behaviour; the screen should say why. Tested on a live fact instead.
  6. To check: 61 live facts stay `draft` with no change kind; 29 of them are "not stated in the source" notes. Are the other 32 skipped by the Checker on purpose?

## Clean-up after the first run (7 Dec afternoon, same controller)
- esad 7 Dec 12:39 PM: "do what you think is the best for the prs"; YES the upload summary may use level 3 facts (identifiers masked on the way to the model); go for clean-up and the screen walk; report after important steps, say what is next, WAIT for his go.
- Merged, each fresh-reviewed, on GitHub green: 189 W5A, 190 B6A, 191 S4A guest door (second security look `S4A-review-2.md`), 192 R3 upload summary at level 3 (`R3-review.md`), 193 H1d mask catches touching identifiers in TS and Python (`H1d-review.md`, `-2.md`; first build was too slow, rewritten as one walk: 2,000 chars under 9 ms worst case), 194 L1 loop runs `HQ_WORK_SLOTS` tasks at once, default 3 (`L1-review.md`, `-2`, `-3`; advisory lock in findOrMakeThing and proposeGroups; stop gives 30 s grace then cuts calls, which cost their hold), 195 T8 two chance tests (ask 429 pause; reports scale test limit 60 s). PRs 125 and 126 closed. No open PRs.
- Could NOT delete PR 126's branch `claude/project-thread-5inwuq` (the proxy refuses ref deletes); a bundle is in `hq-build/bundles/pr126-handover-pack.bundle`. esad must delete it on GitHub himself. Note: a closed PR's commits stay readable on GitHub at refs/pull/126 while the repo is public; only making the repo private (or GitHub support) hides them.
- Screen walk with real data: `/mnt/project-files/hq-audit/2026-12-07-screen-walk.md`, shots `hq-build/shots/walk-dec07/` (101). 4 blockers, 13 serious, 14 minor, 6 polish. Proposed to esad, WAITING for go: one wave in 3 lanes (Bugün and Bekleyen grouping and naming; words and numbers incl. Geçmiş, counts, one wording pass; broken flows: Düzeltici from a fact's sheet, Tekrar, reload during upload, phone clash cards, Git search), then the walk again.
- Follow-ups logged, no task yet:
  - HIGH, privacy: a single identifier glued to an ordinary word or number still leaks in the mask and in `personal.py` (IBAN then an amount, phone then an extension, `Tel0528…`); e-mail followed by "-" (medium). Was on main before H1d. Do before real documents go to a model.
  - Stored `passage.pii` of files read before H1d is not re-scanned.
  - Money: on main a process killed mid-call lets the hold sweep set that hold to 0 (`services/access/src/data/money.ts:448-470`), against Money rule 4.
  - Every dropped file stays level 3 for ever: the file Sorter call is not built (`data/uploads.ts:404`, migration 0002 lines 97-110). Share links and customer reports can show nothing from a dropped file until it is. First task of the prospect path.
  - S4E list: a Cloudflare rate-limit rule on `/api/p/*` (guest pool of 4 can be filled by one link holder); scrub is slow on long glued text (250 ms per 1,000 chars).
  - B6B: a report try that ends done without writing keeps its place; after 23 such tries a scope is blocked (`B6A-review-2.md`).
  - R3: in a held Brain a drop whose last edition ended with nothing left never gets a summary later. Today every signed-in person counts as level 4, so the asker-level guard stops nobody.
  - L1: `notSent` path has no test; Node listener-limit warning with 4+ slots; a run-cap stop ends up to N tasks for good (as one task on main); first fact under 60 s not yet measured on a real drop.
  - R2: `fail.ts` narrow config-400 match (see Wave 6 note).
  - Run findings 3 to 6 of the first run (caching for Checker and Sorter, Ask fact link, Düzeltici no_match wording, 32 unchecked draft facts) are still open.
- Proof run on merged main f220669 (database hq_run2, same archive, 3 slots): first fact of the 10-page PDF 50.5 s after upload (was 141 s; target 60), batch settled 2.5 min after upload (was 5), the summary IS written (Reporter, Sonnet, 4 calls, 0.02 USD), 0 failed steps, about 0.10 USD. Numbers: `run6/first-run/measure-run2.txt`.

## Wave 7 (7 Dec evening, fourth controller of "Continue the HQ v1 build"; hand-over 11)
- esad 7 Dec 5:07 PM: go; PC sizes only, no phone work; clean screens, few words; 20 USD key limit confirmed; keys in Cloudflare; repo public until most work is done; first test = Brain plus Araştırma.
- Merged, each fresh-reviewed with a fix round (second look on 197, 198, 199): 196 SW2 Geçmiş and counts, 197 SW3 flows, 198 SW1 Bugün rows, 199 SW4 mask (glued identifiers), 200 CI cap 25 min. Main 1aa804c; its check was red once on two tests that look like chance (re-run started 9:38 PM; see hand-over 11).
- Open, reviewed, rulings in `reviews/wave7-batch2-rulings.md`, fix round not started: 201 W5B, 202 SW4b, 203 SW6, 204 B6B.
- Briefs written, not started: SW5 (clean look). No brief yet: W6, the Sorter's level per file. Briefs exist: B6C (B6.md), W5C (W5.md).
- Contract needs, chance tests and open points of the wave: hand-over 11.

## Wave 7, second half (7 Dec night, fifth controller; hand-over 12)
- esad 7 Dec 9:37 PM: NO screen walk and NO picture tour; he reviews on the real app. Focus: the first internal test.
- Merged, each fresh-reviewed, fix round and second look: 201 W5B start window, 202 SW4b mask leftovers (grouped IBANs any case, "(+90)", cheaper walk; ends the finders timing red), 203 SW6 answer quality (Checker rule in the card, cache minimum in config), 204 B6B report writer (100,000-fact scale test, neutral group label above the fact's level), 205 T9 chance tests (letter fence everywhere: a hex fence was masked as a phone 1 time in 900, a real fault), 208 SW5 clean look part 1.
- Open: 206 W5C and 207 B6C (fixed, waiting green), 209 W6A and 210 SL1a (reviewed, rulings in `reviews/wave7-batch3-rulings.md`, fix rounds not started). Briefs written: W6.md (A, B, C), W6-card-prose.md, SL1.md, T9.md.
- State column: W5 done when 206 merges; B6 done when 207 merges; W6: A built, B ready, C waits on a ruling (which facts are for the room).
- Details, chance tests still red, contract needs: `hq-handoff/2026-12-08-hq-v1-build-handoff-12.md`.
- 8 Dec 2:20 AM: also merged 206 W5C, 207 B6C, 209 W6A, 210 SL1a. No open PRs. Main 4dfeb56 (check running at hand-over). W5 and B6 are done; W6: A done, B ready; SL1: a done, b needs the contract PR.

## Wave 8, first part (8 Dec 2:04 to 6:05 AM Istanbul, sixth controller; hand-over 13)
- Merged, each fresh-reviewed with a fix round: 211 W6B, 214 T9b, 213 SW5b lane 1, 212 SW5b lane 2. Main ebd1853.
- Real-model research rounds: `run7/research-round-1.md`, `-2.md`. One must (namesake site fills the card) and six smaller faults: brief `briefs/R4.md`.
- Open at hand-over: 215 R4 lane A, 216 R4 lane D (fixed, checks running). Not started: R4 lanes B and C.
- State column: W6 A and B done, C waits on the room rule; T9b done; SW5 done apart from lane 2's Map, sheets and Ekle pass; R4 in progress.

## Wave 8, second part (8 Dec 6:05 to 9:05 AM Istanbul, seventh controller; hand-over 14)
- Merged: 216, 215, 218, 217 (R4 done), 219 S4B, 220 S4C. Main f0d2ac8e.
- Proof round 3 (`run8/research-round-3.md`): card from files only, grade passed, 0.64 USD. esad told main is ready for his deploy.
- State column: R4 done; S4 A, B, C done, D and E next; W6C and SL1b wait on the contract PR.
