# B3b review: the Sorter writes the kind of change; group proposals turn on

Reviewer: a fresh reviewer who did not write the code. Branch `t/B3b-change-kind`, commits 260f6e5 and a65e826, read with `git diff origin/main...HEAD` in `/home/user/wt/B3b`. Read alongside the brief `briefs/B3b.md`, `CLAUDE.md`, `docs/contracts/data.md` and `worker.md`, and migration 0020.

## What I ran

- `pnpm --filter @hq/access typecheck`: clean.
- `pnpm --filter @hq/access test`: `Test Files 91 passed (91)`, `Tests 1686 passed (1686)`.
- `pnpm with-db ... vitest run test/db/model.test.ts -t "the Sorter"`: `Tests 17 passed | 392 skipped (409)`.
- `pnpm with-db ... vitest run test/db/types.test.ts`: `Tests 14 passed (14)`.
- `pnpm with-db ... vitest run test/db/model.test.ts -t "group hint"`: `Tests 1 passed | 408 skipped (409)`.
- `pnpm exec biome ci .`: exit 0, 22 warnings. One of them is new from this branch (finding 3).

## What holds

- **The write-once trigger and reruns.** The waiting statement uses `coalesce(c.change_kind, x.kind)` and the live statement uses `change_kind is null`. Together they mean the trigger can never see a different value. The trigger fires only when `new is distinct from old`, so the coalesce write of the same value passes. The rerun test (run 1 `same`, run 2 `clash`) proves that nothing throws, the kind stays and the counts stay.
- **Transaction scope.** Both updates run in the one `writeSort` piece of work, under the record's advisory lock, inside `inBrain`. The live write now runs also when no fact waits, which is tested.
- **The seal.** The new data functions (`writeGroupHint`, and the new column in the page read) run inside `inBrain` in the data module. `holdTask` runs outside `inBrain`, the same way `findOrMakeThing` does. No SQL is built from strings: `THING_KINDS_PERSON` is passed as `$6`, and the slice bound `[1:$3]` is a parameter.
- **The key's round trip.** `keyOfLabel` gives only `[a-z0-9_]`, with runs of other characters collapsed to one `_` and none at either end. So changing `_` to `-` and back is one-to-one on everything it gives, and it always meets the check `^[a-z0-9]+(-[a-z0-9]+)*$`. Nothing is lost. Finding 4 is about the missing test, not a fault.
- **Part 4 within the stop rule.** About 140 changed lines without tests, all in the files the brief allows. No step and no queue item carries a hint. The payload is `{ brain_type_key }` only.
- **One list.** The Sorter now reads `CLAIM_CHANGE_KINDS` from the contract, and the local copy is gone.

## Findings

1. **Should fix. `services/access/src/data/types.ts:116-130,141-147`: the 50-group limit is applied before the "already held" filters, so new groups can starve.**
   Why: the SQL takes the newest 50 qualifying label keys. The held-label check and the `thing_type` check then run in JS. A dismissed group's things stay untyped for ever, and an open proposal's things stay untyped until someone approves it. Their hints stay too (`hq_app` cannot delete them), and each Reader rerun refreshes them (`created_at = now()` on conflict). So these groups keep qualifying and keep ranking newest. A Brain with 50 or more such groups never sees a new group proposed, and nothing reports it. The JS loop also costs one `thing_type` query per group, every run, for groups that will always be skipped.
   Fix: drop held keys in SQL, before the limit. Compute the held keys once (`keyOfLabel` of `brain_type.label`, as today) and pass them as `$4::text[]`. Add `and replace(h.label_key, '-', '_') <> all($4::text[])` to the `where`, and `and not exists (select 1 from thing_type tt where tt.key = replace(h.label_key, '-', '_'))`. Then the 50 are 50 real candidates. Add a test with more than 50 held groups and one new group.

2. **Should fix. `services/access/src/data/sorting.ts:373,482` and `services/access/src/work/sorter.ts:201-213`: `Written.kinds` is counted but never used, and the step's kinds overcount on a rerun.**
   Why: the brief says to count the live rows touched "so the step can say it". `sorter.ts` never reads `written.kinds`. The step's `kinds:` text counts every live decision again on each run, while the database wrote none (the rerun test shows `change:*` does not move). So the step text and the review screen's counts disagree after a rerun. The waiting side already counts only what moved.
   Fix: count live kinds by what was written. Either return the written ids (as `movedIds` does) and count only those, or at least print `kinds written N` from `written.kinds` in the step. Keep it counts only, with no Brain words.

3. **Should fix. `services/access/src/data/types.ts:46-53`: `modal()` is now dead code.**
   Why: `mode() within group` in SQL replaced it. Biome warns `noUnusedVariables` at 47:10, the one new warning this branch adds.
   Fix: delete `modal`.

4. **Should fix (tests). `services/access/test/db/types.test.ts` (every `hint(...)` call, lines 184-308): no label has two words, so the dash and underscore conversion is never exercised.**
   Why: "Fon", "Makine" and "Proje" all give a key with no separator. So `writeGroupHint`'s `_` to `-`, the SQL `group by label_key`, and `proposeGroups`' `-` to `_` before `heldLabels` and the `thing_type` lookup are all untested on the case the builder flagged. A slip on either side (for example, comparing `group.label_key` with `heldLabels` directly) would pass every test today.
   Fix: add a case with a two-word label, such as "Yatırım Fonu" or "Örnek Fon Türü". Check that the row holds `ornek-fon-turu`, and that one proposal is made. Plant a `thing_type` key `ornek_fon_turu` and check that it blocks the proposal. Turn one held two-word `brain_type` label and check that it blocks the proposal too. Also cover two spellings of one key ("Örnek Fon" and "ÖRNEK  FON") in one group.

5. **Note. `services/access/src/data/reading.ts:152`, `test/db/types.test.ts:79`, `types.ts:143`: the conversion is written three times by hand.**
   Why: the contract (`data.md:258`) says `label_key` is "what `keyOfLabel` makes", but `keyOfLabel` makes `_`. Each caller patches that by hand, and a fourth caller will forget.
   Fix: export `hintKeyOf(label) = keyOfLabel(label).replace(/_/g, "-")` and `typeKeyOfHint(k) = k.replace(/-/g, "_")` from `types.ts`, and use them in all three places. See contract need A below.

6. **Note. `services/access/test/db/sorter.ts:264`: the `change:*` counts are read as the owner with `hq.all_brains = 'on'`, not inside the Brain's own transaction as the brief says.**
   Why: the test proves the numbers. It does not prove that the tally view reads under the seal for the Brain.
   Fix: read `tally_sum` through the test helpers' `inBrain` form (`hq_app`, `set_config('hq.brain', id, true)`).

7. **Note. `services/access/src/data/sorting.ts:131-138`: `family_person` repeats the family subquery instead of reusing it.**
   Why: the logic is correct and still one statement. But there are now two copies of "the family" (the thing, what it is merged into, and what is merged into either), and they can drift apart.
   Fix (optional): use `x.id = any(<family array expression>)` as the brief wrote, or a lateral that builds the family once and gives both columns.

8. **Note. `services/access/src/data/sorting.ts` (`writeSort`): a waiting fact that is no longer `live` (or has become `confirmed`) between `sortPage` and `writeSort` gets no `change_kind`.**
   Why: the read and the write are two transactions. The waiting update keeps `state = 'live' and trust <> 'confirmed'`, as the brief says, so a fact a person touched in between is skipped. That is the right outcome, but it falls silently under no kind.
   Fix: none needed. Mention it in the step or the code comment so a zero count is explainable.

9. **Note. `services/access/src/data/types.ts:56-68` (`keyOfLabel`, unchanged): NFKD leaves combining marks, which then become `_`.**
   Why: "Résumé" gives `re_sume`, so the hint key becomes `re-sume`. This is consistent on both sides, so no proposal breaks. But keys of non-Turkish accented labels look odd, and two spellings of one word (with and without the accent) do not group. This was there before.
   Fix: strip `\p{M}` after `normalize("NFKD")`. Do it only together with the `thing_type` keys, so it belongs on the lead's list, not in this job.

10. **Note. `services/access/test/sorter-rules.test.ts:277-280`: the "never repeat or unread" test now checks the contract's constant, not the Sorter.**
    Why: the brief asked to keep it, but it can no longer fail through Sorter code.
    Fix (optional): the "every word it can give" test already pins the Sorter's output to the nine kinds, so this one could assert on `changeKindOf` outputs instead.

## Contract needs (for the lead, none blocks this job)

A. `docs/contracts/data.md:258` says `label_key` is "what `keyOfLabel` makes". `keyOfLabel` makes `_`, and the column requires `-`. Say: "the folded key with single dashes (`keyOfLabel` with `_` written as `-`)".
B. `docs/contracts/worker.md:79` still says `group_proposals` "stays `false` until the Reader writes its hints to `group_hint`". That is now done and the switch is on. The sentence should drop the condition.
C. `data.md:262` and `:442` say `change_kind` is written "in the statement that sorts the fact". Live facts get it in a second statement of the same piece of work. The brief already asks for "in the piece of work that sorts the fact".
D. `intake.md:34` still describes the Sorter as only labelling files. The brief already lists this.

## Verdict

**Approve after the should-fix items, none of them blocking for correctness.** Part 1, the write-once guard, the rerun behaviour, the seal and the transaction scope are right and tested. Part 2 and finding 14 are done as briefed. Part 4 is within the stop rule and correct today. Before merging, fix the starvation in finding 1, delete the dead `modal` (finding 3), and add the two-word label test (finding 4). Finding 2 can go with them or in a follow-up. There are no must-fix findings.
