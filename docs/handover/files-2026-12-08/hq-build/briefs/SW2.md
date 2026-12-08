# SW2. Geçmiş, the strip and one set of counts

Written 7 Dec 2026 by the v1 controller, against origin/main f220669. Size M. Branch `t/SW2-words-counts`, worktree `/home/user/wt/SW2`.

Read the findings **B3, S3, S10 (wording only), M8, M9, P1, P2** in `/mnt/project-files/hq-audit/2026-12-07-screen-walk.md` and look at the shots it names in `/mnt/project-files/hq-build/shots/walk-dec07/` (05-live.png, 37-duzeltici-working.png, 01-home.png, 73-picker.png, 30-map-group-open.png, 69b-review-44.png). Those findings are the brief.

## You own
`apps/hq/src/places/Live.tsx`, `apps/hq/src/shell/Strip.tsx`, `apps/hq/src/shell/Deck.tsx`, `apps/hq/src/frame/Counts.tsx`, `frame/Picker.tsx`, `frame/BrainBar.tsx`, `places/Brains.tsx`, `services/access/src/data/live.ts`, `data/brains.ts`, `data/cards.ts` and their tests; for S10 only the one sentence in `apps/hq/src/review/words.ts`. Touch nothing else, except to import. Other builders work now on `apps/hq/src/waiting/`, `upload/`, `review/` (all but that sentence), `changes/`, `sheets/`, `shell/GitList.tsx`, and the mask. If a fix needs one of their files, do not edit it: say so in your report.

## What done looks like
1. Geçmiş and the strip (B3): one plain Turkish line per step that names the file, the question or the company ("Fatura 1 okundu: 3 bilgi"). Never an id, never English, never a doubled word ("olmadı olmadı"). A step whose detail has no mapping shows the step's Turkish name alone, never the raw detail. One table maps every step verb and detail shape that `docs/contracts/events.md` lists; a test walks that list and fails on an unmapped verb. Costs: shown only where the contract says newworker sees them, as "0,06 $" with two decimals, and under one cent as "< 0,01 $".
2. Times are "11:13" everywhere (P1). The checkboxes in Geçmiş that do nothing are gone (P2).
3. A failure line in the strip that nobody can act on (M8) is said plainly once and leaves the strip once seen.
4. One count per word (S3): **bilgi = live facts** (gap claims and "missing answer" notes are not bilgi), **boşluk = open gaps**. One server function gives both for a Brain, an area, a group and a thing, and the bar, the picker, Beyinler and Gruplar all read it. A test plants facts, proposed facts, gaps and a missing answer and asserts the same two numbers on every read. If a number another builder's screen shows (the review, the sheets) must also change, export the function and name the call sites in your report; do not edit them.
5. The bar's scope (M9): on our own Brain it counts our Brain; the waiting count names its scope or is not shown.
6. S10 wording: "7 bölümde kişisel veri bulundu; yalnızca 3. düzey ve üstü görür."
7. Layout of Geçmiş: clean and calm, one line a step, time on the left, grouped under a day head; long lists stay virtual and read by key with a limit.
