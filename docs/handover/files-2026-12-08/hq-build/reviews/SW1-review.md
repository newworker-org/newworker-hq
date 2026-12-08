# SW1 review: t/SW1-bugun-rows (PR 198)

Reviewed 7 Dec 2026 against origin/main, diff `origin/main...origin/t/SW1-bugun-rows` (11 files). Nothing run.

1. **must-fix.** `apps/hq/src/waiting/ClashGroup.tsx` (the `useOrientedPairs` call) with `apps/hq/src/waiting/Compare.tsx` `useOrientedPairs`, against `services/access/src/data/queue.ts` `ITEMS`/`TARGETS`/`CLAIM_STEP` (lines about 711-750). The fix for S2 turns the pair only on the screen. The group decision still treats each item's own `claim_id` as "new", whatever its file date.
   - When one item is written the wrong way round (its fact comes from the older file), the screen puts the other fact on Yeni. The button then reads "Yenisi geçsin: <newer file>", but the service makes the older file's fact live and supersedes the newer one. That is the opposite of what the button says.
   - When both directions are in the group (the S2 case, and the new test "one clash of two facts"), both facts are `is_new` in `TARGETS`, because "a fact that is new wins over being older". "Yenisi geçsin" leaves both facts live and the clash unsettled. "Eskisi kalsın" rejects both facts.
   - Should happen: the decision means what the button shows.
   - Smallest fix, in `queue.ts`, which this task owns: in the group statements, work out new and old per pair by the source record's `doc_date` (with the item's own direction only when the dates are missing), and count a reversed pair once.
   - Also: the client test that fixes S2 checks only the picture. Add a db test with a reversed pair that decides `take_new` and `keep_old` and checks which claim is live afterwards.

2. **must-fix.** `apps/hq/src/review/rank.ts:15-18,52` (not this builder's file, but this PR breaks it). The review's "Seni bekleyen" ranks approve items by `APPROVE_ORDER.indexOf(title)`. An approve item that points at a claim now has the title `short␟Riskli alan: …`, so every item ranks last. The fixed order (money areas first, then people, and so on) is lost without a sign, and no test catches it, because the test fixtures use bare titles.
   - Smallest fix: `titleRank(parts(a).area ?? a.title)`, through the owner of `review/` or the controller. Add a test fixture with a packed title.

3. **should-fix.** `services/access/src/data/queue.ts` `wordsOf` (the `join(US)` and `${s}${US}${r.title}` lines) and `apps/hq/src/waiting/words.ts` `parts`. The parts are joined without removing U+001F from them.
   - A claim `short`, a thing name, a record title or a stored title that holds U+001F changes the number of parts. `parts` then shows the whole packed string, control character included. A match falls back to Onayla/Reddet. A stored title with exactly one U+001F and no short is split into a false headline and area.
   - Smallest fix: on the service, replace U+001F (and other C0 characters) with a space in each part before joining. Add a test with such a short.

4. **should-fix.** `services/access/src/data/queue.ts` `wordsOf` (the match select). The queue now returns person-thing names (`role`, level 3) and claim short lines to every reader of `GET /api/queue`, with no level check. Per api.md, `GET things/:id` answers 404 to a person below level 3.
   - In v1 everyone reads at level 4, so nothing leaks today. When levels arrive (wave 5), this becomes a leak to a lower level through the list.
   - Smallest fix: leave out the names and the short where `sensitivity` is above the reader's level (or ≥ 3 until the reader's level is known), and say so in the contract need.
   - Leak across Brains: none found. Every read is inside `inBrain` and keyed on `brain_id = $1`, and the record join is too.

5. **should-fix.** `services/access/src/data/queue.ts` `NOUN`. A match of kind `build` (which `match.ts` matches with org/company), `system` or `product` gets the question "Bu ikisi aynı mı?" and the buttons "Aynı"/"Farklı". The noun also comes from side A alone.
   - Smallest fix: map `build` to şirket, as match.ts groups it, and keep the plain form for the rest.

6. **should-fix.** `apps/hq/src/waiting/Bekleyen.tsx` (the bucket head, `{more ? "+" : ""}`). A head counts only the loaded rows. With 66 open items, the first page of 50 shows "Riskli alan: İnsanlar · 33+" instead of 40. Every head gets "+", even heads with nothing left unloaded.
   - Should happen: the true count where it is known, and "+" only on a head that may grow.
   - Smallest fix: for a head whose kind has a per-kind total (`total` with `kind`), use it when there is one area per kind. Otherwise keep the loaded count but write "en az N".
   - Also: there is no service-side test with 10,000 items. The 10,000 test fakes one page on the client. That is acceptable, given that reads are keyed and limited to 50.

7. **should-fix.** `apps/hq/src/waiting/Item.tsx` / `ClashGroup.tsx`. A group of one is now a single row (M12). The single path (`useClashFiles`) still shows the item's own direction, so a lone clash written the wrong way round puts the older file on Yeni. S2 asks for the newer source on Yeni always.
   - Fix together with 1: orient in the service, or orient `useClashFiles` by `doc_date`.

8. **should-fix.** `apps/hq/src/review/Waiting.tsx` and `Spot.tsx` still render `Item` without `pinned`, so an item opened there still covers the next row (S13 is fixed in Bekleyen only).
   - Smallest fix: pass `pinned` from those lists (owner of `review/`).

Tests changed:
- `compare.test.tsx` deletes "a line taken out shows the same compare view…" and two text checks. This is honest, because a group of one has no take-out path now, and hold.test still covers take-out in larger groups.
- `bekleyen.test.tsx`, the 1,000-item test: the per-page check of `[data-item]` count became a check on the head's text. It is weaker, but the final unfold still asserts 1,000 unique ids. Honest.
- The `/Çelişki: /` to `/\d iş/` name changes in hold/bekleyen/compare follow the new row and are honest.

Merge after fixes.
