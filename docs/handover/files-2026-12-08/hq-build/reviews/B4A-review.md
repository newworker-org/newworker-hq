# Review of B4A (the sheets behind a dot, service part)

Reviewer: a fresh Claude, 6 Dec 2026. Branch `t/B4-sheets` at `b71e24d`, read against its merge-base with `origin/main` (65ef046). `origin/main` has since gained F2 (#143); `git merge-tree` against it is clean, and F2 touches none of these files.

What I ran:
- `pnpm with-db pnpm --filter @hq/access exec vitest run test/db/sheets.test.ts`: 16 passed (9.9 s).
- `pnpm --filter @hq/app exec vitest run src/api/client.test.ts src/shell`: 10 files, 180 passed.
- `tsc --noEmit` on access and app: clean.
- I did not run the whole `pnpm check`.

## Findings

### 1. Must fix. A record above the asker's level opens its sheet
`services/access/src/data/sheets.ts:273-278`. `recordSheet` reads the record with `brain_id`, `id` and `removed_at is null`, and nothing else. It never checks `record.sensitivity` against `v.level`. So an asker at level 2 gets the title, `path`, `url`, `doc_date` and state of a level 3 or 4 record. A file that came from outside and is not yet sorted is level 3 or more (`data.md`, "Levels"), so this is the common case, not a corner. The passages are filtered through `record_seen`, but the record row is not. In v1 nobody sees it yet, because every asker is level 4. But the brief asks for every read to take an `AskerView` so that lower levels already hold.
Fix: add `and sensitivity <= $3` to the record read, passing `v.level`, and answer `null` (`404`) when it fails. Add a test: a record with `sensitivity` 3 is `null` at level 2 and opens at level 3. Also, `claimSheet`'s `source` (line 221) is safe only because a claim's level already covers its record's level. Add the same guard there too, so it does not depend on that.

### 2. Should fix. Ties are read only from this thing's side, but the Map draws them both ways
`sheets.ts:105-113`. The Map counts a tie between A and B whichever side it starts from (`least`/`greatest` in `data/brains.ts:192`). The sheet reads only `c.about_id = $2`. So B's sheet does not show a tie that the Map draws at B. Design rule 3: every dot and line opens something. The builder's reason is that `to_id` has no index. But the Map already reads every live relation of the Brain on each load, so reading `(c.about_id = $2 or c.to_id = $2)` through `claim_brain (brain_id, state)` costs no more than the Map does. Show the other end as `case when c.about_id = $2 then c.to_id else c.about_id end`.
Fix: read both directions now. Separately, ask the coordinator for an index `claim (brain_id, to_id) where kind = 'relation'`; that index would be a migration, and the builder may not write one. Also leave out ties of a thing to itself (`c.about_id <> c.to_id`, as the Map does). Today a self-tie shows the thing as its own other end.

### 3. Should fix. The ties list filters after it cuts
`sheets.ts:112-116`. `limit 100` is applied in SQL, and only then does `thingSeen` drop the ends in areas the asker cannot see, in JS. Nothing leaks this way. But the list can come back short, or empty, while visible ties are left behind. The bound is no longer honest.
Fix: put the other end's area check in the SQL (`o.section_code = any($4)`, and `o.sensitivity <= $3`, which is redundant but harmless), before the `limit`.

### 4. Should fix. Missing tests for the access rules this change depends on
`services/access/test/db/sheets.test.ts`. These cases have no test:
- `replaceClaim` with a view under the claim's level answers `404`. The `view` argument is new, and nothing exercises it.
- A record above level answers `404` (finding 1).
- A tie whose other end is in an area the asker cannot see is left out. A tie claim above level is left out.
- A thing's report above the asker's level is `null`.
- Only `open` queue items are dismissed by a fix: an item already `done` on the old claim keeps its decision.
- A `rejected` and a `superseded` claim answer `400` (only `proposed` is tested).

The `explain` check in the scale test (line ~523) plans a hand-written query with literal values, not the statement the code sends with `$3` and `$4`. That is close enough, but say so in the report.

### 5. Note (ruling). A hand fix drops the old claim's `claim_tie` rows
`sheets.ts:375-388`. The new claim copies the claim's columns but not its ties (`rests_on`, `closes`, `clashes`, `settled`). The consequences:
- A gap fixed by hand loses the `closes` tie that pointed at it, so the hole is open again.
- A fact in clash stops being "in clash", because the clash pair no longer has two live claims.
- An open `clash` item where the fixed claim sits in the payload, as the older fact, stays open. Its `take_new` would then act on a claim that is already superseded. Its `claim_id` is the other fact, so step 3 of the fix does not reach it.

The brief asks for none of this, and rule 2 is silent on it. The lead should rule on whether `rests_on` and `closes` ties are copied. Either way, B8 should know that a payload claim may already be superseded when a person decides.

### 6. Note. A thing's report is checked by level only, not by area
`sheets.ts:143-148`. This matches the contract ("a report is read only when its level is at most the asker's level"). But the report's body can quote facts from areas outside `v.sections`. Harmless in v1. Flag it for wave 5, when areas start to differ by asker.

### 7. Note. A record whose first passage is over 200,000 characters shows no text
`sheets.ts:306`. `run <= 200000` drops the first passage when it is that large by itself, so `pages` is empty. With whole passages only, this is what the rule says, but the screen cannot tell it apart from a record with no text. Contract request 3 (`cut`) covers this. Name it in that request.

### 8. Note. A fix of a claim on a merged thing stays on the merged thing
The new claim copies `about_id` as it is (the brief says so), so the Map, which leaves merged things out, will not show it. Rare, and only reachable through an old link. No change; mention it to B4B.

## The builder's four rulings

1. **Panel title "Ayrıntı" for a thing.** I would not keep it. In the back line, "← Ayrıntı" sits beside "← Ayrıntılar" (an answer's details), and the two read as the same thing. Two options, for the lead to choose: use the thing's own name, as the sheet's heading already does, which B4B can pass in when it opens the panel; or use a plain fixed word that is not "Ayrıntılar". Separately, `proof` and `source` are both titled "Kaynak". They show the same kind of thing, so that is acceptable.
2. **`replaceClaim` takes a `view`, so a claim above the asker's level answers `404`.** Yes, keep it. A fix to a fact you may not read must not tell you that the fact exists. The order is right: the view check comes first, so `400 not_live` is said only about a claim the asker can see. The archived `409` is decided before any claim is read, so it reveals nothing about the claim. The view needs a test (finding 4).
3. **Ties read only the relations that start at the thing.** No. See finding 2. Read both directions now through the Brain scan the Map already does, and ask for the `to_id` index as a contract request.
4. **Dates checked against the old dates (`400`).** Yes, keep it. Without that check, `true_to` alone before the old `true_from` breaks the `claim_period` constraint (0002) and would surface as a `500`. The contract lists "`true_to` before `true_from`" as a `400`, and when one date is left out it is kept from the old claim, so the check belongs on the dates the new claim will actually carry. It is tested.

## What holds
- The seal: every read and write is inside `inBrain` with the Brain's id, every statement carries `brain_id`, and values go in as parameters (the template text holds only placeholders and constants).
- The fix: one piece of work, in the brief's order (the guarded update, the insert, the queue items, then the audit). `change_kind` is untouched on the old claim and null on the new one. Neither `key_kind`/`key_value` nor `sensitivity` is written. Trust is `draft`, origin is `hand`, and the audit row holds ids only. The two-fixes-at-once test runs two real transactions.
- The contract shapes are parsed on every reply. A person thing is `404` below level 3, and a merged thing answers itself. The client functions refuse a bad slug or id without calling `fetch`, and the seam edits (`index.ts`, `api.ts`, `client.ts`, `queries.ts`) are exactly the lines the brief names.

## Verdict
Not ready to merge until finding 1 is fixed and tested. Findings 2 to 4 should go in the same round; they are small. Findings 5 to 8 are for the lead, and need no change from the builder.
