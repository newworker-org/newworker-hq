# W5B review: the start window (PR 201, t/W5B-start-window at a78bf02)

Read: the brief (Part W5B), the PR body, the diff against origin/main (12 files). Nothing run. PC sizes only.

Checked and sound: two fast presses send one request (the ref is set before the first await, both for the new company's `POST /brains` and for `POST research`); a new company whose round is refused stays in this-Brain mode and the next press sends only `POST research` (tested); the 429 sentence is shown by code; the Sunum tick is disabled with Hafif, unticked when Hafif is chosen or forced, and `make_deck` is only sent when `depth !== "light"`; the instructions are only a textarea value and the `note` (data, never drawn as markup); no English, slug or id on screen; no yellow; the caps are pinned to `config/budgets.yaml` by a test. The two changed existing tests are honest: `map/view.test.tsx` adds ARAŞTIR to the row of tools in its place; `look.test.ts` adds one listed scrim line, the same backdrop as `NewBrain`.

1. **must-fix**. `apps/hq/src/research/StartWindow.tsx`, `submit` (`if (noCap || nothingFits) return;`) and the BAŞLAT button. When the month's room is under 3 $, all three depths are disabled but BAŞLAT is drawn, looks pressable (only `aria-disabled`, no visual change) and a press does nothing and says nothing. That is the "control that does nothing" the brief forbids, and the month's refusal is not shown plainly. Should: with `nothingFits`, say "Aylık sınır doldu; bu tur şimdi başlatılamaz." on the line above BAŞLAT and not draw BAŞLAT (as with `cap_usd` null). Smallest fix: in the cap block, `nothingFits ? <p>{words.refused.budget_reached}</p> : <button…>`; one test with `spent_usd` 149, `cap_usd` 150.

2. **should-fix**. `StartWindow.tsx`, `Form` (`made` ref and `madeName` state) with `StartWindow`'s close. After a new company's Brain is made and its round refused, the window may be closed (the guard only holds while sending). The Form unmounts, `made` is lost; reopening YENİ ARAŞTIRMA is a blank new company, and typing the same name answers "Bu ad kullanılıyor." The person is left with a half-made Brain and no pointer to it. Should: closing a window that has made a Brain goes to `/brains/<slug>`, where ARAŞTIR starts the round. Smallest fix: `NewResearch`'s close navigates to the made slug when there is one (pass it up from `Form` through a callback or a ref held in `StartWindow`).

3. **should-fix**. `StartWindow.tsx`, `submit` with the prefilled address (`useEffect` that sets `known`). In this-Brain mode the address is filled from the card's `Web sitesi`; if that stored value does not pass `webAddress` (a port, a query, an IP, more than 300 characters, written by W4 or a person), every press stops on "Geçerli bir web adresi yazın." under a field the person never typed, and no round can start until they clear it. Should: an untouched address equal to `known` is neither checked nor sent. Smallest fix: `const where = !touched.current && address === known ? known : webAddress(address)` and keep the existing `where !== known` skip.

4. **should-fix**. `StartWindow.tsx`, `NewResearch` `onStarted`. The live note "Araştırma başladı: …" is set on the Beyinler page, which is left at once for `/brains/<slug>`, so a new company's start is never announced (the PR says so). Should: the Brain's page says it once. Smallest fix: navigate with a search or state flag (or a small shared store) that `BrainResearch` reads into its `Note live`.

5. **should-fix**. `StartWindow.tsx`, the depth `fieldset`: the legend "DERİNLİK" is `sr-only`. Every other section of the window carries its visible label; this one alone has none (esad, 7 Dec: organised sections). Smallest fix: draw the legend as the other labels (`lbl text-grey-6`, in the field's padding) above the three choices.

6. **should-fix**. `StartWindow.tsx`, the depth label: `{DEPTHS[d].questions} soru · en çok {DEPTHS[d].cap} $` is a sentence written in the component, not in `words.ts` (the brief: every sentence in one words file). Smallest fix: `words.depthLine(questions, cap)`.

7. **should-fix**. `apps/hq/src/research/start.test.tsx:360`. The at-scale test asserts `drawn < 450` ms, not the brief's 50 ms of script time; the press part is only logged. Should: measure only the confirmed check and the press (after the first draw) and assert under 50 ms, or report the printed numbers in the PR so the lead can judge.

8. **should-fix**. Screenshots (1) to (7) at 1536x730 and 1440x900 were not made (PR: "no screenshots"). esad judges by eye; the window's look at PC sizes is unchecked. Make them into `/mnt/project-files/hq-build/shots/W5/` with `LIST.txt` before merge.

9. **should-fix**. `start.test.tsx`, "pressed twice": the double click is only tested in this-Brain mode. Add the same for a new company: one `POST /api/brains` and one `POST research`.

merge after fixes
