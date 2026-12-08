# SW5b. The clean look, second half

Written 7 Dec 2026 by a planner, against `main` at 4dfeb56 (PR 208, SW5, is merged in it as febf642).
Source: "What is left for a second builder" at the foot of `/mnt/project-files/hq-build/reviews/SW5-review.md`.
Two lanes, two builders, about 45 minutes each. No file is in both lanes.

Read first: `CLAUDE.md`, `design/README.md` (the law of the look), `briefs/SW5.md`, the review.
The audit with its shots: `/mnt/project-files/hq-audit/2026-12-07-screen-walk.md`, `/mnt/project-files/hq-build/shots/walk-dec07/` (04 the Map, 33 a thing sheet, 34 a fact sheet).

## esad's rulings for this pass (7 Dec)

- **No screen walk and no picture tour.** "Point 5, the shots" is dropped. Take screenshots only as your own check. Do not save them as a deliverable and do not write a LIST.txt.
- PC sizes only: judge at 1536x730, then 1440x900 and 1920x950. No phone work.
- Screens clean, not crowded with text. Proper layouts, organised sections. Fewer words beat more.
- One clear heading per section. No raw ids, no English, no model text shown as it came.
- Screen text is plain Turkish. Words in Archivo; mono only for figures.

## Rules for both lanes

- Look and words only. Do not change behaviour, API calls, query keys or data shapes.
- Contracts change only through the coordinator (`packages/contracts`, `docs/contracts`, `db/migrations`). If an item needs one, stop on that item, do the smallest honest screen, and report it.
- `apps/hq/src/look.test.ts` pins line numbers: yellow (`ask/Working.tsx:232`, `changes/ChangeCard.tsx:38`, `frame/BrainBar.tsx:21`, `frame/Picker.tsx:212`, `shell/FrameRail.tsx:154`, `ui/bits.tsx:31`, `upload/Alive.tsx:3`, `waiting/Item.tsx:36`) and opacity (`places/NewBrain.tsx:106`, `research/StartWindow.tsx:477`). Lane 1 touches none of these files. Only lane 2 edits `look.test.ts`; if a pinned line moves, lane 2 moves the pin in the same commit.
- Tailwind scans the source text. A bare word `filter`, `blur` or `shadow` written as its own token in a string or comment in `apps/hq/src` can build a utility that `look.test.ts` refuses. Do not add one; run the look test after every change.
- No radius, shadow, gradient, inline style, colour outside `--nw-*`, yellow on a finished thing, text below grey-5.
- Type steps come from the tokens in `apps/hq/src/index.css:98-102`: `text-title` 22, `text-head` 17, `text-name` 13 (body), `text-num` 12 and `lbl` 11 (small). The answer's 18 px (`ask/answer/Answer.tsx:110`) is the law of section 2 and stays.
- Checks before you say done, pasted in the PR: `pnpm --filter @hq/app typecheck`, `pnpm --filter @hq/app test`, and `pnpm check`.

---

## Lane 1: counts, Map labels, the phase bar, P3, P4

Branch `t/SW5b-counts-map`. Merge this lane first.

**Files (only these):** `apps/hq/src/map/*` (BrainMap.ts, BrainMapView.tsx, labels.ts, place.ts, summarise.ts and their tests; a new `map/lit.ts` with its test is allowed), `apps/hq/src/sheets/*`, `apps/hq/src/frame/PhasePanel.tsx`, `frame/phases.ts`, `frame/phase.test.tsx`, `frame/phase-service.test.tsx`, `apps/hq/src/review/Added.tsx`, `review/counts.ts`, and a new `review/added.test.tsx`.
In these files, also put every `text-[Npx]` on the token steps above (lane 2's scan will then pass on them).

### 1.1 Point 4b: bilgi and boşluk from the kept sums

The bar reads `tally()` (`services/access/src/data/brains.ts:48-85`): bilgi is `facts:live` (an area: `area:<code>`), boşluk is the open questions. The Map reply carries the same: `sections[].claims` (kept), `sections[].holes`, `total.claims`, `total.holes` (`packages/contracts/src/api.ts:417-459`, filled at `brains.ts:296-326`).

What is wrong now:
- `map/BrainMapView.tsx:181-182`: the size bar counts boşluk as `map.holes.length` (the listed array) and the total as a sum it makes itself. Today the list is not capped so the numbers agree by luck. Use `map.total.holes` and `map.total.claims` (under Onlar, where the view drops our own areas, sum the shown `sections[].claims` and `sections[].holes`, never the array length). Gruplar's row count (`:177`, `sections[].claims`) is already right: keep it.
- `map/BrainMapView.tsx:486-495`: the dot's card says "N boşluk" and "Henüz boş. N yer" from `thing.holes`. That number is not a count: `place.ts:11-13` deals an area's holes out to its things in turn, for the drawing. It can disagree with the thing sheet. Drop it: the card shows bilgi only ("N bilgi", or "Henüz bilgi yok.").
- `sheets/ThingSheet.tsx:74-75`: `total = max(map's thing.claims, rows loaded)`. There is no kept sum per thing (the Map's `things[].claims` is counted on load, `brains.ts` `ranked`). Show one number: the Map's `thing.claims`, the same one the dot's card and the Gruplar row show; with no Map held, the loaded rows' count with no claim to be the total. Boşluk on the sheet stays `open_questions.length` (`:220-223`), its own read. **Report:** a kept per-thing sum needs a contract change (a `thing:<id>` key or similar).
- Review (`review/Added.tsx:61`, `:85`, the area bars from `area:<code>`): these already read the batch's kept `tally` rows (api.md line 330), so no number changes. A drop has no boşluk key, so the review shows no boşluk: **report** it, do not invent one. Make sure each "bilgi" line says which number it is: the total line is `facts`, the "onay beklemeden" line is `facts:live`.

Tests: in `map/view.test.tsx`, a Map reply whose `total.holes` (9) differs from `holes.length` (3) shows 9 in the size bar; a dot's card shows no "boşluk". In `sheets/sheets.test.tsx`, a thing sheet with a Map that says 12 and 5 loaded rows shows 12 once. In `review/added.test.tsx`, counts `{facts: 10, "facts:live": 7}` show "10 bilgi" in the total line and "7 bilgi onay beklemeden" and no other bilgi figure.

### 1.2 M6: labels the reader cannot place

Now: `map/BrainMap.ts:358-368` puts a label on the 40 biggest things at rest ("Satış birimi", "Satın alma"). The reader sees names that are not rows in Gruplar.
Change: at rest, only area labels stand (they are Gruplar's rows). A thing's label stands only while its area is chosen in Gruplar (`V.filt`) or a dot is selected (`V.sel`); then Gruplar's open list shows the same names. Do the choice in a pure helper in `map/labels.ts` (e.g. `thingLabelShown({ filt, sel, area, selThing, thing })`) and call it from `drawLabels` (`BrainMap.ts:575-598`).
Test in `map/labels.test.ts`: at rest no thing label is wanted; with area 2 chosen, things of area 2 only; with a dot selected, its own thing only.

### 1.3 M5, second half: no label on a dot

Now: `fitLabels` (`map/labels.ts:60-97`) places a thing label at `0.75 × side` from the ball's centre, so it starts inside the ball, and `drawLabels` passes only the lit hub dots as obstacles (`BrainMap.ts:602-609`), not the small bilgi dots around them. Shot 04 shows "Örnek Kurulum 1", "Katalog", "Örnek Enerji" standing on dots.
Change: a thing label starts clear of its ball (`side + 6` px); obstacles are every lit dot with its drawn radius plus each ball as one circle (centre, `side`). Area labels test against the balls too.
Test in `map/labels.test.ts`: a thing want with side 40 at x 500 gets a box with x ≥ 546 or x + w ≤ 454; a field of 50 small dots and 6 balls: no returned box meets any of them (use the existing `onDot` rule).

### 1.4 M10, second half: one control for the phase in the bar

Now: `frame/PhasePanel.tsx:342-355` draws the squares and the phase name (`PhaseSquares`, `:99-118`) and beside them a second control, "Sıradaki: …" (`nextLine`, `phases.ts:79-84`), in a box cut at 280 px. Shot 34 shows "Sıradaki: Dış Beyin onayla…" next to "Dış Beyin" for one dialog.

**Ruling: the phase name stays; "Sıradaki: …" leaves the bar.** Reason: the name is the state the glance rule asks for (section 4), it is short and never cut, and it is already what the bar shows when the source cannot tick or move (and under Onlar), so the bar looks the same in every case; what is next is read inside the dialog, which lists it.

Change: when the source has `tick` and `move`, the squares and the name become the one button (`aria-haspopup="dialog"`, `aria-expanded`, hover grey-2, no box border); otherwise they stay plain text as today. Remove `nextLine` from the bar; keep it only if the dialog uses it, else delete it and its test. Update the file's head comment (`:1-11`) and `PhaseBits`'s comment (`:330-334`).
Tests to change (they pin both): `frame/phase.test.tsx:56, 72-75, 113, 122, 195, 224, 241, 244, 251` and `frame/phase-service.test.tsx:81, 92, 110, 134, 139-142`. The new pins: the bar's one dialog button is named by the phase ("Dış Beyin"); no "Sıradaki" anywhere in the banner; without tick/move, "Dış Beyin" is plain text and no button opens a dialog. Rename the test at `phase-service.test.tsx:139` to say so.

### 1.5 P3: the gap in the fact sheet's source quote

Now: `sheets/FactSheet.tsx:180-183` passes `claim.quote` to `Cut` (`sheets/parts.tsx:70-75`), which keeps line breaks (`whitespace-pre-line`). A quote like "Fatura 1\n\n\nSipariş numarası…" stands as a name, an empty gap, then the quote (shot 34). The record name also shows four times on that sheet (head, link, quote, "Çevresindeki metin", source row).
Change: trim the quote and fold runs of blank lines to one break before it is shown (a small pure helper in `sheets/parts.tsx` or `sheets/join.ts`). Put the source row (`:203-212`) straight under "Kaynak", then the quote, `gap-1` between them. Where "Çevresindeki metin" is the same text as the quote or the record name, do not draw it.
Test in `sheets/sheets.test.tsx`: a quote "Fatura 1\n\n\n  Sipariş numarası: 1." renders with no blank line; a context equal to the record name is not drawn.

### 1.6 P4: the selected dot's long line

Now: `map/BrainMap.ts:436-450` (`paint`, a dot selected) lights every line that touches the selected dot, including the sheaf line from the centre (dot 0, kind 1, built at `:247`), and forces the centre lit (`:442`). Zoomed on the selection, the centre is far off, so a thin line runs out of the frame (shots 33, 34).
Change: with a dot selected, light its bilgi lines and its ties, not the sheaf line, and do not light the centre. Move the choice into a pure `map/lit.ts` (`litLines(rel, sel, thingOf)` returning the state of each line) so it is tested without WebGL.
Test in `map/lit.test.ts`: with a thing selected, the line `[0, dot, area, 1]` is 0; its bilgi lines and ties are 2.

### 1.7 Capitals in research/: already done

`research/words.ts` is in sentence case since W5C (commit 823aa46), and `look.test.ts` no longer exempts `research/` (the scan at `:362-370` covers every shipped file). Nothing to do. Say so in the PR.

---

## Lane 2: the page-by-page pass (point 2)

Branch `t/SW5b-page-pass`. Rebase on `main` after lane 1 merges, before you add the scan in 2.3.

**Files (only these):** `apps/hq/src/waiting/*`, `review/*` except `Added.tsx`, `counts.ts` and `added.test.tsx`; `places/*`, `ask/*`, `upload/*`, `shell/*`, `changes/*`, `frame/*` except `PhasePanel.tsx`, `phases.ts`, `phase.test.tsx`, `phase-service.test.tsx`; `ui/*`, `index.css`, `look.test.ts`. Not `research/`, not `reports/`, not `map/`, not `sheets/` (lane 1 owns those).

### 2.1 The four rules, on every page

At 1536x730 first, then 1440x900 and 1920x950, open each page with Örnek data and fix what is crowded:
1. **Four type steps.** Page title `text-title`, section head `text-head`, body `text-name`, small `text-num`/`lbl`. Today there are about 128 arbitrary sizes (`text-[12px]` to `text-[20px]`) across `frame/`, `ask/`, `upload/`, `places/`, `changes/`, `shell/`, `review/Understood.tsx`. Each goes to the nearest step. Only the answer's 18 px stays.
2. **One heading per section, and one page title.** No box in a box: a bordered block inside a bordered block loses its inner border. Gaps come from the spacing tokens and `--nw-unit` steps (8, 16, 24), the same gap between sections on one page.
3. **A list row is one line:** one main thing and at most three quiet details (grey-5/6, small step).
4. **Cut words.** A label that repeats its heading goes. A sentence that explains a control becomes the control's name. No raw id, no English, no model text shown raw. No text block over three lines.

Pages: Bugün (`waiting/Bekleyen.tsx`, `waiting/Item.tsx`), the review (`review/Review.tsx`, `Understood.tsx`, `Waiting.tsx`, `Spot.tsx`, `Changes.tsx`, `Files.tsx`), Beyinler and a Brain (`places/Brains.tsx`, `places/Brain.tsx`, `NewBrain.tsx`), Ask (`ask/*`), Ekle (`upload/EklePanel.tsx`), Geçmiş, Git, the key map (`shell/*`), the frame (`frame/CompanyWindow.tsx`, `HoldSwitch.tsx`, `BrainBar.tsx`, `Bar.tsx`, `Counts.tsx`), the shared `ui/bits.tsx`, `ui/states.tsx`.
For each page, write one line in the PR: what you cut or merged. Screenshots are for your own eyes only.

### 2.2 Keep the pins true

When an edit moves a pinned line (yellow or opacity list in `look.test.ts`), move the pin in the same commit, never widen it. Tests that look up a label by its text change with the label.

### 2.3 The scan that keeps the steps

Add to `look.test.ts` ("the source"): no `text-[<n>px]` in a shipped file, except `ask/answer/Answer.tsx` (the answer's 18 px). If lane 1 has not merged when you finish, list its files as a named skip with a comment "until t/SW5b-counts-map merges", and say so in the PR.
Test that the scan works: `capsAt`-style self-checks, one line that must fail (`className="text-[14px]"`) and one that must pass (`className="text-name"`).

---

## What to report (each lane, in its PR body)

- The checks' output, pasted.
- What you did not do, and why.
- Lane 1: the two contract gaps (no kept per-thing sum; no boşluk key for a drop), worded for the coordinator.
- Anything you found that this brief did not expect.
