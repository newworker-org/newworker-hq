# Review of PR 207, B6C the report page (`t/B6C-report-page`)

Read against the B6 brief (top sections, rules, Part C, Seams, Do not), CLAUDE.md and design/README.md. PC sizes only; no phone layout and no screenshots are asked for.

What holds up, checked:

- **Levels and money.** The page reads `reports`, `report/:id`, `groups`, the Map, `brain` and the thing sheet. Each of these is filtered by the asker's level on the server, so the screen cannot see more than the signed-in role may read. Nothing about money is read for this page or shown on it. `brainQuery` is used for the name only.
- **Polling stops.** `refetchInterval` is on only while `writing` is set. On unmount the observer goes and the give-up timer is cleared. With the tab hidden, the interval pauses (react-query's default, `refetchIntervalInBackground` false). A failed try keeps the old data and polling goes on until 1,200 s (`retry: false`, so nothing stacks). The give-up timer is set once a press, because `writing` is set once.
- **2,000 cited facts.** Only 5 squares and "+N" are drawn. The list opens 20 at a time, each item read only in view. The test counts 0 `claims/` requests before a press.
- **1,000 editions.** 5 rows, then 50 a press.
- **`askReport`** in `api/client.ts` is one small function beside B6A's, parsed through `taskStarted`. That is honest, because B6A did not ship it.
- **Changed existing tests.** `scope.test.ts`, `frame.test.tsx`, `brains.test.tsx` and `shell.test.tsx` only add "Rapor" to the tab lists the brief asked for. `names(customer, "their")` still asserts no Rapor in Onlar. Honest. Two test titles in `frame.test.tsx` (lines 135, 179) still say "Bugün, Beyinler, Harita" while asserting Rapor too: wording only.
- **`sheets.test.tsx`.** The assertion moved from `getByText("Şirket · Pazar")` to: the link "Şirket", whose parent reads "Şirket · Pazar". It asserts the same text and the link on top of it. Honest.
- **`look.test.ts`.** The allowlist for `upload/Alive` gains one file, `reports/ReportPage.tsx`, where the square is the writing mark "Raporcu yazıyor." with `live-blink`. That is "alive now", which design/README.md 2 and 6 allow. It is the one yellow on the page; the button is paper. Honest and narrow.
- **Words.** All in `words.ts`, plain Turkish and few, except the one noted below.

## Findings

1. **must-fix**: `apps/hq/src/reports/ReportPage.tsx:127` (`shown`), with `router.tsx` `baskiOf`.
   - What happens: `?baski=<id>` is checked only as a uuid. `GET reports/:id` answers any report of this Brain: any scope, the batch summary and room editions included (brief A). So `/brains/x/reports/thing/<A>?baski=<id of the whole-Brain edition, of thing B's, or of a drop summary>` shows that body under the head "Rapor · <A>", with its edition line and the "eski baskı" banner. Another Brain's id gives 404, which is correct.
   - What should happen: a report whose `scope` or `scope_key` is not the page's is not shown. Show the sheets' not-found sentence.
   - Smallest fix: after `older` loads, if `older.data.report.scope !== aim.scope || older.data.report.scope_key !== key`, render `<Failed what={gone}>`. Add one test each for another scope and another key.

2. **should-fix**: `ReportPage.tsx:102-103`.
   - What happens: `sending.current` goes back to `false` in `finally`, including after a 202. In the gap between `setWriting` and React's next render, the button and `useVerb`'s `latest.current` still hold the old `request`, which closed over `writing === null`. An Enter held on the button, or a held `u` or Shift+R, repeats every ~30 ms. One repeat in that gap sends a second `POST`. The server's dedupe answers the same task, so no second task is written, but "one POST per press" breaks.
   - The test fires both clicks while the first is still in flight, so it never reaches this gap.
   - Smallest fix: reset `sending.current = false` only in `catch`, and in the effects that end `writing` (new edition, give-up). Add a test: wait for the POST to resolve, then click again before the re-render, or press `u` twice with the POST answered in between, and expect one POST.

3. **should-fix**: `ReportPage.tsx` `refusalWord`.
   - What happens: a `404` on `POST reports` falls to "Rapor şimdi istenemedi…".
   - What should happen: the brief maps `404` to the sheets' "Bu sayfa bulunamadı. Silinmiş ya da görmeye izniniz olmayabilir."
   - The test "a 404 is the sheets' own sentence" (`reports.test.tsx:309`) tests a 404 on `GET`, not on `POST`.
   - Smallest fix: add `if (code === "not_found") return <the sheets' gone word>`, and a POST-404 row in the `it.each`.

4. **should-fix**: `apps/hq/src/sheets/ThingSheet.tsx:109`.
   - What happens: the group word is a link for every thing with a `type_key`, also in our own Brain and in sector Brains. There `scopeOf` answers `404` for every group (brief A), so the link always lands on "Bu sayfa bulunamadı". Design 3 and 9a say a control that does nothing is not drawn.
   - Smallest fix: draw the link only for a company Brain (`brain.kind === "customer"`, already read through `brainQuery` in the sheet), else plain text as before.

5. **should-fix**: `apps/hq/src/reports/Places.tsx:12`.
   - What happens: `BrainReport` keys the page by `${slug}:${baski}`; the group and thing pages do not. On the whole-Brain page, a press on an edition row remounts the page:
     - an open "Tümü" list folds back to 5, so the row just chosen and marked "Gösterilen" is often no longer in view;
     - a running "Raporcu yazıyor." mark is dropped and its polling stops, while the asked task still runs, and the button comes back.
   - Smallest fix: key by `slug` alone, as the other two do.

6. **should-fix**: `ReportPage.tsx:200`.
   - What happens: the banner "Bu eski bir baskı" shows whenever `baski` is set, even when `baski` is the newest edition's id (a copied link) or a room edition newer than `latest`.
   - Smallest fix: show it only when `baski !== latest.id` and `older.report.edition < latest.edition`.

7. **should-fix**: `apps/hq/src/reports/Unknowns.tsx:24`.
   - What happens: every hole of the scope is listed with no fold. For the whole Brain that is every `map.holes` row, across all areas. Design 7 asks for the first 5 to 7 and "Tümü"; the sections beside it use `Fold` at 7.
   - The rows are keyed by `label`. The same question label in two areas gives duplicate keys and dropped rows.
   - Smallest fix: `Fold` with `LINES_FIRST`, keyed by `section_code:question_code` (pass the objects, not the labels).

8. **should-fix**: `apps/hq/src/reports/Lines.tsx:57`.
   - What happens: the square turns paper only when the pointer is on the 8 px `<i>`, not on the 16 px button around it. It never turns paper on keyboard focus. The brief: "the paper colour under the pointer and on focus".
   - Smallest fix: `group` on the button, and `group-hover:bg-paper group-focus-visible:bg-paper` on the `<i>`.

9. **should-fix**: `ReportPage.tsx:57`.
   - What happens: `useBrainMap(slug)` is asked on the thing page too, where the holes come from the sheet and the Map is never used. The read is filtered by level, so nothing leaks; it is only wasted work.
   - Smallest fix: `enabled: aim.scope !== "thing"`. This needs `useAsked(mapQuery(slug))` with `enabled`.

10. **should-fix**: `apps/hq/src/reports/reports.test.tsx`. Gaps against the brief's test list:
    - The newer-edition test invalidates the query by hand (`:273`), so the 3 s poll itself is never proven.
    - `Shift+r` is not tested (only `u`).
    - No test that polling stops on unmount or after give-up.
    - Smallest fix: drive the poll with fake timers (`advanceTimersByTimeAsync(3000)`, then count GETs; unmount, then count again), and add `Shift+R` on the empty page.

11. **should-fix**: `apps/hq/src/reports/Editions.tsx`.
    - What happens: `` `Tümü (${…})` `` is written inline. The brief says every word of the page lives in `words.ts`.
    - Smallest fix: `WORDS.all(n)`.

merge after fixes
