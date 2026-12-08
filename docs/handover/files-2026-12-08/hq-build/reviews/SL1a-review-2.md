# Second look: PR 210, `t/SL1a-file-level` (SL1a), after the fix round

Reviewed 7 Dec 2026 at `3a51303` (the fixer's commits `fd2161b`, `96b1bf5`, `abb0a1d`, `66cbf89`, `3a51303` on top of `bfb17bf`; `52b36ee` is a merge of main and adds nothing to this task). Judged against brief SL1 part SL1a, the first review (`SL1a-review.md`) and the lead's rulings (`wave7-batch3-rulings.md`, section SL1a). Read only, nothing run.

## Every path by which a file's level can be written below 3

There is exactly one. No other production code writes `record.sensitivity` or `record.sorted_by` (searched `services/` and `db/migrations`; the migrations only move levels up or re-run triggers). The path is:

`sorterHandler` (`work/sorter.ts:203`) → `levelFile` (`work/file-level.ts`) → `decideFileLevel` → `data.fileLevel.write` → `writeLevel` (`data/file-level.ts`).

The guards that stand before a write of 2, in the order the code meets them:

| Guard asked for | Where | Holds? |
| --- | --- | --- |
| Only an unsorted upload of this Brain, not removed | `readForLevel` select; repeated in the `update ... where` | Yes, and re-checked under the row lock at write time |
| Longer than what was sent stays 3 | `whole` in `readForLevel`, rule `long` in `ruleKeeps` | Partly: true for passages, but blind to pages the reader skipped (finding 1) |
| ANY passage marked with personal data stays 3 | `ruleKeeps`: `piiPassages > 0` → `pii` | Yes. No setting left that could loosen it |
| Uploaded before `cut_after` stays 3 | `r.fetched_at < $3::timestamptz` → `cutBefore` | Yes, the comparison is right (see below); the date chosen is the merge, not the deploy (finding 4) |
| People words in name or path, glued digits too | `wordsOf` splits letter/digit; list extended | Yes for the cases given; Turkish suffixes miss (finding 5) |
| Held Brain: no call | `file.held` → note `held_back`, return; the call also states `level: 3`, so the wrapper refuses it if the hold is switched on mid-run | Yes |
| Model answers only 2 or 3 | zod `z.union([z.literal(2), z.literal(3)]).strict()` | Yes. 1 and 4 are unreadable, the file stays 3 and unsorted |
| Confidence at least 0.7 | `reply.sure < sureMin` | Yes at today's config, but the config accepts any value above 0 (finding 3) |
| Not a dry run | `input.dryRun` | Yes |

### Is each guard evaluated on the data the write uses?

- **Passages still arriving while the Sorter runs.** In today's code they cannot. The Sorter starts only on `claims.checked`, which the Checker raises after the Reader, which starts only when the record is `parsed` (`write_reading`, and for a long file `_join` after every part is at rest). No production code adds passages to a parsed record or changes `passage.pii` after insert (spans go in with the passage, in one transaction). So the read and the write see the same passages. But nothing in this PR checks that; it relies on the trigger order (finding 2).
- **A file whose reading is not finished.** Same as above for `received`. Not covered for a parsed file whose reader left pages out (`meta.ocr_pages`, `meta.cut`): finding 1.
- **A file with zero passages.** `whole` is true (`0 <= 0`), so the model is asked with only the name and folder, and may write 2 (finding 6).
- **A second task on the same file.** Two Sorter tasks may both read and both ask (two calls, bounded by each task's budget). The write's `sorted_by is null` under `for update` lets only the first write; the second records "already sorted, nothing written". Safe.
- **Held Brain switched on between the answer and the write.** The text has already gone; writing the level sends nothing. Acceptable.

### `cut_after`

- Config: `"2026-12-07T20:55:23Z"`, quoted, read with `CORE_SCHEMA` (no YAML timestamp type), checked with `z.iso.datetime({ offset: true })`. A value without `Z` or an offset is refused.
- SQL: `r.fetched_at < $3::timestamptz`. The string carries `Z`, so the session time zone plays no part. `fetched_at` is `timestamptz not null default now()`. For an upload it is set once, at the record's insert (`uploads.ts:426`, `records.ts:124`), which is before any passage is cut. A copy of a record (migrations 0004, 0022) keeps the old time, which errs to 3. The comparison is right.
- 20:55:23Z is the merge of PR 202 (`ca0b403`, 23:55:23 +03:00). The tests pin both sides of the edge (one second before stays 3; at the edge goes to the model).
- But see finding 4: the right moment is when the record runner with PR 202 went live, not the merge.

### The rewritten database test

`a file marked lower never carries a passage with personal data down` became two tests.

- The first, `one passage marked with personal data among many keeps the whole file at 3 by rule, with no call`, now proves the rule end to end: no call, `sorted_by = 'rule'`, every fact 3, nothing for a level 2 reader. It also puts an unmarked name and pay beside the mark.
- The second, `a file written lower never carries a passage with personal data down`, writes 2 directly with `data.fileLevel.write`. That is honest: since the rule keeps any marked file at 3, the model path can no longer reach this state, so the database backstop can only be shown by writing directly. Its assertion is tighter than before (the level 2 read must equal exactly the clean fact). It dropped the `record_seen` part, which the old version did not assert either.

### Other tests

- No existing test outside this PR's own files was changed. The only other file is one line in `vitest.config.ts`.
- Inside the PR's own tests, the changes follow the rulings:
  - The level 4 cases flipped from "read" to "unreadable".
  - The `decide` line for level 4 was removed.
  - A database test for a reply of 4 was added.
  - The scale test now also expects `whole: false`.
- The scale test is still titled "goes to level 2". It writes directly, because the Sorter path can no longer lower such a file (200 marks, far over `first_chars`). The title misleads but the assertions are honest.

### Money

Still one call through `askForText` → `tools.ask` (`services/access/src/model/`), job `sort`, stated level 3, no model name in code. A cut asks once more with double tokens. Rules, `cutBefore` and `held` return before any call. Unchanged and sound.

## Findings

1. **must-fix**: `services/access/src/data/file-level.ts`, `readForLevel` (`whole`).
   - **What happens:** `whole` counts only passages. A parsed PDF with scanned pages keeps them out of the passages and lists them in `record.meta.ocr_pages` (`services/record/.../db.py:521`, "Text recognition (OCR) takes them later"). Text the reader left out is listed in `meta.cut`. A one-page cover letter plus two scanned pages (an ID copy, a signed contract) is "whole". The model reads only the cover and can write 2 with `sorted_by = 'model'`.
   - **Why it matters:** the level is never asked again. When OCR lands, its passages take the record's 2 through `passage_inherit`, and the finders mark only identifiers, not names or pay. Nothing leaks today (no passages, no facts, no route serves the raw file), but the wrong level is stored now. The lead's ruling is literal: "the model never levels text it did not read."
   - **Smallest fix:** select `r.meta` in the first query and set `whole = false` when `jsonb_array_length(coalesce(meta->'ocr_pages','[]')) > 0` or `meta ? 'cut'` with a non-empty list. Add one DB test: a short parsed file with `meta.ocr_pages = [2]` stays 3 by rule `long`, with no call.

2. **should-fix**: `services/access/src/data/file-level.ts`, `readForLevel` and `writeLevel`.
   - **What happens:** neither checks `record.state`. Today only a `parsed` or `read` record can reach the Sorter. But a long file mid-parts (`received`) already holds the passages of its finished parts. If a Sorter task ever ran on it (a hand-started task, a future trigger), a few short parts would be "whole", the file would go to 2, and the later parts would arrive at 2.
   - **What should happen:** the guard should not rest on the trigger order alone.
   - **Smallest fix:** add `and r.state in ('parsed', 'read', 'sorted')` to the read's `where` and to the update's `where`. One unit or DB case with a `received` record returns null.

3. **should-fix**: `services/access/src/work/sorter-config.ts:49`, `sure_min: z.number().gt(0).max(1)`.
   - **What happens:** a config edit to 0.3 would let an unsure 2 through. The fixer removed `pii_share_keep` from the config for exactly this reason ("so a config edit cannot loosen it"). The same applies here, and the ruling fixes the floor at 0.7.
   - **Smallest fix:** `z.number().min(0.7).max(1)`, and one parse test that 0.69 is refused.

4. **should-fix (for the lead, at deploy)**: `config/sorter.yaml`, `file_level.cut_after`.
   - **What happens:** the value is the merge of PR 202. Deploy is a manual workflow (`docs/deploy.md`). Files uploaded after the merge but before the record runner with PR 202 went live were marked by the old finders, yet pass this guard.
   - **Smallest fix:** at the first deploy that carries this PR, set `cut_after` to the time the record runner image with PR 202 went live, if that is later than 20:55:23Z. Put this in the deploy note. The comment in the yaml already says so; make it a checked step, not a comment.

5. **should-fix**: `services/access/src/work/file-level.ts`, `holds`, and `config/sorter.yaml`, `people_words`.
   - **What happens:** words are matched whole. Turkish adds suffixes, so these all miss:
     - "Bordrolar", "Maaşlar", "Özgeçmişler", "Personeller", "İzinler", "Adaylar", "Sicili", "Özlük_dosyası" (`ozluk` hits, `ozlugu` does not);
     - "MüşteriListesi" (camel case, one token);
     - "Çalışanlar" (`calisan` is not in the list).
   - **Smallest fix:** match a people word of 4 letters or more as the start of a token. Keep the short words (`cv`, `ik`, `hr`, `sgk`) whole. Add `calisan`. Add test cases "Bordrolar 2026" and "Maaşlar.xlsx". A word that matches too much errs to 3, the safe side.

6. **should-fix**: `services/access/src/data/file-level.ts`, `whole` when `passages = 0`.
   - **What happens:** a parsed file with no passages is "whole". The model is asked on the name and folder alone and can set 2, which opens the record's title and path to level 2 readers on a guess with no text. It also spends a call on nothing.
   - **Smallest fix:** `whole = passages > 0 && ...`, so rule `long` keeps it at 3 with no call. Better still, give it its own reason (`empty`). One unit case.

Checked and found sound:
- The 1 and 4 refusals.
- The held Brain.
- The hand level.
- Dry run.
- The double run.
- The lock and the `sorted_by is null` guard.
- Steps hold codes and numbers only.
- The seal (`inBrain` on every statement).
- Parameters only.
- No contract file touched.
- `whole` and the text sent are the same string (`firstText` is `joined` whenever `whole` is true). Postgres counts characters and JS counts UTF-16 units, so the check can only err to "long".

Closing line: merge after fixes (finding 1 before merge; 2, 3, 5 and 6 are small and should ride with it; 4 is a deploy step).
