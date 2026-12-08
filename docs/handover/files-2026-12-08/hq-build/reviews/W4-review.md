# W4 review: research rounds (fresh Opus reviewer, 7 Dec 2026)

Branch `t/W4-rounds` in `/home/user/wt/W4`, reviewed as `git diff origin/main...HEAD` (26 files, +3,858 / -61). Read against `briefs/W4.md`, `agent-rules.md`, the repo `CLAUDE.md` and `docs/contracts/`. No code was changed.

## Checks run

- `pnpm --filter @hq/access test`: 88 files, 1,621 tests passed.
- `pnpm with-db pnpm --filter @hq/access test:db`: 937 passed, 3 failed. The two known `halfvec` ones (`meaning-index-script.test.ts`), plus `meaning.test.ts > meaning_line (0014) > meaning:fill writes null, the line fill writes line-1`. That third one passes when its file runs alone (16/16). It looks like a flake under load next to the `halfvec` unhandled rejection, not W4. The lead should still know it showed up.
- Only the W4 tests (`-t "research rounds"`): 26 passed.
- At scale, printed by the test: cap check (roundSpend over 1,000 tasks) 6.3 ms. Priced call with the cap check inside 37.5 ms. Candidate read 6.4 ms the first time, 4.1 ms the second. Queueing 50 addresses against 10,000 records 28.3 ms.
- `pnpm typecheck` passes. `pnpm lint` (biome ci) passes: 19 warnings, 16 infos, no errors.

## What holds

- **The round's cap is checked under the month's lock.** `reserve()` takes the month's lock and the task's row, then calls `spendOf`. `spendOf` now adds `round` (`roundOf` plus `roundSpend`), and `capsOf` checks it. `roundSpend` counts `greatest(spent, sum of steps) + held` for every task, the same way `spendOf` counts one task. The concurrency test (`test/db/rounds.ts:516`) shows spent plus held never passes a 0.0025 cap, and only one `spend` item is opened.
- **Prices are not taken from the handler.** Searches go through the W3 searcher on the task's own wrapper, `toolPrices` comes from `config/web-search.yaml`, and the model's route comes from `config/models.yaml`.
- **The seal.** Every knowledge read and write in `rounds.ts`, `research.ts` and `search.ts` (record, passage, claim, claim_tie, answer) is inside `inBrain` and names `brain_id`. The `task`, `run_step`, `question`, `section`, `brain` and `queue_item` reads are outside it, which is correct because those tables are not sealed. Step messages hold keys, ids and counts only. The whole-round test checks that the question text is not in the step. The seal test checks Brain A against B's gaps, lookups, addresses and pages.
- **No SQL built from values.** `gapOpen()` puts only parameter numbers into the text.
- **Web text is fenced as data.** It reaches the model only between `=== DATA <nonce> ===` lines, in PLAN, PICK and NEXT and in the Reader's round block. Code keeps only keys from the candidate list and only addresses that were in the results.
- **`later` ends.** `endLater` is guarded like `endRun` and follows the attempts rule of the brief. It raises no event.
- **Loops end.** The walk up is capped at 10 steps. A pass's wait ends after `settle_max_minutes`. The number of passes is capped by depth.

## Findings

### 1. Must fix. Lock-order deadlock between the two refusal paths when a round hits its cap
`services/access/src/data/money.ts:563-570` (with `reserve` at 288-307 and `writeStep` at 489-492).

**What is wrong.** `refuse()` now takes the advisory lock `spend-item:<round>` first, and only then calls `writeStep`, which runs `select … from task where id = $1 for update`. That gives two lock orders for the same task:
- **The reserve path:** month lock, then the task's row (`for update`), then `decide`, `refuse`, and the `spend-item` lock.
- **The cheap early refusal:** `refuseCall` opens a new transaction and calls `refuse`. It takes the `spend-item` lock, then `writeStep` takes the task's row.

The root calls `web.search` four at a time (`searches_at_once`), all on the same task. At the cap, two things can happen together. One call has passed the early check, sits in `reserve` holding the root's row, and is refused by the round cap. Another call is refused early, holds `spend-item`, and waits for the row. PostgreSQL reports a deadlock, either after `deadlock_timeout` or on `lock_timeout`, and one of the two calls throws a raw error instead of returning `why: "cap"`. That error comes through `web.search` and `Promise.all`, so the handler throws and the root ends `failed`, not `stopped`. `stopRoundQueued` never runs, so the queued fetchers and the Readers after them each get funded and refused one by one. The Checker's parallel calls can meet the same cycle.

**Why it matters.** Money stays safe. But the moment the round reaches its cap is exactly when this happens, and the round then ends as a failure with no clean "the round's cap was reached".

**Fix.** Use one order in both paths: the task's row first, then the round's lock. In `refuse()`, take the advisory lock after `writeStep` (which already locks the task's row), or lock the row explicitly before it. Add a test where several calls of one task meet the round cap at once: some pass the early check, some do not. Assert that every refused call answers `why: "cap"` with no error, and that there is one `spend` item.

### 2. Should fix. A pass's questions are written only after search, PICK and queueing, as one step
`services/access/src/work/research-plan.ts:407-441`. The brief, step 7, asks for a `queued` step with `{ pass, questions }` right after PLAN.

**What is wrong.** Only one `queued` step is written per pass, at the very end, after the addresses are queued. Three things follow:
- **A killed take plans again.** A take killed after PLAN, or after the searches, asks PLAN or NEXT again on its next take. A real model may give other questions and other queries. That means new searches are paid for, and the first take's lookups are left unused.
- **Pages can be orphaned.** If the first take queued pages and the second PICK chooses others, the first pages are not re-attached: only pages chosen again by the same task are. Their fetchers and Readers still run and spend under the round's cap. They appear in no pass step's `reads`, so `pages_read` and `new_claims` miss them.
- **Readers can see the wrong questions.** The fetchers exist before the step that names the pass's questions. A Reader that starts in that gap, or after a crash there, reads the previous pass's questions through `roundQuestionsOfTask`, or none at all in pass 1.

The test "taken twice" (`test/db/rounds.ts:1000`) passes only because the fake model answers the same way every time.

**Fix.** Write the pass step `{ pass, questions, searches: {} }` right after PLAN or NEXT, before any search. On a retake, read the questions and queries back from that step. Then write the `reads` once, either as the brief's second step or by keeping "one queued step a pass" and adding a separate note for the reads. The Reader should then read the questions from the plan step, which already exists before any fetcher does.

### 3. Should fix. POST research can overwrite or lose the card
`services/access/src/data/research.ts:91-97, 146-150` and `withOurFields` at 50-74.

**What is wrong.**
- **(a) Lost update.** The card is read at line 92, before the month's lock and without `for update`. It is written at line 147. Two POSTs at the same moment, or a POST beside W6's `research-close` once that writes the card, will lose one side's fields.
- **(b) A card that does not parse is replaced.** In `withOurFields`, a stored card that fails `companyCard` is swapped for an empty card, and that deletes `confirmed` fields. The brief says a `confirmed` field is "never overwritten".
- **(c) Unknown keys are dropped.** zod's default object parse removes keys the schema does not know, so they are gone from the card at the next POST.

I proved (b) and (c) with an untracked script that calls `withOurFields`. A stored card whose `tags` is null came back with `title: null` and the confirmed "Ticaret unvanı" gone. Extra keys (`updated_by`, a field's `source`) were dropped.

**Fix.**
- Re-read `card` with `select … for update` after the lock.
- Start a new card only when the stored one is `null`. When it does not parse, refuse, or leave it as it is and log, rather than wiping it.
- Change the stored JSON in place, or use `.passthrough()`, so unknown keys stay.
- Skip labels that are empty after trimming.

### 4. Should fix, needs the coordinator. The "keyed reads" by address and by title use no index
`services/access/src/data/search.ts:59-62` (`rtrim(split_part(url,'#',1),'/') = any($2)`) and `services/access/src/data/rounds.ts:312-314` (`title = any($2)`).

**What is wrong.** `record` has only `record_brain (brain_id, fetched_at)` and `record_batch`. Neither query can use an index, so both scan every record of the Brain (10,000 in the at-scale test) under the per-Brain fetch lock. The test counts the rows returned (20), not the rows read, which is how the brief worded it. The address query also wraps `url` in an expression, so a future index on `url` could not serve it. It is also case-sensitive on the stored text, so an address stored in another form by an older path is missed and queued again.

**Fix.**
- Ask G5 for `create index … on record (brain_id, url) where kind = 'web'` and `… (brain_id, title) where kind = 'web' and origin = 'lookup'`.
- Go back to plain `url = any($2)`, as the brief says ("the stored url is already the compared form"). If older rows need the expression, normalise them once in a migration.
- Report this in the W4 report as a contract need. It is not a code change in W4.

### 5. Should fix. A cap stop of the root reports "the round's cap" whichever cap stopped it, and nothing tests the root's own cap stop
`services/access/src/work/run.ts:940-950`.

**What is wrong.** Any `StopRun("budget")` of a root runs `stopRoundQueued(…, "the round's cap was reached")`. That includes the root's own worker cap (`budget.usd: 8` on the card) and the month's cap. Also, only the `stop_at_percent` path is tested (`rounds.ts:933`). No test checks that a root stopped by the wrapper also stops its queued children.

On the 8 dollars: a deep round's cap is 40 dollars, but the root's own card cap is 8. The root pays for every PLAN, PICK and NEXT call and every search: 24 questions × 3 queries × 4 passes, up to 288 Claude-engine searches, each a model call with up to `result_tokens_max` input. So a deep round may stop on the root's 8 dollars well before the round's 40. That comes from the brief's card text. The lead should decide whether the card's `usd` should be at least the deep cap.

**Fix.** Pass the refusal's `payload.cap` through `StopRun`, and name the cap that actually stopped the root in the handover. Add a test where the root is refused by the round's cap during a search, and its queued fetchers end `stopped`.

### 6. Should fix. `stopRoundQueued` leaves `waiting` children running
`services/access/src/data/rounds.ts:356`.

**What is wrong.** Only `queued` tasks are stopped. A Reader that the record service started under a fetcher is `waiting` until the loop funds it. A fetcher that was `running` at the stop makes one later. Both get funded from the month and then refused at their first call, one `skipped` step each. The brief says "still queued", so this follows the letter of the brief.

**Fix.** Also stop `waiting` children of the round. Because of the follow-ups that can still arrive, this should be checked again on the root's last take or by the loop when it funds a task. At minimum, record it in the report.

### 7. Should fix. The round's money is read two more times on every model call in the system, and the `spend` item lookup scans every open item
`services/access/src/data/money.ts:149-158, 578-582`.

**What is wrong.** `spendOf` now runs `roundOf` (a recursive walk) for every call of every task, round or not. It runs `roundSpend` for every task in a round, both in `moneyPlan` and again under the month's lock. That is fine at the measured 6 ms. The `spend`-item lookup, `where kind = 'spend' and state = 'open' and payload->>'round' = $1`, has no `brain_id` and reads every open Queue item of every Brain through `queue_open`.

**Fix.** Add `brain_id = $2` (the step's Brain, known from `written.brain_id`) and `task_id in` the round, or key it on `brain_id` and `kind`. Optionally run `roundSpend` only when `roundOf` found a round, which is already the case.

### 8. Note. The no-progress, stop and NEXT rules work, but a pass's questions are compared by exact title
`services/access/src/work/research-plan.ts:298-303, 618-621`.

`round.lookups()` matches `title = any(...)` exactly, while code compares with `sameQuery` (Turkish lower case). So a query that differs only in case ("örnek …" against "Örnek …") is not found and is run and paid again, as a new lookup. Nothing is written twice, but a search can be repeated. Fix: store and compare in one normal form. That is either a lower-cased title column in a contract change, or the searcher keeping the normal form as the title.

### 9. Note. PLAN and PICK are asked twice when the first answer is not JSON
`services/access/src/work/research-plan.ts:219-246`.

The brief says to "ask it once". This is a second paid call on a bad reply. It is reasonable, but the brief does not allow it, so the lead should rule on it. Also, a PLAN that yields nothing throws (line 537), so the root ends `failed`, not `done` with a reason.

### 10. Note. The holes of an "us only" area are never questions, but are counted in `gaps_left`
`services/access/src/data/rounds.ts:166` against `roundCounts` at about line 406.

The candidates leave out `us_only` areas, which is a sensible deviation from "the query in `src/data/brains.ts`". `gaps_left` still counts those holes, the way `brains.ts` does, so a round can never bring `gaps_left` to 0. Gaps in `us_only` areas are not filtered from the candidates at all. Pick one rule and say it in the report.

### 11. Note. `new_claims` counts claims on the round's pages, not claims by the round's tasks
`services/access/src/data/rounds.ts:403`.

The brief says "the live claims written by the round's tasks". The code counts live claims whose `record_id` is one of the round's placeholders. These match today. They differ for orphaned pages (finding 2), which are not counted, and for a later re-read of the same page outside the round, which is counted. Fix: count over the round's task tree (`c.task_id in r`), the way `roundOwnGaps` already does.

### 12. Note. `attempts` grows without limit after one lapsed take
`services/access/src/data/loop.ts:160-172`.

This follows the brief's rule exactly. After one lapsed lease, `attempts` is 2 or more and is never reset. Every later 90-second wait adds one. Nothing fails until a second lease lapses, which then fails the round at once (`MAX_TAKES = 3`). In practice: two crashes anywhere in a round of up to an hour kill it. That is acceptable, but the lead should know it.

### 13. Note. The research note is a `parsed` level-2 record with passages, so Ask and reports can find it as a source about the company
`services/access/src/data/research.ts:121-143`.

Our own instructions ("focus on X, we want to sell Y") become searchable Brain text next to the company's records. The brief asked for "kept as other typed text is", and there was no earlier convention to follow. The lead should decide whether notes are kept out of Ask and the reporter, for example by kind `note`.

### 14. Note. Gaps in the tests
- **`cost_usd` null for a role that may not see money.** There is no reachable role today: `guest` is 403 on Brains, and only `founder` and `engineer` exist. The test says so (`rounds.ts:907-909`). That is fine, but the brief's item is not covered.
- **The round-cap concurrency test** uses root, fetcher and reader. It does not include the root's own parallel searches, which is the case in finding 1.
- **The "taken twice" test** depends on a fake model that answers the same way each time (finding 2).
- **The at-scale test** has no `answer` rows. The gap query joins `answer` on `task_id`, which has no index, so the 2,000-gap case is not measured with answers present.
- **The waiting note** uses the verb `ran`, which events.md describes for the meaning job. A `queued` or `checked` verb with its own target, or `stopped`, would read better on the trace. Cosmetic.

## Brief items: done or not

**Done:**
- The round's cap in `Spend` and `capsOf`, under the lock, with one `spend` item for the round.
- `roundOf` and `roundSpend`.
- Search inside the loop, with `toolPrices`, `tools.web`, a cap stopping the run and a plain failure without `deps.web`. `work-run.ts` is wired up.
- `queueFetches` under the root, with `trigger 'ask'`, `asked_by` and dedupe. The read is per batch, but see finding 4.
- `later` ends.
- `config/research.yaml`, strict.
- POST and GET research, with 400, 404, 409 and 429.
- The handler's PLAN, search, PICK, wait, check and stop rules, and `NEXT` with the round's own gaps.
- The Reader's round part, `question_code`, and the `closes` tie.
- Both cards. The tests the brief lists.

**Done differently:**
- One `queued` step a pass, written after queueing, where the brief asks for a plan step after PLAN (finding 2).
- The address read uses an expression instead of `url = any` (finding 4).
- PLAN and PICK are asked again once on a non-JSON reply (finding 9).
- `us_only` holes are left out (finding 10).
- `new_claims` is counted by page (finding 11).

**Not checked by this review:** that `pnpm workers:sync` was run, because that writes to the database and is outside the diff. `pnpm check` was not run (typecheck and lint were).

## Not from W4
`config/teams.yaml` drops `planned: true` from the plan step. That is correct now that the worker exists.
