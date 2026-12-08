# Review of PR 206, `t/W5C-rounds` (W5C, the rounds and "Bir tur daha")

Read against `/mnt/project-files/hq-build/briefs/W5.md` (Part C, the top sections, the rules, Seams, Do not), the PR body and the diff `origin/main...origin/t/W5C-rounds` (5 files). Nothing was run.

What holds: no money in the round lines (`cost_usd` is never read in `Rounds.tsx`; the test checks for no "$"); the state words, counts in `tr-TR`, "Sunum" only with `make_deck`; three lines, then "Tümü (n)", then "Son 20 tur gösterilir."; with a round open no fields and no main button; "Bir tur daha" takes the newest round's depth and Sunum (Sunum dropped for Hafif), with an empty note and no rows (the form mounts fresh on each open), the address from the card (W5B's code); a depth that does not fit the month stays disabled, and the every-render effect moves a seeded Derin to the first depth that fits; a double press is held by W5B's `sending` ref; the 10 s polling is a `refetchInterval` function, not in a hidden tab (`refetchIntervalInBackground` is false by default), and stops on unmount because the observer goes. Its test counts the calls over 60 s after `done`.

1. **must-fix**: `apps/hq/src/research/StartWindow.tsx:204-210`, with `:72-79` and `:255`. **"Bir tur zaten sürüyor." can never show, and a second start in another tab or on a slow line is reported as a new round.**
   - **What happens.** The check compares the 202's `task_id` with `asked`, the list as it stood when the press began, and only with rounds that list marks open. If that list holds an open round, `running` is true and the form and its button are not drawn (`:255`), so no press can reach the check. If the list holds no open round, the answered id is not in it either.
   - **Two tabs.** Tab A opens "Bir tur daha". Tab B starts a round. Tab A presses within 30 s, while its cached list (`staleTime` 30 s) still shows only finished rounds. W5A answers tab B's `task_id` and drops tab A's note and card rows. Tab A says "Araştırma başladı: …" and closes the window.
   - **Slow line.** On a first open with no cache, `asked` is `undefined`. The whole form and BAŞLAT are drawn while the read is on its way. A press then gets the same wrong answer.
   - **No test.** The brief asks for "a `202` naming a listed open round shows 'Bir tur zaten sürüyor.'", and there is none. The builder says so.
   - **What should happen.** A press that only reaches the open round says "Bir tur zaten sürüyor." and keeps the window open. It never says "Araştırma başladı".
   - **Smallest fix, in three parts.** (a) In this-Brain mode, draw the main button only once the rounds have been read since the window opened. Use the query's `isFetchedAfterMount`, or `dataUpdatedAt` against the time the window opened. Until then, show the cap line without the button. (b) At the answer, compare `task_id` with the newest list, `queries.getQueryData(roundsQuery(slug).queryKey)`, which the Brain page's 10 s poll keeps fresh, instead of the `asked` from the press's closure. Match any listed id: W5A only answers open ones. (c) Add the test: the list answers `[]` first and a running round with id X once the press is sent, and `POST research` answers `202 { task_id: X }`. The test expects the sentence and the window still open.
   - **For the lead.** Telling "your round" from "the open round" reliably needs W5A's `open: true` in the 202 reply. That is a contract change, so it is for the coordinator. Until then, (a) and (b) make the gap a few hundred milliseconds wide.

2. **should-fix**: `StartWindow.tsx:520-523`. The poll does not stop on an error. With `retry: false`, a failed read keeps the last data. If that data held an open round, `refetchInterval` keeps answering 10 000 and asks every 10 s for as long as the error lasts, whether offline or the server is failing. The brief says the poll runs only while a round is open, and the lead asked that it stop on an error. Smallest fix: `refetchInterval: (q) => q.state.status !== "error" && q.state.data?.rounds.some(isOpen) ? 10_000 : false`. `refetchOnReconnect` brings it back when the line returns. Add one fake-timer test: an open round, then a 500 answer, then no more calls over 60 s.

3. **should-fix**: `StartWindow.tsx:80-87`. The depth and Sunum are seeded once, from the first `newest` seen, and that may be the stale cached list. With `refetchOnMount: "always"` the fresh list can arrive a moment later with a different newest round, and the seed is not taken again. Without a cache, a person who picks a depth before the list comes has the choice overwritten. Smallest fix: seed only from data read after mount (the same flag as 1a), and do not seed once the person has touched the depth. Tests to add: a seeded Derin with a month that has room only for Standart lands on Standart with Derin disabled and "Bu ay yer yok". And "Bir tur daha" sends no `note` and no rows, with the address from the card left out of `card`. The brief's point "a depth with no room is not pressable" has no W5C test.

4. **should-fix**: `apps/hq/src/research/Rounds.tsx:41,58-66` (the owner's "clean, not crowded"). "Tümü" goes one way. Once pressed, 20 rounds of two rows each, 40 lines, stand above the address, depth, note, card rows, Sunum, cap line and button, inside a 560 px dialog that scrolls. The form and its one action leave the screen at 1536x730, and nothing folds the list back. Even before the press, "Bir tur daha" stacks the head, three two-row rounds, "Tümü", the note line and six field blocks. Smallest fix: give the open list its own bounded height (`max-h` of about five lines and `overflow-y-auto`) so the form stays where it was. Or let the same button fold it back. Consider showing the newest round alone by default.

5. **should-fix**: the labels in `research/` that should follow PR 208 (sentence case; PR 208 left `research/` out of its capitals check, `look.test.ts`: `caps.filter((at) => !/^research[/\\]/.test(at))`). In `apps/hq/src/research/words.ts` on this branch:
   - `:26` `openNew` "YENİ ARAŞTIRMA" → "Yeni araştırma"
   - `:27` `openBrain` "ARAŞTIR" → "Araştır"
   - `:28` `headNew` "YENİ ARAŞTIRMA" → "Yeni araştırma"
   - `:29` `headBrain` "ARAŞTIRMA · …" → "Araştırma · …"
   - `:31` `name` "ŞİRKETİN ADI" → "Şirketin adı"
   - `:32` `address` "WEB ADRESİ (İSTEĞE BAĞLI)" → "Web adresi (isteğe bağlı)"
   - `:34` `depth` "DERİNLİK" → "Derinlik"
   - `:37` `note` "TALİMAT (İSTEĞE BAĞLI)" → "Talimat (isteğe bağlı)"
   - `:39` `fields` "KART ALANLARI (İSTEĞE BAĞLI)" → "Kart alanları (isteğe bağlı)"
   - `:47` `start` "BAŞLAT" → "Başlat"
   - `:57` `headAgain` "BİR TUR DAHA · …" → "Bir tur daha · …"
   - `:58` `again` "BİR TUR DAHA" → "Bir tur daha"
   - `:62` `rounds` "SON TURLAR" → "Son turlar"

   Their assertions in `research/start.test.tsx` (for example `:62`, `:76-77`, `:223-227`, `:240`, `:257`) and `research/rounds.test.tsx` move with them. Then drop the `research/` exclusion from 208's capitals check. Whichever of 206 and 208 merges second does this. The brief's capitals were written before esad's word of 7 Dec. These are its own strings, so this is the lead's call, not a fault of this builder.

6. **On the Brain's page (asked).** No `Brain.tsx`, `Brains.tsx` or `router.tsx` change was needed. `BrainResearch` is the ARAŞTIR button, mounted in `Brain.tsx`'s `end` slot. It carries the mark while the newest round is open, polls only then, and reads once on each open of the window. That covers the section's two sentences, and its test is in `rounds.test.tsx`. What is not on screen follows W5B's placement: ARAŞTIR, so also its mark and the poll, is absent while the Map has not loaded or cannot load (EKLE has a fallback button at `Brain.tsx:129-138` for that state; ARAŞTIR has none) and in the Onlar view. So a running round shows nothing on a Brain page whose Map is unready. Not a W5C fault. It is worth a line to the lead if "ARAŞTIR blinks while the round runs" (Done means) should hold there too.

7. **The `look.test.ts` changes (asked): honest.**
   - **The `Alive` allowlist** gains `research/Rounds.tsx` and `research/StartWindow.tsx`. The brief requires `Alive` with `live-blink` in both places (the round line and ARAŞTIR). It is still an exact list, so a new user still fails. The test name says why.
   - **The scrim pin** moved from `StartWindow.tsx:413` to `:453`. Line 453 on the branch is the same `Dialog.Backdrop … bg-night/60`, pushed down by the inserted lines. It is the same single allowed use, not a widening.

No other existing test was changed. No contract file, migration, money wrapper or model call is touched. No English on screen, no real names (Örnek only), no new yellow beyond the live mark.

Closing: merge after fixes.
