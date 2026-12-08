# B3 review: the Sorter (`t/B3-sorter`)

Fresh reviewer, 7 Dec 2026. I read the brief `briefs/B3.md`, `agent-rules.md`, the repo's `CLAUDE.md` and `docs/contracts/`, then `git diff origin/main...HEAD` in `/home/user/wt/B3` (head 1f4a8b8; what came from main was left out). I changed no code. Any probe test I wrote was deleted after it ran.

## Checks I ran

- `pnpm --filter @hq/access test`: 89 files, 1665 tests passed.
- `pnpm with-db pnpm --filter @hq/access exec vitest run test/db/model.test.ts -t "the Sorter"`: 8 passed, 359 skipped.
- The same with `-t "the chain on the real cards"`: 2 passed. With `-t "the scale"`: 1 passed.
- `pnpm --filter @hq/access typecheck`: clean. `biome ci` on the changed files: clean. `vitest run scripts/lib/config.test.ts`: 30 passed.
- Probe 1 (unit test, deleted): an extra unknown key inside a `risky_areas` entry is accepted (finding 6).
- Probe 2 (node): the argument parser of `engine:sort` drops the record id when `--brain` is not given (finding 1).

## What holds

- **No model call inside a transaction.** Each page is read in one `work`, decided in plain code, then written in one `work`. Model calls happen between the two.
- **The seal.** Every knowledge statement runs inside `inBrain` and names `brain_id`. Only the `task` row (`holdTask`, `queueSort`) is touched outside it, and `task` is not sealed. `set_config(..., true)` is used, the transaction-only form.
- **No Brain words.** Queue item titles are the fixed texts. Payloads hold ids and codes only. Step targets and texts hold ids and counts only. The card has `keep_messages: false`. The test plants `Örnekkelime` and checks titles, payloads, steps and the handover.
- **SQL takes parameters only.** The lock keys are parameters too. Arrays and JSON recordsets are passed as parameters. Nothing is joined into the SQL text.
- **Idempotent writes.** The update is guarded (`state = 'live' and trust <> 'confirmed'`). Ties use `on conflict do nothing`. Items are written only for rows the update returned, with `not exists`. A spot check is never written twice for one claim, and only while the fact is live. The batch lock and the read-committed reread keep two records of one batch under the cap.
- **Lost runner.** `writeSort` checks `holdTask` first. A runner that lost its lease writes nothing.
- **Bounded reads.** Pages are read by key (`id > $after ... limit page+1`). Candidates come from one statement with a `lateral ... limit`. The spot-check read has a limit. Statements per page are fixed: the scale test asserts at most 20 per page, and a small record's count is within 4 of a large one's.
- **The five reasons**, their order, the item kind and title, `not_compared`, and "no verdict is not low confidence" all match the brief. People are found by area, by `thing.kind`, and by the thing it is merged into (one hop). Money is found by area. The own Brain uses `R` and `Y`; a sector Brain has no risky areas.
- **The Checker's own item.** A fact with an open `approve` item from the Checker moves to `proposed` and gets no second item.
- Nothing under `db/migrations`, `docs/contracts` or `packages/contracts` was changed. `teams.yaml` moves `sort` after `check` and drops `planned`.

## Findings

### Must fix

**1. `pnpm engine:sort <record id>` without `--brain` always prints the usage line.** `services/access/src/cli/engine-sort.ts:149-153`.

When `--brain` is absent, `at` is `-1`, so `i !== at + 1` becomes `i !== 0`. That drops the first argument, which is the record id.

Probe output:
- `["<id>"]` gives `undefined`.
- `["<id>", "--no-run"]` gives `undefined`.
- Only `["<id>", "--brain", "x"]` gives the id.

So the command's default form ("our own Brain") never runs. The parser was copied from `cli/engine-check.ts:28-32` on main, which has the same bug; report that to the lead separately.

Fix: `const recordId = args.filter((a, i) => a !== "--no-run" && (at < 0 || (i !== at && i !== at + 1)))[0];`. Add a unit test for the three forms.

**2. A change to confirmed knowledge can go live because the confirmed fact is crowded out of the candidates (the builder's deviation 3).** `services/access/src/data/sorting.ts:255`: `order by c.created_at desc, c.id desc limit $4` (20).

A thing with more than 20 newer facts in the same area hides an older confirmed fact from the comparison. The company itself in area `B` is a likely case. A new fact that contradicts or replaces the confirmed fact then has no candidate and goes live with no reason. That breaks rule 5, the one the plan promises most strongly.

The scale test arranges the planted pairs to be the newest (`age: 60` against filler at `86400+`), so it cannot see this.

Fix, inside the same bound: `order by (c.trust = 'confirmed') desc, c.created_at desc, c.id desc`. Add a database test with 25 newer unconfirmed facts and one older confirmed `[newer]` fact; the new fact must wait as `touches_confirmed`.

The brief literally says "newest first", so the lead may rule otherwise. If so, record it as a known gap.

**3. The G5 hook for the kind of change is missing.** The brief says: "The page's write step gets one place, marked with a comment, where G5 will add the column to the same statement."

- `services/access/src/data/sorting.ts` has no such comment (grep finds no `G5`).
- `PageWrite` (`sorting.ts:306-313`) does not carry `changeKind`. `live` is `{id, area}` only, and no statement touches the live facts.

G5 would have to thread the kind through the handler and add a new statement for the live facts. That is not "one line".

Fix:
- Carry `changeKind` on each waiting and live entry of `PageWrite`.
- Mark the update statement with a `// G5 (change 21): set change_kind here` comment.
- Note that live facts will need it in the same page write, for example an `update ... from unnest($ids, $kinds)` placed behind the same comment.

**4. The new facts in the model's data block have no source title or date.** `services/access/src/work/sorter-rules.ts:248-256`.

The brief lists "source title and date" for each fact. Only the old facts get `source` (`:270`).

The model is told to judge an offer or draft against a signed paper, and changes over time. To do that it needs the new paper's title and date as well. The handler already holds them in `page.record`.

Fix: pass `page.record` into `buildCalls` and add `source: { title: cut(title, 200), date }` to each new fact. Extend the data-block unit test.

### Should fix

**5. Confirmed facts typed by a person are never compared.** `services/access/src/data/sorting.ts:247, 251`.

Candidates need `c.passage_id is not null` and an inner join on `record`. `data.md` rule 3 says a claim typed by a person (`origin = 'hand'`) needs no document. Such facts are confirmed knowledge, and rule 5 can never fire against them.

This follows the brief's words ("with a passage"), so the lead needs to rule. Suggested: allow `c.origin = 'hand' and c.kind = 'fact'` with no passage, and use `left join record`. Their source is then "typed by a person", with no title.

**6. The config reader accepts an unknown key inside an area entry.** `services/access/src/work/sorter-config.ts:18`.

`areas` is `z.object({...})` without `.strict()`. Probe: `company: {people: [P], money: [Y], peple: [R]}` parses, and the extra key is silently dropped. The brief says the reader refuses "any unknown key".

Fix: `.strict()` on `areas`, plus one line in `sorter-config.test.ts`.

**7. A fact with no thing is compared without the period test, against one pool per area.** `services/access/src/data/sorting.ts:257-269`.

The second branch of the union reads the newest 20 facts with no thing in each area, once for all the page's facts with no thing. It has no `true_from`/`true_to` overlap test, which the brief asks for.

Two effects:
- Facts with no thing in a busy area are compared with the same 20 rows, so older clashes are missed.
- Facts of other periods reach the model. A "clash" there writes a `clashes` tie between facts whose periods do not overlap.

The Reader always sets `aboutId` today (`work/reader.ts:587`), so the impact is small now.

Fix: give facts with no thing their own per-fact lateral, with the same period test (`c.about_id is null and c.section_code = f.section`).

**8. The candidate read repeats one family scan for every fact.** `services/access/src/data/sorting.ts:243-256`.

The per-fact lateral filters `about_id = any(family) and section_code = ...`, then sorts by `created_at` before the limit. There is no index on `(brain_id, about_id, section_code, created_at)`; `claim_about` is on `about_id` alone. A page of 500 facts about one big thing sorts that thing's whole history 500 times.

The row count is bounded, but the work is not. This is a second unnamed scan, beside the one the brief names.

Fix: either ask G5 for an index `claim (brain_id, about_id, section_code, created_at desc)`, or read once per distinct `(family, section)` of the page with a limit of `readPerFact` times the group's size and split in code. At minimum, name it in the report as the spot-check scan was named.

**9. A spot-checked fact that later waits keeps its open spot check (the builder's deviation 4).** `services/access/src/data/sorting.ts:387-390`.

Skipping `score` in the "no second open item" test is right. Without it, a fact that moves to `proposed` while it holds a spot check would get no clash or approve item at all, and the reason would never reach a person. I accept the deviation.

But the fact now has two open items, one of them a spot check of a fact that is no longer live. That breaks "exactly one open item per fact". It happens when a hand `engine:sort` runs after other records of the drop were sorted, which brings in new candidates.

Fix: in the same write, close (or mark stale) any open `score` item of a fact that moved. Or tell B8 that a `score` item on a non-live fact is void. Report it either way.

**10. Test gaps.** `services/access/test/db/sorter.ts`.

- **Lease test (`:505`).** It only covers a crash after the `sorted` step was written. The brief also names "a page that was written but not stepped is written again, and its guards make that write nothing new". Throw before the step, retake, and assert the snapshot plus that the page's model calls were made once more and wrote nothing new.
- **Facts with no thing.** No database test covers them (the candidate branch of finding 7).
- **Run twice with a batch and a changed answer.** No rerun test has a batch together with a model answer that changes between runs. That is the path of finding 9.
- **Readability.** `worker: "ornek-sorter".length > 0 ? name : name` (`:410`) is just `name`. Clean it up.

### Notes

**11. The builder's deviations.**

- **(1) `work/sorter-rules.ts` added to the replace guard's allowed list.** Accept. The brief tells the builder to import `wordOverlap` and `periodsOf`, and those two are pure. The guard is now broader than needed, though: any import from `replace/` by that file passes. Consider a stricter check that the file imports only those two names.
- **(2) `pickSpots`.** Accept; it is needed. Without the "page already has a spot check" guard, a rerun of a one-page record with fewer than 11 live facts picks a second, different fact. Room would be `min(…, 1, 2 - 1) = 1`, and the "fewest in the area" order moves to another area, so `not exists` on `claim_id` does not stop it. Counting every spot check of the record matches "picked in this record so far".
- **(3) Newest 20 can miss an older match.** See findings 2 and 7.
- **(4) Skipping `score` in the second-item test.** See finding 9.
- **(5) The hand task's kind is `intake`.** Accept. The contract has no `sort` task kind. Event follow-ups take their parent's kind (`data/loop.ts:271-281`), so an event Sorter task is `intake` or `check` anyway. The hand task cannot be mistaken for a record-service follow-up (`follow-ups.ts` needs `trigger = 'event'` and `made_by = 'hq_ingest'`). Ask G5 for a `sort` kind if the screens group tasks by kind.

**12. The step counts can disagree on a rerun.** `services/access/src/work/sorter.ts:202, 206-211`. `waiting` is the number of rows the update returned, while the per-reason counts include every decision. On a rerun a step can read "waiting 0 (clash 1, ...)". Count the reasons only for moved rows, or label the two numbers apart.

**13. A missing Brain kind falls back silently.** `sorting.ts:108` uses `?? "company"`, and `sorter.ts:138-141` falls back to empty sets. The database check allows only the three kinds, so this cannot happen today. But a silent fallback to "no risky area" is the unsafe direction. Throw instead.

**14. A person merged into a thing is not seen from the other side.** A fact about a thing that a role was merged into is not counted as people. This follows the brief's one-hop rule. The Matcher merges only within a class (`match.ts:15-22`), so it is unlikely. Checking "any thing of the family is a person" would cost nothing, because `family` is already read.

**15. Two small code-style points.** `sorter-rules.ts:229-230` holds literal U+2028 and U+2029 characters in the source; write them as `" "` and `" "` so a reader can see them. The `data/index.ts` import was put in alphabetical order, not "after the last import" as the brief asked. B2 and B5 are merged now, so this is harmless.

**16. A dry run taken again asks the model again.** Its `sorted` steps are `skipped`, and the resume reads only `ok` steps. Harmless, but it is spend.

**17. Rule 1 and rule 5 compare only within the same area.** A contradiction filed by the Reader under another area is never compared. This follows the brief; I note it for the lead's list of known gaps, together with findings 2 and 5.
