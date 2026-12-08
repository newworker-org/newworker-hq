# SW3 review: PR 197, branch t/SW3-flows

Fresh reviewer, 7 Dec 2026. I read the diff against origin/main and the code around it, and ran nothing. Not reported, as already ruled: record titles in Git search, a card title made from the request's words, and a `claim_id` field (all wait on contract wording).

## Findings

1. **must-fix: S4 is fixed for a count the server never writes.** `apps/hq/src/review/counts.ts:16-31`, `review/seen.test.ts`.
   - What happens: the screen now moves `upload:refused:seen` and `upload:refused:duplicate` out of Okunamayan and into Tekrar. The server never writes `upload:refused:seen`. In `tally_upload_keys` (0022, line 269) a seen file is `upload:seen`, and that key already counted under Tekrar before this PR. Nothing in `services/access` ends an upload `refused` with reason `seen`. So the walk's "Tekrar 0, Okunamayan 1" on a drop with one duplicate is not reproduced, and this change does not fix it. The new test feeds in a made-up shape.
   - The fix is also screen only, and it disagrees with two other places:
     - api.md ("The kind `unread`") defines Okunamayan as the sum of every `upload:refused:<reason>`.
     - The server's `problems` filter (`data/uploads.ts:545`) still lists refused-as-duplicate lines. So the Okunamayan count and the Okunamayan list can differ.
     - `duplicate` is a web-address refusal, not a file the Brain had.
   - What should happen: find where the 1 under Okunamayan really comes from. Likely candidates: a record that the record service marks `skipped`, or one with `meta.reason` set, for a same-content file; or the tell path. Fix it at that cause, in `data/uploads.ts` and the tally if needed, and prove it with a db test that builds that drop.
   - Smallest fix: a db test that uploads a file twice and reads `GET batches/:id`. Fix whatever key it shows. If Okunamayan's definition has to change, list the contract wording you need. The "Zaten vardı" word in `Files.tsx` is right: the server sends `reason: "seen"` for a seen line.

2. **must-fix: a reopened drop can be someone else's, or one that stays open for days.** `apps/hq/src/upload/queue.ts:1465-1497`.
   - What happens:
     - `reopen` takes the Brain's newest batch, whoever made it. A colleague's running drop, or another tab's, opens in my Ekle panel as if it were mine. `made[slug]` then points "Bu yükleme Beyne ne kattı" at their drop.
     - A reload in the middle of sending leaves those uploads `sending` on the server until `staleUploads` ends them, which takes days. `settledOf` needs `upload:sending = 0`, so this dead drop is never settled. It reopens on every load and polls until the 3-minute stall.
     - Files of the drop that had not been posted yet have no line, and nothing says they never went.
     - The tests cover only "unsettled with every line" and "settled".
   - What should happen: reopen only a drop this browser made, and show lines that will never finish as stopped, not running.
   - Smallest fix:
     - Write the batch id to `localStorage` (keyed by slug) when `makeBatch` succeeds, and clear it when the drop settles or is cleared. `reopen` reads only that id.
     - When the drop has no `received`, `parsed` or `sorted` files left, treat it as settled for the panel, even with `upload:sending` above 0, and say that the rest did not go.
     - Add tests for: a drop of another person (no id stored), a drop stuck on `sending`, and a finished drop.

3. **should-fix: the target check in `startFix` ignores the asker's view.** `services/access/src/data/changes.ts:1085-1094`.
   - What happens: the check is inside the sealed `inBrain` transaction, so a fact of another Brain is never reached (tested). It checks only Brain and state. It does not check `sensitivity`, sections or a removed file.
   - Effect: a fact above the asker's level answers 202 and starts a paid Düzeltici run. `targetCandidate` then drops it in silence and the run fails `no_match`. A fact that does not exist answers 400, so 400 against 202 tells whether a hidden fact exists. Today everyone is level 4, but wave 5 changes that.
   - Smallest fix: read `fixView(brain.id)` in `startFix` and use the same `where` as `targetCandidate` (level, sections, record not removed). Add a test with a fact above the view.

4. **should-fix: typed and doubled markers.** `data/changes.ts:1061-1067`, `apps/hq/src/changes/TellForm.tsx:71`.
   - A typed instruction can forge a target. In the Değişiklikler panel (no `claimId`), someone can type `[bilgi:<id>]` as the first line, and it becomes the target with no sheet behind it. The rights are the same as the sheet's once item 3 is fixed, but a pasted text that happens to start that way is cut in silence.
   - A second marker (`[bilgi:A]\n[bilgi:B]\n…`) stays in the words: it is stored in the note and sent to the model as text. Harmless, but untested.
   - Smallest fix:
     - The form without `claimId` refuses a text that starts with `[bilgi:` and says so.
     - The service answers 400 when the words left over still start with a marker.
     - Add one test for each.
   - The marker itself does not reach the model or the stored note (the note holds `words`, and the model reads the note). Tested.

5. **should-fix: the fact's own failure sentence names the wrong cause.** `apps/hq/src/changes/ChangeCard.tsx:103-106`, `changes/words.ts` `TELL.fromFact`.
   - What happens: now that the target is always added, `no_match` on a request made from a fact means the fact left the asker's view, its file was removed, or its kind is not one the Düzeltici writes (`kinds.includes`, `work/duzeltici.ts:179`). "Doğrusunu daha açık yazın" blames the person's words.
   - The `fromFact` sentence is also lost when the same card is opened later from Değişiklikler.
   - Smallest fix: let the handler fail with a code of its own when the target is not reached (or log why), and word that code as "Bu bilgiye artık ulaşılamıyor."

6. **should-fix: the "still waiting" sentence is not what happens.** `changes/words.ts` `TELL.stillWaiting`.
   - What happens: approving the fix supersedes the proposed fact, puts the new one live and closes the fact's own Bekleyen item (`applyPage`, the `gone` branch).
   - The sentence says "Düzeltme onunla birlikte karara bağlanır", as if the two were decided together. They are not.
   - Smallest fix: "Bu bilgi henüz onay bekliyor. Düzeltmeyi onaylarsanız yerine yenisi geçer."

7. **should-fix: "opened from a file" filters on the screen, a page at a time.** `apps/hq/src/changes/ChangesList.tsx:20-36`.
   - What happens: the 50 newest sets are filtered on the screen. When the file's changes are older than that, the panel shows the heading "Bu dosyanın değişiklikleri" over an empty list and a "Daha eski" button.
   - Smallest fix: while the filtered list is empty and `hasNextPage`, fetch the next page by itself (up to a few pages), then say `noneForFile`.

8. **should-fix: edits outside the owned files.**
   - Outside the owned list: `shell/panel.tsx` (payload `recordId` and `name`), `shell/SidePanel.tsx` (passes `recordId`), `services/access/src/data/index.ts` (wires `targetCandidate`) and `look.test.ts` (a pinned line moved from 27 to 37 by the import reformat; honest).
   - All are small, additive and needed, but they need the controller's word.
   - `name` in the payload and `W.allChanges` are never used: drop them.

9. **should-fix: Git loads the whole Map to find things.** `apps/hq/src/shell/GitList.tsx:33-39`.
   - What happens: Git reads the whole Map of the Brain in scope (every thing) once two letters are typed, and searches it on the screen. It leaks nothing (the Map already gives these things), but a Brain with 100,000 things makes Git slow.
   - `data/search.ts` is untouched, so "keyed" is met only by the Map's own key.
   - Fine for v1 sizes. Note it in the PR, or move it to a server search when the record titles arrive.

## Tests the builder changed

- **`upload/upload.test.tsx`, six tests: honest.** Each adds one new file, `Örnek yeni.txt`. A drop of only seen files now stops at Kapat, so without a new file these tests could no longer press start. They still say the seen files are told and never posted. The counts move by exactly one: `uploads` 0→1, `files` 1→2, `items` 1000→1001 and 12→13, and the seen lines are still counted exactly. The storage_full test now finds its line by name. The test "a start with every file taken out … a drop of seen files is made" is unchanged, and the new preflight-view test covers the Kapat state.
- **`changes.test.tsx`, the test "Öneri hazırlanamadı": honest.** The `tasks/:id/steps` route answers 404, so the test now ends the wait through the set's own `failed` state and checks that `/steps` is never called. One case left the screen with the route: a task that failed while its set stayed `proposed` with 0 lines now waits until the time limit. `giveUp` should make that case rare.
- **`sheets.test.tsx`: honest.** "Düzelt" was renamed to "Elle düzelt" and nothing else changed.

Merge after fixes.
