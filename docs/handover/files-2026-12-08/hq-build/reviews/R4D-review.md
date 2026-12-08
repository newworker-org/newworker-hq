# Review of PR 216, `t/R4-words` (R4 lane D: items 2, 4, 7)

Read against `briefs/R4.md` lane D, at `origin/t/R4-words` (ecd6bf41). Diff: `data/reports.ts`, `work/reader.ts`, `search/index.ts`, `data/match.ts`, `work/checker.ts`, and tests. The PR stays inside lane D's files and touches no contract file.

## Findings

1. **must-fix**: `services/access/src/data/reports.ts` 643 (`wholeLine`), the sentence-end test `/[.?!](?=\s|$)/` run on `head`.
   - **What happens:** A Turkish abbreviation or ordinal counts as a sentence end. So does a dot at the cut point, because `$` matches the end of the cut `head`, not the end of the body. I ran a copy of the function on bodies over 240 characters:
     - `"Örnek Yapı A.Ş. 2019 yılında kuruldu …"` gives the line `"Örnek Yapı A.Ş."`.
     - `"Şirket 2024 yılının 3. çeyreğinde büyüdü …"` gives `"Şirket 2024 yılının 3."`.
     - `"Örnek ciro 1.250 bin lira …"` with the limit landing just after `1.` gives `"Örnek ciro 1."`.
     - Dates like `12.03.2024` and numbers like `1.250` inside the head are safe.
   - **Why it matters:** The line goes into a frozen report and can never be fixed later. The brief's done-means says "gap and changed lines are whole sentences". `A.Ş.`, `Ltd. Şti.`, `vb.`, `No.` and ordinals ("3. çeyrek") are everyday Turkish business text.
   - **What should happen:** A dot counts as a sentence end only when:
     - the character after it in the **whole** text (`chars[i+1]`, not `head`) is a space or the end of the body; and
     - it does not close a single letter or a run of digits (`A.Ş.`, `3.`); and
     - it does not end a short fixed list of words: `Ltd`, `Şti`, `vb`, `vs`, `No`, `Dr`, `Sn`, `bkz`.
   - **Smallest fix:** Test the match against `text` with the index inside `n`, and skip matches whose preceding token is `^\p{L}$` (a single letter), `^\d+$` or in the list.
   - **Tests to add:** one-sentence bodies of over 240 characters that hold "A.Ş." and "3." early, and a body whose 240th character is the dot of "1.250". All must end on a whole word and "…".
   - **On the existing test:** "a dot inside a number is not a sentence end" (`test/report-lines.test.ts` 39) passes without testing anything. With n=60 the cut never lands near "1.250", and that dot is followed by a digit.

2. **should-fix**: `apps/hq/src/review/Changes.tsx` 102, `<span className="truncate">{line.text}</span>`. This is outside lane D's files, so it goes to the lead.
   - **What happens:** "changed" lines used to be the 48-character `short` and fit the row. They are now up to 240 characters. The Review page's Changes list shows them on one line cut by CSS, often mid-word with "…". So the screen still shows a cut line, even though the stored line is whole. The full text appears only when the row is opened (line 107).
   - **Note:** `reports/Unknowns.tsx` (the gaps) wraps at 62ch and is fine. No zod limit applies: `reportLine.text` is `min(1)` only. No deck slot reads these lines.
   - **What should happen:** The row shows the whole line.
   - **Smallest fix:** Change `truncate` to `line-clamp-2`, or leave the line unclamped, in a follow-up screen task. Name this in the PR as found and not done.

3. **should-fix**: stale words about the fallback step.
   - **What happens:**
     - `services/access/src/search/index.ts` 266 still says "Each fallback is said: in the note step and in the record's meta".
     - `config/web-search.yaml` 8 and 9 still say "Every fallback is written in the step ('serper: <reason>, answered by claude')".
     - Neither is true any more.
   - **What should happen:** Both say the fallback is kept in the record's `meta.fallback`, and a `skipped` note is written only when no engine answered.
   - **Smallest fix:** Change the comment in `index.ts` (in lane). The yaml comment is outside lane D's files, so the lead takes it, or it rides with lane B's comment edit.

## Checked and found sound (the focus points)

- **Level 3 or masked text.** Using `body` in place of `short` cannot raise a line's level.
  - The level is the claim row's (`c.sensitivity`, or `s.level` for gaps), the same for both columns. It goes into `CodeLine.sensitivity` and the report's level as before.
  - `scopeChanged` still excludes facts about people (`not ${s.person}`).
  - No code masks `short` apart from `body`. The Reader writes `short` = "thing name: statement" and `body` = the statement, so the body holds less than the short.
  - The Answerer's gap body now shows the whole asked question (the `short` held 38 characters of it). It is written at the asker's own level, so the level is unchanged.
  - `scopeSample` already sent `body` to the model.
- **Search fallback: money and steps.**
  - The removed step was a `note` with `cost_usd` "0", so no money changes.
  - The answering engine's `found` step and serper's `found failed 0` step (when serper did call) stay.
  - A true skip (no engine answered) still writes its `skipped` step. The existing "when both fail" test still asserts it.
  - `meta.fallback` is asserted in the no-key test.
  - No screen shows a step's `error`: `shell/stepLine.ts` and `upload/steps.ts` read the verb and state. `shell/wait.ts` 39 to 42 compares `error` only with `HELD_WAIT_NOTE`, which this change does not touch.
  - With `keep: false` (only `cli/search-compare.ts`) the fallback now shows only in the returned `note`. That is acceptable for a CLI.
- **Translated titles.**
  - `git grep` over `services`, `apps/hq`, `eval`, `workers`, `docs` and `config` finds no code that compares with the old English titles.
  - `queue_item.title` is shown as stored (`waiting/words.ts` `parts`).
  - `data/checks.ts` 165 splits `retired_reason` on `' The model says: '` (`MODEL_SAYS`). It is written only for `broken` verdicts, from `BROKEN_WORDS`, both unchanged.
  - The not-sure words go only into `queue_item.title`.
  - Old rows stay English, as the brief says.
- **Reader `cutWord`.** It cuts at 47 characters plus "…", never inside a word, and is used at both `short` lines. `cut` is still used elsewhere, so nothing is left unused.
- **Changed existing tests.** All are honest.
  - `test/db/search.ts`: the no-key test and the 402/429/403 tests drop the `skipped` row the brief removes. The no-key test still asserts the meta.
  - `test/db/scope-report.test.ts`: the gap fixture became a 140-character body, and an assertion was added.
  - `test/db/checker.ts`: now asserts the Turkish title, which is a stronger check.
  - `test/db/queue.test.ts` and `test/db/sorter.ts`: literals updated as the brief asks.
  - `test/db/match.test.ts`: a title assertion was added.

merge after fixes
