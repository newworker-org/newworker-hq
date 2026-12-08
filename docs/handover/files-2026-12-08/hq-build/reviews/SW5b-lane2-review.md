# SW5b lane 2 review: PR 212, t/SW5b-page-pass

Reviewed against origin/main 4dfeb56. Brief: /mnt/project-files/hq-build/briefs/SW5b.md, lane 2.

The type pass is clean. 106 sizes went to the steps. Only `Answer.tsx:110` keeps 18 px. All yellow and opacity pins still point at their lines (checked: ChangeCard:38, BrainBar:21, Picker:212, FrameRail:154, Working:232). No pinned file moved a line.

The new scan in `look.test.ts` checks itself on one line that must fail and one that must pass. On the branch it finds nothing outside its skips.

Changed existing tests: `changes.test.tsx` 647 and 1109 follow the reworded messages. That is honest. Nothing was weakened.

1. must-fix: brief 2.1, rules 2 to 4, across every page.
   - What happens: the PR says it plainly: "Rule 2 … and rule 3 … were not worked page by page". On every page except Değişiklikler it also says "Nothing cut". No page was opened at 1536x730. The brief dropped the shots only as a deliverable, not the look at the pages. So the heart of the lane was not done: one heading per section, no box in a box, a list row as one line, fewer words. Bugün (`waiting/*`), the review (`Review`, `Waiting`, `Spot`, `Changes`, `Files`), `places/Brains.tsx`, `NewBrain.tsx`, `ui/bits.tsx` and `ui/states.tsx` are untouched.
   - What should happen: each page is opened with Örnek data at 1536x730, then 1440x900 and 1920x950, and what is crowded is cut. One line per page in the PR says what was cut.
   - Smallest fix: merge this PR as the type-step half. The coordinator then opens a follow-up task for rules 2 to 4, or this lane does them before merge. Either way, the PR must not be read as "point 2 done".
2. should-fix: `changes/words.ts:161` (too_many_fixes).
   - What happens: "Biraz sonra yeniden deneyin" drops the daily cap. When today's limit is reached, a retry "a little later" fails again until tomorrow.
   - What should happen: the message keeps that point.
   - Smallest fix: "Şu an çok düzeltme var. Biri bitince ya da yarın yeniden deneyin; yazdığınız duruyor."
3. should-fix: `frame/Bar.tsx:62`.
   - What happens: Sabitle is `text-name` (13 px). The Biz/Onlar switch beside it in the same h-6 row is `text-num` (12 px), so two sizes stand side by side. The cause is the regex in `frame.test.tsx:489`, `/\b(num|lbl)\b/`. It meant the mono class `num`, but it also matches the size token `text-num`.
   - What should happen: one size for the bar's small controls.
   - Smallest fix: give both controls the same step. If that step is `text-num`, the coordinator rules on narrowing the regex to the bare class (a test change, so it is not this lane's call).
4. should-fix: `look.test.ts:428-430`.
   - What happens: the skips of `frame/PhasePanel.tsx`, `sheets/FactSheet.tsx` and `sheets/SourceSheet.tsx` must go once lane 1 merges. Lane 1 leaves no `text-[Npx]` in them.
   - What should happen: the skip list holds only `Answer.tsx`, plus `reports/ReportPage.tsx:235` until its own pass.
   - Smallest fix: rebase on main after PR 213 and delete the three lines. Also put `ReportPage.tsx` on the coordinator's list, so its skip does not stay for good.
5. should-fix: `frame/BrainBar.tsx:29`.
   - What happens: the comment says "only Sıradaki reads as a button beside it". After lane 1, the phase name is that button.
   - Smallest fix: reword it in the same rebase.
6. should-fix: PR body, Checks.
   - What happens: only `hq-check fast` is pasted. It was not `typecheck`, the full test run, or `pnpm check`.
   - Smallest fix: run the three and paste what they print.

Noted, not a fault: Ask's not-known and refusal lines went from 18 to 17 px. The brief keeps 18 only for `Answer.tsx`, and 17 is the nearest step. If esad reads them as part of the answer (design/README.md section 2), they go back to 18 with a named skip.

merge after fixes
