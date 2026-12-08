# SW5. The clean look: one voice, calm layouts, organised sections on every screen

Written 7 Dec 2026 by the v1 controller, against origin/main after PRs 196 to 200 (and 198 when merged). Size L. Branch `t/SW5-clean-look`, worktree `/home/user/wt/SW5`.

esad, 7 Dec: "screens should be clean styled and not crowded with texts, proper layouts and organized sections". PC sizes only: 1536x730 first, then 1440x900 and 1920x950. No phone work.

Read `design/README.md` fully first; it is the law of the look. Then the findings **S9, S13 (in the review), M5, M6, M7, M10, M13, M14, P3, P4, P5, P6** in `/mnt/project-files/hq-audit/2026-12-07-screen-walk.md` with their shots in `/mnt/project-files/hq-build/shots/walk-dec07/`.

## What done looks like
1. **One voice (S9).** Every word on screen is Archivo. Mono only for figures (counts, times, money). Fix it at the source: the shared classes and components in `apps/hq/src/ui/` and the Tailwind theme, then sweep every folder of `apps/hq/src` for a mono class on words. A test in `look.test.ts` refuses a mono class on an element whose text has letters, by the same scan method that file already uses. No all-capitals mono headers (M13): sentence case.
2. **Hierarchy on every page.** One page title, section heads of one size, body, small label: four steps, from the tokens. No box inside a box. Equal gaps from the spacing tokens. A list row is one line with one main thing and at most three quiet details. Cut words: a label that repeats its heading goes; a sentence that explains a control becomes the control's name.
3. The named findings: Map area colours never repeat and labels never sit on dots (M5); labels the reader cannot place are either groups in Gruplar or not drawn (M6); the size bar's labels are whole or absent, never cut (M7); the phase dialog's words and its one button (M10); Ask keeps the approved three actions (Kopyala, Düzelt, Daha derin), no "Sakla", tighter gaps between turns (M14); P3 to P6.
4. **Wire two things batch 1 left for you:** `review/Waiting.tsx` passes `pinned` to `Item` and `ClashGroup` so an open item has its own height there too; the review, the sheets and Gruplar in `map/BrainMapView.tsx` show bilgi and boşluk from the same kept sums the bar uses (see PR 196's body; `tally()` in `services/access/src/data/brains.ts`). Where a number cannot agree without a contract change, show one number only and report it.
5. **Shots.** With Playwright (already installed; `require('playwright')`, `chromium.launch()`, deviceScaleFactor 1), `pnpm dev:hq`, and `page.route("/api/**")` answering Örnek data parsed through the contract shapes (script outside the repo, never committed), take at 1536x730: Bugün, an open item, a clash, Beyinler, a Brain's Map with Gruplar, a thing sheet, a fact sheet, Ask with an answer, the upload review, Geçmiş, the phase dialog. Save to `/mnt/project-files/hq-build/shots/SW5/` with a `LIST.txt`. Look at each yourself and fix what looks crowded before you report.

## You own
All of `apps/hq/src` for look and words. Do not change behaviour, calls or data shapes. Service files: none, except reading. Two builders work beside you on NEW screen files only (`apps/hq/src/research/`, `apps/hq/src/reports/`): do not touch those folders. Time limit for this brief: 60 minutes; push at 20 and 40.
