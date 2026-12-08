# Review of PR 189, `t/W5A-one-round` (head 8c32c22), against W5.md part W5A

Read: the brief (W5A, rules, seams, checks), the repo's CLAUDE.md, `git diff origin/main...HEAD` in /home/user/wt/W5A, and around it `services/access/src/data/research.ts`, `data/tx.ts`, `routes/api.ts` (POST research), `db/migrations/0002` (task policies) and `0019` (task_round). Nothing run; nothing changed.

## Must-fix

None.

## Should-fix

1. should-fix: `services/access/test/db/rounds.ts:1704-1719` (the renamed test "a second start after the first keeps the first one's field"). Before, this test sent two starts with different card fields together and checked that neither field was lost. Now it runs them one after the other. That is honest, because two starts at once now make one round. But the race on the card (two starts at once, read `for update` under the lock) is no longer tested anywhere. The new "two starts at once" test (`:1775`) sends notes only. What happens: if the open-round check is ever moved after the card write, or the `for update` is dropped, no test turns red for a torn card. Fix: in the "two starts at once" test, also send `card: { "Örnek bir": "1" }` and `card: { "Örnek iki": "2" }`. Assert that the stored card still parses as a `CompanyCard` and holds exactly one of the two labels, the one sent with the note that was kept. That keeps "two starts at once" coverage for all three writes: note, card and audit.

## Could

2. could: `services/access/test/db/rounds.ts:1822-1851` (scale test). The test times and explains its own copy of the SQL, run through `owner`, not the statement `startRound` runs (`research.ts:121-127`). If someone edits the statement in `startRound`, the test still passes on the old text. Fix: export the statement from `research.ts` (for example `OPEN_ROUND_SQL`) and use it both there and in the test. The plan check is otherwise sound: `analyze task` runs after planting, and the check asserts both `task_round` and no `Seq Scan on task`. It uses an extended-protocol `explain` with the real values, which is the custom plan node-postgres gets from its unnamed statements. So the partial index's `worker = $2` is matched as in production.
3. could: `services/access/test/db/rounds.ts:1510`. The comment "finish this one so the next depth can start" sits above the row select, not above the `update` at `:1536` that it explains. Move it.
4. could: `services/access/src/data/research.ts:128`. A root round left `running` for good (a crash with no lease recovery, a stuck wait) now blocks every new start on that Brain. The server answers 202 with the dead round's id and says nothing. This follows the brief and is not this PR's to fix. Name it for W5C/W6: the screen's "Bir tur sürüyor" will show it with no way out other than a stop by the owner.

## What checks out

- Against the brief: the check sits after the Brain lookup and the archived refusal, and after `pg_advisory_xact_lock(MONTH_LOCK)`. It runs before the cap and month read, the card read, the note, the task and the audit. On a hit it returns `{ kind: "started", taskId, open: true }`, and nothing is written. The route needs no change and answers `202 { task_id }` (`api.ts:1009`). `StartedRound` gains `open?: true`.
- Two starts at the same instant: `work()` opens every transaction at `read committed` (`tx.ts:74`). The check runs in the same transaction and after the advisory lock, so the second start takes a fresh snapshot after the first has committed and sees its queued task. No new lock, no new index.
- Seal and `brain_id`: the statement filters on `brain_id = $1` (the id that the same transaction found by slug). `task` has no Brain seal for `hq_app` (`0002`: `using (true)`), so `inBrain` is not needed. This matches `listRounds`. A slug of another Brain still answers 404 before the check.
- No month room: with a round open the start answers 202 with that round (the check comes before `monthSpend`), as the brief asks. The test covers it (`:1797`).
- SQL is parameters only (`$1` brain id, `$2` `ROUND_WORKER`). The statement is one `limit 1` that the partial index `task_round (brain_id, created_at desc) where worker = 'research-plan' and parent_id is null` serves.
- Tests the brief asks for are all present: `queued`, `running` and `waiting` each answer the same id and leave the note, task and audit counts and the card unchanged, even with a note and a card in the body; `done`, `failed` and `stopped` each make a new round; two starts with `Promise.all` and different notes give one round, one note, one audit line and the same id; Brain A open does not stop Brain B; archived with an open round answers 409 (this proves the order); the scale test plants 1,000 finished rounds and 50,000 fetcher/reader tasks in pages of 5,000, runs analyze, checks the plan, prints the time and asserts under 20 ms. The scale test restores the month cap the way the existing 429 test does.
- Changed existing tests: the depth loop now marks light and standard `done` before the next depth. It still checks each depth's cap, state, input and the listing order, so it is honest. The card test made sequential is honest about the new rule, but it lost the concurrency coverage (finding 1).
- No file under `db/migrations`, `docs/contracts`, `packages/contracts`, `db/probes` or `config/` is touched. The diff is two files.

merge after fixes
