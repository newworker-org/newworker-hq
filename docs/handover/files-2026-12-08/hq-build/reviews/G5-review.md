# G5 review: contract PR 2 (branch `t/G5-contracts-2`, 6 commits, 62b7f43)

Reviewer: a fresh Opus, 6 Dec 2026. I read the brief `briefs/G5.md` (with the lead's rulings), `agent-rules.md`, the repo's `CLAUDE.md`, and `git diff origin/main...HEAD` (base d16957a, after PR 135). I changed no code. I used throwaway SQL in a scratch database, and dropped it afterwards.

## What I ran

- `pnpm check` in full. Steps 1 to 7 pass. Step 8 stops at the access service's database tests, as it always does locally: 3 failed out of 914. Two are the known `meaning-index-script.test.ts` tests (pgvector 0.6.0, no `halfvec`). The third was `model.test.ts > the newer run of an exam wins over its older one`, which timed out at 5011 ms. It passed when I ran it on its own (359/359) and in a second full run, so I count it as load-flaky. See note 25.
- Because step 8 stops there, `pnpm check` never reaches the probes on a laptop. So I ran the untracked `scripts/check-db-local.ts`, which goes on past that failure, with the same database steps. Every step passed: migrations twice, the seed, drift, the record service's database tests, **"the Brain seal holds: 428 leak probes answered ok"**, old rows, logins, and two writers on levels. Its only failures were the two known meaning-index tests.
- A trial merge (`git merge-tree`) of G5 with `t/W4-rounds` and with `t/B3-sorter`: both merge with no conflict.
- Throwaway SQL that proves findings 1 and 13 (below).

## Summary

The seal work is solid. All 14 new sealed tables follow `team_message` exactly: force RLS, `_app`, `_maint`, `_maint_erase`, an `_owner` rule through `all_brains()`, `unique (brain_id, id)`, and `_same_brain` keys. The grants are least privilege: `batch` lets the access service update `hint` only, and `gold_case` lets it update `state` only. The record service's read right on `record` became a list of columns, so it cannot read `summary`. The share account gets nothing new. No probe was loosened, renumbered or removed. p73, p80 and p110 only grew their expected lists, as allowed. p73's label also lost the words "twenty-four" (harmless). Every migration starts with `set local hq.all_brains = 'on';`. No old migration was edited. The tally triggers are statement-level, use one ordered upsert each, are revoked from public, and stay exact under the two-writer test. The R2 limits are right: 8 MiB parts (at least 5 MiB), 2 GiB is 256 parts (at most 10,000), 7 days. PR 135's imports are untouched, and every new reply field is optional.

The problems are mainly two. First, **the count rows bring in deadlocks between writers that never met before**, and the contract text on retry is wrong. Second, **the contract pages leave out calls and rules that B10 and T4 must build to.**

---

## Findings

### Must fix

**1. Must fix. `tally` makes independent writers in one Brain deadlock, and the contract's retry rule is wrong.** `db/migrations/0021_counts.sql` (all triggers), `docs/contracts/data.md:351`, `:297`.
- What: every fact write in a Brain locks the Brain-wide rows (`facts:live`, `area:<code>`, …). Every queue write locks `queue:open`. These locks last until **commit**. Two pieces of work that touch different rows, with no conflict before 0021, now deadlock when they touch facts and queue items in opposite orders. That is exactly the Sorter (update facts, then insert queue items) against the coming decide call (B8: close the item, then change the fact).
- Proof, with the owner and two sessions: T1 runs `update claim c2 set state='live'`, sleeps, then `insert into queue_item …`. T2 runs `update queue_item f1 set state='done'`, sleeps, then `update claim c1 set section_code='D'`. Result: `ERROR: deadlock detected` in T1. The rows are disjoint, so this cannot happen without `tally`.
- `data.md:351` says the writers meet "until their statement ends" (wrong: until the transaction ends) and that "the caller tries that statement again" (wrong: after `40P01` the whole transaction is aborted and must be retried). No data module in `services/` (or on `t/B3-sorter`) retries `40P01` today.
- `tally.test.ts:30-41` retries `40P01` silently, and its two-writer test runs every statement in its own transaction. So it proves neither "no deadlocks" nor the multi-statement case.
- Fix: in `data.md` ("Levels", "When two writers meet", and "Counts"), say the locks last to commit, and that a piece of work that writes facts and queue items does facts first, then queue items, then things or records, in one fixed order for every data module. Say that a `40P01` retries the **whole piece of work** (a shared helper in each data module, named in the contract). Add a test with two multi-statement transactions in opposite orders that fails without the rule (or shows the retry), and stop retrying silently in `tally.test.ts`. If the lead would rather remove the hot rows than order the writers, the other design is delta rows that are only inserted (`tally_delta`), folded on read or by a sweep. Readers stay keyed, and writers never wait. Worth weighing before B3, B8 and B2b build on it.

**2. Must fix. The change-set calls and rules B10 must build to are missing.** `docs/contracts/api.md:333-350`, `docs/contracts/data.md:315`.
- What: the brief's change 24 names these calls: `POST changes/:id/approve` (202 `{ task_id }`), `POST changes/:id/dismiss` (200) and `POST changes/:id/undo` (202 `{ task_id }`), with `409 already_decided`. None is in `api.md`, and no zod reply is named for them.
- These rules from "Change sets" are also missing from `data.md`:
  - a worker's proposal writes its new facts `proposed` with the set;
  - approve applies every line (`retire`: `rejected`, or `superseded` for a replace; `replace`: the new fact `live`);
  - undo puts back `before_state`, and the new facts become `rejected`;
  - nothing is deleted;
  - a run taken again goes on from the lines' states;
  - `remove_file` is applied at once by the person's own action;
  - a `fix` is approved in Bekleyen as a `queue_item` of kind `approve` with `payload { change_set_id }` and `points_at.type = 'change_set'`;
  - a removed record is read by no worker and no search, its facts are retired by the set's lines, and undo clears both.
- Fix: add the three rows to the table with their refusals, and a "Change sets" paragraph in `data.md` with the rules above, as the brief wrote them.

**3. Must fix. T4's test call was not changed.** `docs/contracts/api.md:197`.
- What: the brief's change 16 says `POST /api/workers/:worker/test` "runs the version on every active case of that worker, Brain by Brain, each kept as an `exam_run` whose `snapshot` names the case ids; a version goes current only when it passes them all". The row still says "a dry run of that version on the team's gold set".
- Fix: rewrite the row, and say the rule that a version goes current only when it passes all its gold cases.

### Should fix

**4. Should fix. The contract pages and zod disagree on two points.** `api.md:335`, `api.ts:703`, `api.ts:817`.
- (a) `api.md` says `TaskTrace.task.grade` is `{ total, passed, card_n }`. The zod and the brief say `{ total, passed, scores }`.
- (b) `api.md` says `fix` is taken "only with a reason that has a fix … with `not_needed` or `keep_private` it is `400`". Neither the brief nor `decideBodyFor` has that rule. `decideBodyFor` refuses `fix` only where no reason is needed.
- (c) Also missing from the pages: "A final output reaches Bekleyen only after its grade is written (W6, B7, S2)".
- Fix: make the page match the zod and the brief, and add the Bekleyen line.

**5. Should fix. `TALLY_ROWS_MAX = 60` is wrong for a Brain, and can be wrong for a batch.** `values.ts:635`, `api.ts:875`, `data.md:292`.
- A Brain has 2 `group:*` rows per type, and `GROUPS_MAX` is 50 groups, so up to 100 rows for groups alone. Add 8 areas, 11 `queue:open:*` and the rest.
- A batch with 8 areas has 49 fixed-form rows plus one `upload:refused:<reason>` per reason (31 codes). It passes 60 with 12 refusal reasons.
- `tallyRows.max(60)`, and any handler that uses `limit 60`, would refuse or drop real rows. The test only shows the sample fits.
- Fix: no hard cap on a Brain read (read `group:%` by key range for `GET groups`). For a batch, either a cap worked out from the key space (about 100) or the words "about 60", not a `.max()`.

**6. Should fix. `settled` is reached before the Reader has read the files.** `api.md:319`.
- "No record `received` or `parsed`" leaves out `sorted`. In `intake.md` that state means waiting for the Reader (`sorted` → `read`). So a drop counts as settled, and its summary is frozen, while files still wait to be read.
- It also ignores facts still waiting for the Checker and Sorter.
- Fix: settled = no `upload:sending`, and no `file:received`, `file:parsed` or `file:sorted`. Better still, add an "at rest" rule that names `read`, `needs_you`, `needs_ocr`, `skipped` and `failed` as the only resting states.

**7. Should fix. A wrong hash can block the real file for good.** `intake.md:45`, `api.md` "Drops and uploads".
- A parts upload's record takes the hash the browser sent. `record_brain_id_sha256_key` is unique, and `POST files/seen` and `seen` read it.
- When the record service finds `hash_mismatch` and fails the record, the bad hash stays on it. The true file whose hash that is will then be answered "seen" (skipped) for ever.
- Fix: say that on `hash_mismatch` the record service writes the true hash, or clears `sha256`, in the same write that fails the record. Also say that the parts upload's `seen` check is only a hint until then.

**8. Should fix. The parts PUT does not say how it refuses before reading the body.** `api.md:322`.
- The rule "413 before the body is read" is attached to `POST uploads`, whose body is small JSON, so it means little there.
- For `PUT uploads/:id/parts/:n`, the size must be checked from `Content-Length` before any byte is streamed. R2's `uploadPart` needs a stream of known length.
- Fix: say that `Content-Length` is required, and that the call refuses before reading if it is missing, or not exactly `UPLOAD_PART_BYTES` (or, for the last part, not exactly the rest). Say which code each case answers (400 or 413, and 411 if wanted). Say the same for the one-call `POST files` (413 from `Content-Length`).

**9. Should fix. The new `task_one_follow_up` breaks follow-ups between the migration and the deploy.** `0022_big_files.sql:220-222`, `services/access/src/data/loop.ts:273`.
- The old clause `on conflict (parent_id, worker) where trigger = 'event' and parent_id is not null` no longer matches an index. I checked it on the migrated database: `ERROR: there is no unique or exclusion constraint matching the ON CONFLICT specification`.
- Any access service running the old code fails every follow-up from the moment 0022 is applied until the new code is live.
- W4 and B3 carry the old line. Their trial merges take G5's line, so they are fine once they merge `main`.
- Fix: write the deploy order in the PR and in `docs/deploy` (code that has both forms is not possible here). Or have `startFollowUps` use a target-free `on conflict do nothing`, which matches any index, if the lead accepts that it also swallows a `dedupe` clash.

**10. Should fix. Nothing in the database stops the Reader from being started once per part.** `0004` `follow_up_allowed` and `task_ingest_follow_up`, against the `intake.md:66` rule.
- "The unique index makes it once" holds only if the follow-up's parent is the first parser task. `follow_up_allowed` accepts any `parser` parent, a part task included. With a part as parent, `task_one_follow_up (parent_id, worker)` allows one Reader **per part**.
- Fix: in a new migration, `create or replace function follow_up_allowed` with `and not (p.input ? 'part')`. Add a probe that the record service is refused a follow-up whose parent is a part.

**11. Should fix. The new indexes do not serve every read the pages name.**
- (a) `GET clash-groups/:id/items` names no index. `queue_open_group` covers only open items, and the FK `queue_item.group_id` has no index, so the read of a decided group and every delete of a `clash_group` scan `queue_item`. Add `queue_item (group_id, created_at, id) where group_id is not null`.
- (b) `GET research` says it reads "through `task_brain`" (`brain_id, created_at desc`), but it filters by worker `research-plan` and `parent_id is null`. In a busy Brain that walks every fetcher, reader and sorter task to find 20 rounds. Add `task (brain_id, created_at desc) where worker = 'research-plan' and parent_id is null`, and name it.
- (c) `GET /api/queue` keys on `before=<moment>` alone, with `queue_open_brain (brain_id, created_at desc)` and no id. Items that share a millisecond across a page edge are skipped. Use `(created_at, id)` as the key, or the "never cut inside a group" rule of C6.

**12. Should fix. A removed file and its change set can never be erased.** `0023_grades_gold_changes.sql:135`, against `change_set_record_same_brain`.
- `record.removed_by → change_set` and `change_set.record_id → record` make a cycle. `hq_maint` has delete only, so it cannot clear either side.
- Proof on the scratch database: deleting the set gives `violates foreign key constraint "record_removed_by_same_brain"`. The record is held the other way.
- Fix: make `record_removed_by_same_brain` `deferrable initially deferred`, so both rows go in one erase. Or drop that key and keep `removed_by` checked by the set's own key. Add a probe that `hq_maint` erases a removed file and its set in one piece of work.

**13. Should fix. The two-writer test does not test what the lead asked for.** `packages/contracts/test/db/tally.test.ts:246-270`.
- The lead's ruling asks for two writers on one batch at once, with exact counts. The test runs every statement in its own transaction and retries deadlocks without saying so.
- Fix: each writer runs one transaction of several statements (insert facts, move some, add a queue item), with no silent retry, as in finding 1. Assert exact counts and either no deadlock or a counted retry.

**14. Should fix. A page range that fails is left open.** `intake.md:66`.
- "A part that cannot be read (`needs_ocr`, `failed`) leaves the others as they are and the record says why." That does not say whether the join still runs, or what state the record ends in (`parsed` with gaps, `needs_ocr`, `failed`), or what `meta.reason` holds. F2 needs one answer.
- Fix: say it, for example "at rest" = `parsed`, `needs_ocr` or `failed`; the join runs over the parsed parts; the record is `needs_ocr` if any part is, else `parsed`; `meta.reason` holds the first failing code.

### Notes

15. **Note.** `grade`: `data.md:313` says "`report_id` or `output_id` (at least one)", but no check holds it. Probe sample row 622 has neither. Add `check (report_id is not null or output_id is not null)`, or drop the words.
16. **Note.** `gold_case.queue_item_id` references `queue_item (id)` only, as the brief said. Since the access service sees every Brain's queue, a gold case can name another Brain's item. A key on `(brain_id, queue_item_id)` would need `unique (brain_id, id)` on `queue_item`. Worth doing when the queue is next touched.
17. **Note.** `change_set.lines <= 2000` holds the counter, not the real lines. Nothing stops 2,001 `change_set_line` rows. B10 must keep the two equal, so say so, or count in a trigger. `undo_until = applied_at + 30 days` is not checked either.
18. **Note.** `tally_apply`: the `order by` sits inside the CTE `d`, and the `insert … select … from d where …` has none. In practice PostgreSQL keeps the order, but nothing guarantees it. Put the `order by` on the outer select. `greatest(…, 0)` also hides drift silently. A `db:tally-drift` CLI like `db:seen-drift`, run in check after the access tests, would catch it.
19. **Note.** A removed record's passages are still in search (passage words, meaning). The contract's "read by no worker and no search" needs the Ask search and the worker reads to filter `removed_at is null`. Name that in `data.md`, so B10 does not miss it.
20. **Note.** Counts still made on load: `FileLine.claims` (500 a page) and `groups/:key/things` `claims` (100 a page) count facts per row. They are bounded by the page and served by indexes on `claim.record_id` and `about_id`, but they are not from `tally`, as the Phase 5 rule says. Either say they are the exception, or add per-record keys.
21. **Note.** `spotCheckPayload.area` is `min(1)`. B3 writes `area: areaOf.get(id) ?? ""`, which would fail the shape, and `tally` drops `spot:area:` as a malformed key. Say that the area is always a section code (`claim.section_code` is not null), or allow `""`.
22. **Note.** `values.ts:110`: the comment "0017. What a report is about" now sits above `UPLOAD_HOWS`. Move it back above `REPORT_SCOPES`.
23. **Note.** `api.md:333`: the heading says "changes 16, 20 to 24; tasks T4, B10, W5", but this section holds changes 14, 16 and 24 (T7, T4, B10). Correct the numbers.
24. **Note.** The migrations build their indexes without `concurrently` on `claim`, `task`, `record` and `queue_item`. With today's data that is a short write lock. Say so in the PR, so the deploy is planned.
25. **Note.** `model.test.ts > the newer run of an exam wins over its older one` timed out once at 5011 ms (5000 ms limit) under the full parallel run. It passed alone and in the second run. With the triggers, each claim and queue write costs a little more. Watch it in CI.
26. **Note.** The probes are thorough: 143 new ones, six per table, plus every check, key and grant the brief listed, including the part-task policy and p104 holding. The PHASE_GATES test lives in `apps/hq` (`gates.test.ts`), as the brief allowed. `encoded` was added to `REASON_CODES`. I checked it: the record service raises `Refused("encoded", …)`.

## Things I checked and found right

- `services/access/src/data/loop.ts`: the one line names the new predicate exactly, so the arbiter is found.
- No other `on conflict (parent_id, worker)` exists in `services/`, `t/W4-rounds` or `t/B3-sorter`. The record service uses a target-free `on conflict`.
- `task_ingest_part`: the shape is exact, the parent is not a part, the Brain is named, and there is no money. `task_one_part` holds one task per part.
- `passage_inherit`, `claim_level` and `passage_level_changed`: one span lifts the passage and its facts to level 3, and clearing it brings them back (p384, p385).
- The tally triggers do not drift when a thing is retyped during a fact write. `claim_level` takes `FOR SHARE` on the thing and the record, so those writers wait for each other and the trigger's next statement sees the committed type.
- The R2 numbers match Cloudflare's rules. `upload_parts_hold` pins `part_bytes = 8388608` and `parts = ceil(bytes / 8 MiB)`. `bytes <= 2147483648`.
- `B3`'s payloads match `sortItemPayload` (except note 21), and its spot-check read uses `queue_score_batch`.
