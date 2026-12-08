# Review of PR #190, `t/B6A-report-reads` (head 14ab5ec), against brief B6 Part A

Read: the brief (Part A and the shared rules), `CLAUDE.md`, `docs/contracts/api.md` ("Reports (C4)", "Groups"), `data.md` ("Levels", "Reports and outputs"), and the diff `origin/main...HEAD` (8 files, +1073). No test was run; findings are from reading the code against the schema and the existing data modules.

## Must-fix

None.

## Should-fix

1. **should-fix (brief gap, for the lead before B6B/B6C ship): `services/access/src/data/reports.ts:239-248` (`queueReport`, "every try used").** Three tries of edition `n` that end without writing that edition block the scope for good. After that, every ask, and every later round that uses `queueReport`, gets the third task's id back and writes nothing, because `n` only moves when an edition is written. Two ways to hit it:
   - **From now until B6B merges.** `POST reports` is live, but `reporterHandler` throws "B6 builds this scope" for these scopes (`work/batch-report.ts:82`). Three asks for a scope (through the API or the new client function) fail three tasks, and that scope's edition 1 stays blocked after B6B lands.
   - **After B6B.** B6B's handler ends a task **done** without writing in three cases: "nothing to write yet" (no facts), "the scope is no longer in this Brain" and "an edition was written meanwhile". A done task is not open, so it uses up a try. So a new thing that someone asks about three times before it has facts can never get a report, and B6B's round cannot give it one either, because it uses the same dedupe family.

   The PR does what the brief says here, so this is not the builder's fault, but it fails in ordinary use. Smallest fix, one of:
   - (a) count only `failed` tries as used: a `done` task that wrote nothing frees the next `k`;
   - (b) let `POST reports` answer `409` or `503` until B6B merges.

   Either way, the lead should decide before B6B.

2. **should-fix: `services/access/test/db/reports.test.ts:432` and `:441` (plan check).**
   - **The regex matches only a bitmap scan.** `/Index Scan on (report_latest|report_one_edition)/` matches only `Bitmap Index Scan on report_latest`. A plain index scan prints `Index Scan using report_latest on report x`, so if the planner picks the better plan the test fails.
   - **The no-scan check is close to a tautology.** The plan is taken with `enable_seqscan = off`, so "no Seq Scan" is not the planner's real choice, which is not what the brief asks for ("analyze after planting, plan checked by meaning").
   - **Fix.** Accept both forms, as `sheets.test.ts:775` does: `/Index Scan (on|using) (report_latest|report_one_edition)/`. Either drop `enable_seqscan = off` and plant enough other rows (other Brains or scopes) that a scan of `report` is not cheaper, or keep it and say in the PR that the plan is a forced one.

## Could

3. **could: `services/access/src/data/index.ts:453` and `:463`, `routes/reports.ts:51` and `:63` (levels on the route).**
   - **Today nothing leaks.** The route passes no view, so `list` and `byId` read as `askedAsOf`, which is level 4. In v1 that is right: every signed-in person is level 4 until wave 5 (`data.md`, "until wave 5, every signed-in person is 'us'"), and the sheets do the same. So no caller below level 4 reaches the route today, and a route-level test for level 2 or 3 cannot be written yet. The data-level tests (`reports.test.ts:200`, `:250`, `:259`) cover the filter and the person rule.
   - **The default fails open.** A caller added in wave 5 that forgets the view is served level 4.
   - **Fix.** When wave 5 lands, make `view` a required argument and have the route pass the asker's own view. Write it on the board beside the sheets' identical default.

4. **could: `services/access/src/data/reports.ts:310-317` (money before the open task).** A second ask while edition `n`'s task is still queued answers `429` when the month is full, though it would only return the open task and cost nothing. The brief's order prescribes this. If you change it, read the open try first and check money only before an insert.

5. **could: `services/access/src/data/reports.ts:356-362` (`groupsOf`).** `group by key limit 4000` has no `order by`. In a Brain with more than 2,000 types (counting retired ones that still have counts), the cut is arbitrary and a live group can lose its counts. Add `and (key like '%:things' or key like '%:facts')`, or filter `key = any($2)` with the allowed types' keys, so the limit can never cut.

6. **could: `services/access/src/data/reports.ts:83-91` (`REPORTS_SQL`).** `latest` is the row with `rn = 1`, but the outer `limit` (1,000) is applied by `written_at desc`. If more than 1,000 room editions are newer than the newest ordinary edition, `latest` comes back null. This is far-fetched today; it goes away with contract need 2 (paged editions).

7. **could: `services/access/test/db/reports.test.ts:197-198`.** Dead code (`const tx = …; void tx;`). Delete it.

## What checks out

- **The seal.** Every statement on `report`, `thing` and `tally_sum` runs inside `inBrain` with the Brain's id, through `tx.query` with parameters only. `allowedTypes` is itself `inBrain`. `task`, `worker_card`, `brain` and `budget` are not knowledge tables. No `SET ROLE` and no session-wide `set_config`: `lock_timeout` uses `set_config(..., true)`.
- **Another Brain's ids.** A report id of another Brain, a thing of another Brain, a merged thing, and a type another Brain has but this one lacks all answer `404` with no row, and each case is tested (`reports.test.ts:179-186`).
- **Levels.** Both reads filter `sensitivity <= $level`. `rn` is worked out after that filter, so `latest` is the newest edition at the asker's level. A person thing (`kind = 'role'`) below level 3 answers `404`. The edition number in `askReport` takes every level, as it should.
- **A body that does not read.** `GET reports` answers `latest: null` with a log line that holds only the report's id. `GET reports/:id` answers `404` with an id-only log line. Neither gives a `500`, and no customer text reaches the log.
- **`queueReport`.**
  - **Money.** It spends and holds nothing; the card's `usd` is only the task's `budget_usd`.
  - **The dedupe.** The dedupe family is read in one statement with `dedupe = any($1)`, followed by `on conflict (dedupe) do nothing` and a read-back.
  - **The input.** `input` holds exactly `{ scope, key, edition }`.
  - **Two asks at once.** They queue under the month lock and give one task; this is tested.
  - **Export before B6B.** Exporting it now is safe, apart from finding 1.
- **The ask.**
  - **Order.** The order is as the brief says: Brain, archived (`409`), scope check, month lock with `lock_timeout`, `monthSpend` plus the card's budget against the cap (`429`, no task), no card (throws, `500`), `n` from the newest ordinary edition.
  - **Through `workAgain`.** It runs through `workAgain`.
  - **Tests.** k = 2 after a failure, and three failed tries answering the third's id, are both tested.
- **Limits.** Every list has a `limit` passed as a parameter (`EDITIONS_MAX`, `TALLY_ROWS_MAX`, `GROUPS_LIMIT` 50). There is no `offset`, and nothing is counted on load: the group counts come from `tally_sum`.
- **Response shapes.** The shapes match `api.md`: `reportsReply`, `reportReply`, `taskStarted` (202), `groupsReply`, `{ error }` codes `bad_request`, `not_found`, `brain_archived`, `budget_reached`. Every reply is parsed through its contract shape. A repeated query parameter answers `400`. The body is under a `bodyLimit` of 16 KiB.
- **Scale tests.** The tests analyze after planting, count statements with a pool wrapper, and print their times. `GET groups` runs as two statements (types, tally) over 50 types and 20,000 things.
- **No contract or migration file is touched.** The client and query functions are only the PR's own lines. The test file is added to `OWN_DATABASE`. All sample names start with "Örnek".

merge after fixes
