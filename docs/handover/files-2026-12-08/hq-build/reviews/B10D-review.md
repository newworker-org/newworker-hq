# Review of B10D, the change screens (PR 178, branch `t/B10D-change-screens`)

Read against `B10.md` Part D, the contract, `design/README.md` and the diff from `origin/main` (b0d3e9a). Five shots opened (3, 4 at 1440x900, 8, 9, 10, 2): Turkish, tokens only, no radius, yellow only on Onay bekliyor and Düzeltici çalışıyor, nothing cut off or overlapping. Things that hold up: Onayla goes through B8B's hold and is sent once on a double press. Geri al is guarded by a ref, and its 409 shows its sentence. The card reads at most 20 facts (10 examples, two sides each). A card at rest reads no facts. Kaldır puts focus on Vazgeç first, so Enter never removes a file. Esc in the file actions lets go of the form first, then the list, and the global key handler respects `defaultPrevented`. Both changed tests are honest: `bekleyen.test.tsx` now checks the new branch (a card with Onayla and Reddet) instead of the old placeholder line, and `look.test.ts` gains one listed yellow line and a moved line number.

1. **must-fix**: `apps/hq/src/changes/TellForm.tsx` 86-93 (the `list` query, `mine`, `ready`). **What happens:**
   - The screen picks "its own" proposal again on every 2 s read. It takes the newest `fix` set that was not in the list before the call.
   - Two fixes per Brain may be prepared at once (`FIX_LIMITS.preparingMax: 2`), and up to 20 are allowed a day. So if another person sends "Düzelt: söyle" in the same Brain while this form waits (the Düzeltici takes minutes), the form switches to that person's set and shows it as this person's proposal. This happens even after its own card was already shown as ready.
   - The poll never stops. `enabled: waiting` does not depend on `ready` or `late`, so it keeps going after the card is shown and after the 20-minute "Öneri henüz gelmedi".
   - Closing the panel does not stop it either. `SidePanel` keeps rendering the current entry's `Body` while closed (only `inert`), so `FactSheet` and its `TellForm` stay mounted and read `changes?limit=50` every 2 s until the panel shows another entry or the page reloads.

   **What should happen:** find the set once, then keep it and stop reading the list. `POST changes` writes the set in the same piece of work as the 202 (`data/changes.ts` start), so the first read after the 202 already holds it. Then let `ChangeCard`, which already re-reads a moving set every 3 s, follow that id.

   **Smallest fix:** keep `mineId` in state. On the first list read after the 202, take the newest new `fix` set, store its id, and set `enabled: waiting && mineId === null`. Render `<ChangeCard id={mineId}>` from then on. That narrows the wrong pick to the few milliseconds between the snapshot and the POST. Nothing in the contract can close it fully, because `changeSetView` has no `made_by` or `task_id` (contract request 7). Add a test where a second, newer fix set appears in the list after the form's own set.

2. **should-fix**: `TellForm.tsx` 95-105 (the 20-minute guess). **What happens:** when the Düzeltici never answers (its task failed before writing `failed`, or it is stuck), the person sees "Düzeltici çalışıyor." for 20 minutes, then "Öneri henüz gelmedi". The screen holds the `task_id` from the 202 and does not use it. **What should happen:** `GET brains/:slug/tasks/:task_id/steps` (api.md line 64) gives the task's `state`. When the task is `failed` or `stopped` and the set is still Hazırlanıyor, the screen should say "Öneri hazırlanamadı." and stop. **Smallest fix:** keep `task_id` from the 202 and read that call, every 2 s, only until the set is found or the task has ended.

3. **should-fix**: `TellForm.tsx` 61-89 (a retry after a lost reply). **What happens:** if the 202 is lost (a timeout gives `no_answer`), the screen shows "Öneri istenemedi … yeniden deneyin", and the person sends again. The first set was already written. The second send writes a second set and runs the Düzeltici a second time, so two proposals land in Bekleyen. A third send gets `too_many_fixes`. **What should happen:** after `no_answer` or `offline` on the POST, read the list once and look for a new `fix` set that is Hazırlanıyor. If one is there, go to waiting with it. **Smallest fix:** in the `catch`, for those two codes, do that read before showing the failure.

4. **should-fix**: `apps/hq/src/changes/FileActions.tsx` 99 and 244, `words.ts` 384 (`tooBig`). **What happens:** Yeni sürüm refuses any file over 50 MB with "50 MB'den büyük dosyada Yeni sürüm henüz yok." The brief wrote that before contract request 6 was met. Main now has `upload.replaces` (G6). `POST uploads` accepts `replaces` (`routes/api.ts` 576-590), and the finish writes the set (`data/uploads.ts` 435-436). So the screen refuses something that works, and tells the person something that is no longer true. **What should happen:** send a large file in parts with `replaces`, through `api.startUpload`, `sendPart` and `finishUpload`, as the Ekle panel does. **Smallest fix:** if the parts road is not wired now, the lead should rule on it and the sentence should change. At least say it in the report as a known gap rather than "henüz yok".

5. **should-fix**: `FileActions.tsx` 108-133 (a retry of Yeni sürüm). **What happens:**
   - If the reply to a 50 MB upload is lost (120 s limit, `no_answer`), the screen says "İşlem yapılamadı. Yeniden deneyin.", even though the file may already be kept and its set written.
   - On the retry the file is `seen`, and the screen says "Bu dosya Beyinde zaten var; yeni sürüm olarak eklenmedi.", which is false.
   - Separately, the "was it kept as a new version" check reads only the newest 10 sets (`limit: 10`). With other sets written meanwhile, it can say `ordinary` wrongly.

   **Smallest fix:** on `seen` or `no_answer`, look for a `replace_file` set with `record_id === recordId` made after the press, using `limit: 50`, and say "okunuyor" if one is there.

6. **should-fix**: `apps/hq/src/changes/ChangeLines.tsx` 28-45 and 72-79 (the full list). **What happens:** the brief asks for a virtual list, but the full list is not one. Every loaded line is a DOM row with its own `IntersectionObserver` and two query hooks: up to 2,000 rows and 2,000 observers on a set at the limit. A row counts as "seen" the moment it crosses the view and stays seen. So a fast fling to the bottom reads both facts of every row flown past: up to 4,000 reads, not "a fact read only when its row is in view". **Smallest fix:** use one observer, or a virtual window over the fixed 64 px rows. Read a row only after it has stayed in view for about 150 ms. Add a test that scrolls past rows and checks they were not read.

7. **should-fix**: focus and Esc.
   - `TellForm.tsx` 141-146 with `FactSheet.tsx` (the `onCancel` that calls `setTelling(false)`): Esc while typing in the field closes the form at once and throws away up to 4,000 typed characters. Focus also falls to the page instead of returning to "Düzelt: söyle". The frame's order is that the first Esc leaves the text field (`keyboard.tsx` 78-81).
   - After "Öneri iste", the form unmounts, so focus is lost.
   - After a Kaldır, Taşı or Gönder that succeeds (`FileActions.tsx` 85-95), the pressed button unmounts and focus is lost there too.

   **Smallest fix:**
   - Let Esc in the textarea through to the global handler (only close on Esc from outside the field), or keep the typed text in `FactSheet`.
   - Return focus to the opener on cancel, as FixForm does for Düzelt.
   - Move focus to the status line (`tabIndex={-1}`) after a send.

8. **should-fix**: `apps/hq/src/changes/ChangeCard.tsx` 170-182 (Geri al). **What happens:** one press on Geri al, in a list of cards, starts undoing hundreds of lines, and an undo can never be taken again. There is no confirm, unlike Kaldır. This is a rare and dangerous action (design 5). The time limit itself is handled: the button vanishes past `undo_until` at render, and a press on a card left open past its last day shows "Geri alma süresi doldu." **Smallest fix:** a one-line confirm in place, as Kaldır has, with focus on Vazgeç, using the already written `W.undoNote` ("Geri alma bir kez yapılır."), which is unused today.

merge after fixes
