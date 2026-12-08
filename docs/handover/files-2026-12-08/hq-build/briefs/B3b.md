# B3b. The Sorter writes the kind of change; group proposals turn on

Written 6 Dec 2026 for the v1 lead (hand-over 5, phase two, job 1). Builder: Sonnet. Size S. Repository: newworker-org/newworker-hq. Worktree `/home/user/wt/B3b`, branch `t/B3b-change-kind`, from `main` (9d1c474 or later). Read this brief, the repository's `CLAUDE.md`, `docs/contracts/` and `/mnt/project-files/hq-build/agent-rules.md`. Build from this brief alone.

## Why

B3 (PR 138) built the Sorter before the contract had a place for "what a batch did to a fact". G5 (PR 140, migration 0020) added it: `claim.change_kind`. The review screen of an upload (B2b) counts facts by it through the `tally` key `change:<kind>`. Today nothing writes it, so every count is 0. B3 left one marked place for it. B5 (PR 136) built group proposals and left them off because a hint had no sealed place; G5 added `group_hint`. Both waits are over.

## What exists (read these first)

| What | Where |
|---|---|
| The column, its check (nine values) and the write-once trigger (`23514` on a different value; the same value is allowed) | `db/migrations/0020_groups_sorting.sql` part 5; `docs/contracts/data.md` line ~262 and the table at ~442 |
| The contract's list | `packages/contracts/src/values.ts`: `CLAIM_CHANGE_KINDS` (the nine), `FILE_CHANGE_KINDS`, `CHANGE_KINDS` (all eleven), types `ClaimChangeKind`, `ChangeKind` |
| The count | `tally_claims_changed` (0021) fires on any update of `claim`: writing `change_kind` moves `change:<kind>` of the fact's batch by itself |
| The Sorter's own copy of the list | `services/access/src/work/sorter-rules.ts:41-57` (`CHANGE_KINDS`, `ChangeKind`); used in `work/sorter.ts:21-22, 55, 61, 214` and `test/sorter-rules.test.ts:9, 268, 271` |
| The marked place | `services/access/src/data/sorting.ts`, `writeSort`, the comment `// G5 change 21:` (~line 377). `WaitingWrite.changeKind` and `PageWrite.live[].changeKind` are already filled by `work/sorter.ts` |
| People by thing kind | `sorter-rules.ts:86` `aboutAPerson` (thing kind, or the kind of what it is merged into); the page read in `data/sorting.ts:117-135` already reads `family` (the thing, what it is merged into, and what is merged into either) |
| Group proposals, off | `config/search.yaml:72-75` (`group_proposals: false`); `work/reader.ts:561-575` writes a `group_hint` **run_step**; `data/types.ts:97-180` `proposeGroups` reads those steps; `work/matcher.ts:81-88` calls it; tests `test/db/types.test.ts` (`matcherRun(..., groupProposals = true)`) and `test/db/reader.ts:1009` |
| The hint's sealed place | `group_hint` (0020 part 2): key `(brain_id, thing_id)`, `label` 1-60, `label_key` (`keyOfLabel`'s form, `^[a-z0-9]+(-[a-z0-9]+)*$`), `plural` <= 60, `task_id`; `hq_app` may select, insert, update. `data.md` line ~258; `worker.md` rows Reader (~77) and Matcher (~79) |

## Exact changes

### 1. Write `change_kind` (the main job)

In `writeSort` (`data/sorting.ts`), at the marked place, replacing the comment:

- **Waiting facts.** Change the `update claim set state = 'proposed' ...` to take the kinds too, still one statement:
  ```sql
  update claim c set state = 'proposed', change_kind = coalesce(c.change_kind, x.kind)
    from unnest($2::uuid[], $3::text[]) as x(id, kind)
   where c.brain_id = $1 and c.id = x.id and c.state = 'live' and c.trust <> 'confirmed'
  returning c.id::text
  ```
- **Live facts.** Right after it, in the same piece of work, one statement for the page's live facts (`page.live`), also when no fact waits (today the block runs only when `page.waiting.length > 0`: move the live write outside that `if`):
  ```sql
  update claim c set change_kind = x.kind
    from unnest($2::uuid[], $3::text[]) as x(id, kind)
   where c.brain_id = $1 and c.id = x.id and c.change_kind is null
  ```
  Skip the call when `page.live` is empty.
- **Write once, first answer wins.** `coalesce` and `change_kind is null` are the guards. Without them a rerun whose model answer changed (a fact live as `confirms` in run 1, waiting as `clash` in run 2) would raise `23514` from the trigger and fail the whole page. With them the first decision stays, as `data.md` says ("what the batch did, not where the fact stands now"), and a rerun writes nothing. A fact the rerun moves to `proposed` keeps the kind run 1 gave it; say so in a code comment.
- Facts sorted before this change keep null (the contract allows it). Do not back-fill.
- Count the rows the live update touched into `Written` (a new field `kinds: number`) so the step can say it; nothing else in the step changes.

### 2. One list, from the contract

- `sorter-rules.ts`: delete the local `CHANGE_KINDS` and `ChangeKind`. Import `CLAIM_CHANGE_KINDS` and `type ClaimChangeKind` from `@hq/contracts` (the file already imports `THING_KINDS_PERSON` from there). `changeKindOf` returns `ClaimChangeKind`; `Decision.changeKind` is `ClaimChangeKind`. Remove the comment that says G5 will move the list.
- `sorter.ts`: count by `CLAIM_CHANGE_KINDS` (never the eleven: `repeat` and `unread` are file kinds the Sorter never gives). Drop the `as ChangeKind` cast at ~214.
- `data/sorting.ts`: `WaitingWrite.changeKind` and `PageWrite.live[].changeKind` typed `ClaimChangeKind`.
- `test/sorter-rules.test.ts`: the "every word it can give" test compares with `CLAIM_CHANGE_KINDS` from `@hq/contracts`; keep the "never repeat / unread" check.

### 3. B3 review finding 14 (small, in)

"A person merged into a thing is not seen from the other side." Rule 3 must count a fact as people when **any** thing of its family is a person kind. In the page read (`data/sorting.ts:117-135`) add one column, `family_person boolean`: `exists (select 1 from thing x where x.brain_id = c.brain_id and x.id = any(<family>) and x.kind = any($5::text[]))`, with `THING_KINDS_PERSON` passed as the parameter (no list written into the SQL). Carry it on `SortFact` as `familyPerson`, and make `aboutAPerson` true when `thingKind`, `mergedKind` or `familyPerson` says so. Still one statement per page.

### 4. Group proposals on (small, in, with a stop rule)

The contract already holds every word of this (`data.md` "group_hint", `worker.md` rows Reader and Matcher). Only code is missing.

- **Write the hint to its sealed table.** Add `groupHint({ thingId, label, plural })` to `ReadingTools` (`work/reading-tools.ts`), backed by a data-module function in `data/reading.ts` that runs inside `inBrain`: `insert into group_hint (brain_id, thing_id, label, label_key, plural, task_id) values (...) on conflict (brain_id, thing_id) do update set label = excluded.label, label_key = excluded.label_key, plural = excluded.plural, task_id = excluded.task_id, created_at = now()`. `label_key` is `keyOfLabel(label)` (`data/types.ts:56`); skip the write when the key is empty. A dry run writes nothing.
- In `work/reader.ts:561-575`, replace the `tools.step({ verb: "group_hint", ... })` call with that write. No `run_step`, no `queue_item` carries a hint any more.
- **Read hints from the table.** `proposeGroups` (`data/types.ts`) reads `group_hint` joined to `thing` (same Brain, `type_key is null`, `merged_into is null`) instead of `run_step`. Group in SQL by `label_key` with `having count(*) >= GROUP_MIN`, newest first, `limit` 50 groups (bounded; the index `group_hint_key` serves it). Keep the other guards as they are (company Brain only, a label the Brain already holds in any state, a key any `thing_type` row holds).
- **Payload as the contract says:** `{ brain_type_key }` only (`worker.md`, Matcher row). Today it also carries `examples`; drop them there (they are on the `brain_type` row).
- **Turn it on:** `config/search.yaml` `group_proposals: true`, and rewrite its comment (the hint now has its sealed place, 0020). Leave the schema default in `search-config.ts` as it is.
- Update `test/db/reader.ts` (~1009) and `test/db/types.test.ts` to plant hints in `group_hint`, not steps.
- **Stop rule.** If part 4 needs more than these files (`reading-tools.ts`, `data/reading.ts`, `data/index.ts` if the tool is wired there, `reader.ts`, `types.ts`, `search.yaml`, the two test files), or more than about 150 changed lines without tests, stop after parts 1 to 3, leave `group_proposals: false`, and report: the lead then gives it to W6.

## Tests that come with the code

Samples start with "Örnek". Fake model as in `test/db/sorter.ts`.

**Unit** (`test/sorter-rules.test.ts`): the list test against `CLAIM_CHANGE_KINDS`; `aboutAPerson` true for a fact whose thing is a company with a person merged into it (`familyPerson`), false when no family member is a person.

**Database** (`test/db/sorter.ts`, already registered in `test/db/model.test.ts`):
- After one run on a record with planted cases (a clash, a confirmed touch, a money fact, a people fact, a `not_sure` fact, a `newer`, a `same`, a gap-closer, a new thing, a plain new fact), every sorted fact has the `change_kind` `changeKindOf` gives it: one assertion per kind, nine in all.
- The batch's counts `change:<kind>` equal those counts: in the test, inside the Brain's own transaction (the test helpers' `inBrain` form), `select key, n from tally_sum where brain_id = $1 and batch_id = $2 and key like 'change:%'` (the view of 0021; nothing in `services/access` reads it yet, so this is test code only). The record needs a `batch_id` for this.
- **Run twice with a changed answer** (the gap the B3 review's "Must fix" named): run 1 with the fake model saying `same`, run 2 on the same record (a hand task) with it saying `clash`. Run 2 does not throw, writes no `change_kind` (each fact keeps run 1's), and the `change:*` counts do not move.
- A page with no waiting fact still writes the live facts' kinds.
- A fact about a company thing that a person was merged into waits as `area_people`.
- The seal test that exists keeps passing (nothing written with another Brain's id).
- Part 4: a Reader run on a company Brain writes `group_hint` rows and **no** `run_step` with verb `group_hint`; three untyped things with one hint make one `brain_type` `proposed` and one `proposal` item with title `Yeni grup önerisi` and payload exactly `{ brain_type_key }`; a second Matcher run proposes nothing new; a planted `Örnekkelime` label appears in no `queue_item` and no `run_step`; a sector Brain proposes nothing.
- The scale test keeps its statement cap per page (the live update adds one statement: raise the cap by one, no more).

## Checks (paste what they print)

- `pnpm check` in full. Known: on the local pgvector 0.6.0 two `meaning-index-script` tests fail and `pnpm check` stops before the leak probes; that is expected. Then run past them with `/mnt/project-files/hq-build/check-db-local.ts` (copy it into the worktree's `scripts/`, never commit it) and paste its end.
- `pnpm --filter @hq/access test` (the totals line).
- `pnpm with-db pnpm --filter @hq/access exec vitest run test/db/model.test.ts -t "the Sorter"` and `-t "the chain on the real cards"`, and `pnpm with-db pnpm --filter @hq/access exec vitest run test/db/types.test.ts` (each totals line).
- `pnpm --filter @hq/access typecheck` and `pnpm exec biome ci .`.

## The best published method this follows

Unchanged from B3: risk-based human review with an audit sample (Amazon A2I, human loop activation conditions, https://docs.aws.amazon.com/sagemaker/latest/dg/a2i-json-humantaskactivationconditions-textract-example.html). The new part is a write-once audit label: PostgreSQL's own idiom for an idempotent write, an `UPDATE ... FROM unnest(...)` guarded by `IS NULL` so a repeated statement changes nothing (PostgreSQL 16 docs, "UPDATE", https://www.postgresql.org/docs/16/sql-update.html, the `from_item` form). No model change.

## Do not

- Touch `db/migrations`, `docs/contracts`, `packages/contracts`. If you think you need to, stop and report.
- Back-fill `change_kind` on old facts, or write it anywhere but `writeSort`.
- Compare facts across areas (B3 review finding 17). It changes the candidate read, the model's load and the scale numbers; it stays on the lead's list of known gaps.
- Touch `services/record/` (F2 and F3 work there), `apps/hq/`, `work/checker.ts`, `data/checks.ts`.
- Put a Brain word (a label, a fact text, a name) into `run_step`, `queue_item`, a step text or a handover.

## Contract needs (for the lead, none blocks this job)

1. `docs/contracts/intake.md` line ~34 still says "The Sorter ... only labels a file dropped on a Brain". Since B3 the card also sorts facts after the Checker (`worker.md` ~89 and `events.md` ~36 already say so; G5 fixed those). One sentence for the next contract PR.
2. `data.md` ~262 says `change_kind` is written "in the statement that sorts the fact". For a fact that stays live there is no such statement; B3b writes it in a second statement of the same transaction. Suggest "in the piece of work that sorts the fact".

## Done means

Every fact a Sorter run decides carries its `change_kind`; the `change:<kind>` counts of the batch match; a rerun with another answer neither throws nor rewrites; the Sorter reads the contract's list; finding 14 is closed; group proposals run from `group_hint` and are on (or, by the stop rule, off and reported). Commit with plain messages ending:

```
Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_016o35dXTDZWm6yzhMNTas4X
```

Never push. Report: files in one line each, the checks with their printed totals, whether part 4 is on or stopped, and anything this brief did not expect.
