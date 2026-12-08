# Review of SW2 (PR 196, branch t/SW2-words-counts)

Reviewed 7 Dec 2026 against origin/main, diff of 5 commits (80e9264 to ab0ff8c). Read only; no tests or builds run.

1. **must-fix. The one count is not used, and it counts on load.** `services/access/src/data/brains.ts:59-83` (`tally()`).
   - What happens: `tally()` has no caller outside its own test (`git grep "tally("` in services finds only `counts-one.test.ts` and the unrelated exam/measure helpers). The card, Beyinler, the picker and the Map still read `claimCounts`, `sectionCounts` and `brainMap`. They share the `LIVE_FACT` and `HOLES_FROM` fragments, so today their numbers agree. But brief item 4 asked for one server function that every read uses, and that is not what the PR has. `tally()` is also a walk, not a keyed read: `count(*)` over every live claim of the Brain, through `claim_brain (brain_id, state)`. It grows with the data. `docs/contracts/api.md:71` says the claims and gaps of a `BrainCard` "are read from `tally_sum` (`facts:live`, `gaps:live`), never counted on load". The kept keys `area:<code>` and `group:<type>:facts` exist for areas and groups (`data.md:294`). The review (`data/review.ts:64`) and the reports (`data/reports.ts:373`) read `tally_sum`. Its `facts:live` counts gap claims too (`0021_counts.sql:91`). So the review's "bilgi" and the bar's "bilgi" still differ by the number of live gap claims, which is S3 again.
   - What should happen: bilgi = `facts:live − gaps:live` for a Brain, and the matching kept keys for an area and a group, read once from `tally_sum`. boşluk = the holes query, which is bounded by the number of questions and keyed by `claim_question`. `claimCounts`, `sectionCounts`, the Map totals, the picker and Gruplar all call that one function.
   - Smallest fix: build `tally()` on `tally_sum` and route `claimCounts` and `sectionCounts` through it. If gap claims must also leave `area:<code>` and `group:*:facts`, that is a change to migration 0021's keys, so take it to the coordinator. Name `review.ts:64` and `reports.ts:373` as call sites for their builders.

2. **must-fix. `BrainCard.gaps` changes meaning without a contract change.** `brains.ts:95-100`.
   - What happens: with a kind, `gaps` is now the number of open questions, the same as `holes`. Without a kind it is still the number of live gap claims. So the same field means two things, depending on how it was called. `api.md:34` says `gaps` "counts live claims of kind `gap`", and `claims` "counts live claims" (the PR now leaves gap claims out of it). The picker (`frame/Picker.tsx:228`) shows `gaps` as boşluk. Contract files change only through the coordinator (CLAUDE.md rule 2).
   - What should happen: one meaning per field, written in the contract.
   - Smallest fix: leave `gaps` as the contract defines it and make the picker read `holes` (or the tally). Or stop and ask the coordinator to change `api.md:34`. Either way, remove the `kind === undefined` fork.

3. **must-fix. Thing and group boşluk have two definitions, and the Brain total does not add up.** `brains.ts:65-72` against `apps/hq/src/map/place.ts:461-479, 633`.
   - What happens: `tally({things})` says a thing's boşluk is its live gap claims. Gruplar and the Map card (`BrainMapView.tsx:482-492`) show `thing.holes`, which `place.ts` makes by handing each open question to a thing. The Brain's boşluk counts only open questions, so a live gap claim about a thing (question_code null) counts for the thing and never for the Brain. The new test even pins this: the thing has 1, and the Brain total leaves that gap claim out. That is the "numbers disagree" of S3, moved down one level.
   - What should happen: boşluk is one thing at every level. Either open questions everywhere, or open questions plus open live gap claims everywhere. The latter is what `gaps_left` uses in `api.md:177`.
   - Smallest fix: choose the definition, apply it in `tally()` at every scope, and make Gruplar read the server's number, not `place.ts`.

4. **must-fix. Money still goes to every role on /api/live. Only the screen hides it.** `services/access/src/routes/api.ts:156` (`cost_usd: Number(row.cost_usd)`, with all token fields) and `packages/contracts/src/api.ts:182` (`cost_usd: z.number().nonnegative()`, not nullable).
   - What happens: `Live.tsx:15-16, 88-89` hides the column unless the role is founder or engineer. But the reply of `GET /api/live` carries each step's cost and tokens to every signed-in role, as before. `events.md` rule 7 says "money fields go only to the roles founder and engineer; any other role ... gets null". Rule 7 also lists where money shows (a task's trace and Analiz), and Geçmiş is not on that list.
   - What should happen: the service sends no cost to a role that may not see money, and the screen shows cost only where the contract allows it.
   - Smallest fix: in the live route, send `cost_usd: seesMoney(role) ? n : null`, which needs `liveStep.cost_usd` to become nullable: a contract change, so report it to the coordinator. In the meantime the PR should say that this is open, not imply that it is done. Also confirm with the controller that Geçmiş may show cost at all.

5. **should-fix. Steps on a file or question still do not name it.** `apps/hq/src/shell/stepLine.ts:135-138`.
   - What happens: `record:<id>`, `record:<id> to:<id>`, `claim:<id>` and the `question` target become "Dosya sıralandı", "Bilgi …" and "Soru …". The id is gone, but the line does not name the file or the question as brief item 1 asks ("Fatura 1 okundu").
   - What should happen: the line carries the file's name.
   - Smallest fix: in `services/access/src/data/live.ts` (this PR owns it), join the record behind a `record:<id>` target (keyed, with `brain_id`) and send its name, which `stepLine` then shows.

6. **should-fix. Sorunlar says a failed step was done.** `apps/hq/src/shell/Deck.tsx:60` with `stepLine(step, false)`. The test (`zones.test.tsx:238`) now pins "Okuyucukayit.pdf indirildi · Örnek Şirketolmadı" and "ornek.example.com kontrol edildi … engellendi".
   - What happens: "indirildi" says the file was fetched, and "olmadı" beside it says it was not.
   - What should happen: the line says what was tried, then why it failed.
   - Smallest fix: when `withState` is false, use a noun form ("kayit.pdf indirme", "kontrol") or drop the verb, and keep the state word as the only verdict.

7. **should-fix. The M8 line is not said plainly.** `apps/hq/src/shell/Strip.tsx:76-88`.
   - What happens: a seen failure leaves after 8 s, which is good. But while it stands, the reporter's failure still reads "Raporcu Yapılamadı" with no reason, although the step carries `reason` (REASON_CODES).
   - What should happen: the line says what failed and why, as the audit suggests ("Özet yazılamadı (dosyada henüz bilgi yoktu)").
   - Smallest fix: in the strip's Line, add the reason word that Deck's `problemWord` already makes.

8. **should-fix. Raw text can still print.** `stepLine.ts:145-147`.
   - What happens: any target that is not a single lowercase code and does not hit the short `ENGLISH` list is printed as it is. Two-word engine codes such as "web search" or "cap reached" pass through. The test only walks the shapes listed in the test itself. Brief item 1 says a detail with no mapping shows the step's name alone.
   - What should happen: a target is printed only when its shape is known to be a name.
   - Smallest fix: print a target only when it is a known name shape (a file with an extension, a host, a `found` query, or a name the server sent from item 5), and otherwise return `NONE`. Keep the walk over every literal target the services write.

9. **should-fix. Geçmiş renders all 200 steps.** `apps/hq/src/places/Live.tsx:61-76`, with `KEEP = 200` in `shell/liveFeed.tsx:17`.
   - What happens: brief item 7 says "long lists stay virtual". The page renders every kept step as an `<li>` and rebuilds the day groups every second while the feed polls.
   - What should happen: only the rows in view are rendered.
   - Smallest fix: a windowed list over fixed 36 px rows (the row height is already `h-9`), with the day heads as rows, or one `useMemo` per feed change and a cap stated in the brief.

10. **should-fix. Other readers keep the old hole and bilgi rules, and the call sites are not named.** `services/access/src/data/guest.ts:131-140` (the share-link Map counts gap claims as bilgi, and a gap claim closes a hole), `data/sheets.ts:233` (open questions of a thing), and `data/rounds.ts:169, 413` (the questions a round picks, and `gaps_left`).
   - What happens: after this PR, the Map behind a share link and the HQ Map show different bilgi and boşluk for the same Brain. A question with a "missing answer" note now shows as boşluk, but no round will pick it, because rounds still count the note as an answer. That may be the intent, but it is not said anywhere.
   - What should happen: one rule on every screen, and the builders of these files told what to change.
   - Smallest fix: export the predicate (`LIVE_FACT` and `HOLES_FROM`, or `tally`) and list these call sites in the PR report for their owners. Decide, and write in the code, whether rounds should re-ask a question that has a missing-answer note.

11. **should-fix. The holes are counted twice for every Brain.** `brains.ts:97-104`.
   - What happens: with a kind, `claimCounts` runs the `HOLES_FROM` subquery twice in one statement, once as `gaps` and once as `holes`. Beyinler does this for every Brain in a loop (`brainCards`).
   - What should happen: the holes are counted once.
   - Smallest fix: count the holes once and set `gaps` from that value, or resolve item 2 so that only one field remains.

## Tests changed

All the changes below are honest; none was loosened to make code pass:
- `counts.test.tsx`: adds the "tüm Beyinlerde" suffix.
- `review.test.tsx`: the S10 sentence.
- `turkish.test.tsx`: waits for the day head instead of the table.
- `zones.test.tsx` and `strip.test.tsx`: the new lines and "14:00". Note that `zones.test.tsx` now pins the contradictory line of item 6.
- `live.test.tsx`: the table assertions are replaced by row assertions, and a test was added for the role that may not see money.

Weak spot: `counts-one.test.ts` asserts `tally()` against itself and the current endpoints. It does not test the review's `tally_sum` read, the share-link Map, or Gruplar's `thing.holes`. That is why items 1 and 3 pass the test.

do not merge: the one count is not wired in, it counts on load against the contract, and it disagrees with `tally_sum`; `BrainCard.gaps` changes meaning without a contract change; and costs still reach every role on /api/live.
