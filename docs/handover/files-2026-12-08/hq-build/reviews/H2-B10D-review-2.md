# Second look at the fixes: H2 (PR 176) and B10D (PR 178)

Read 6 Dec 2026. H2: `git diff bb294db origin/t/H2-storage` (fix commits b64d252, 3941d02). B10D: `git diff 014a0fb origin/t/B10D-change-screens` (f2fc19f .. 5807a64). The merges of main were left out. Nothing was run.

## A. PR 176, `t/H2-storage`

**What holds up**

- **The lock key.** `roomFor` (`services/access/src/data/storage.ts` 20-28) runs `select pg_advisory_xact_lock(hashtextextended($1, 0))` with `storage:<brain id>` as a parameter. Nothing is joined into SQL. It is a 64-bit key in the bigint space, so it cannot meet the two-int lock of `0012_record_seen` (`(12, bucket)`). A clash with another text key (`tally_compact:`, `change:fix:`, conversation ids) is about 2^-64, and the only cost would be a wait.
- **Same transaction.** `keepFileWithin` and `keepFinishedWithin` (`data/index.ts` 478, 524) take the lock, read `tally_sum`, and add the record in one `work` transaction. That transaction is `read committed` (`tx.ts` 74), so the read after the lock sees what the last holder committed. The tally triggers are statement triggers that are not deferred (0027), so the bytes are in the tally when the holder commits.
- **Lock order.** Only `roomFor` takes the storage lock, and it is always the first lock of its transaction. After it come the upload row `for update`, the record-seen bucket lock and the tally inserts, and the tally inserts take no row locks (data.md 300). No transaction takes one of those first and the storage lock after it, so no cycle can form. The lock is held only for the database keep, a few statements.
- **No storage call under the lock.** A one-call `put` (api.ts 471) and a parts `finishParts` (api.ts 766) both run before the locked transaction opens.
- **A refusal before the join** aborts the parts (`abortParts`) and ends the row `aborted`. A finish asked again then gets `409 upload_closed` (api.ts 734), so it cannot slip through. A new `POST uploads` is checked again.
- **The Turkish ending is right.** I checked by hand: 0 sıfır `'ı`, 3 üç `'ü`, 4 dört `'ü`, 6 altı `'sı`, 9 dokuz `'u`, 10 on `'u`, 40 kırk `'ı`, 60 altmış `'ı`, 70 yetmiş `'i`, 100 yüz `'ü`. 2 `'si`, 7 `'si`, 20 yirmi `'si`, 50 elli `'si`, 30 otuz `'u`, 80 seksen `'i` and 90 doksan `'ı` are right too. The table in the test matches all 101 values.
- **Refused at full on the screen.** At level `full` (room 0), every new file that is not empty is refused before a batch or a byte is sent. Files the preflight already found as `seen` keep `seen`. A resumed upload goes to the server. All of this is tested (`storage.test.tsx`, "a Brain that is full").
- **The two sleeps are gone.** Both now wait for `isFetching() === 0`.

**Findings**

A1. **should-fix**: `services/access/src/data/index.ts` 524-540 (`keepFinishedWithin`). The room is checked before the upload's state. Take two finishes of one upload at the same moment (two tabs that resume it, or a retry while the first is still in flight), with the Brain near the limit. The first keeps the file. The second waits on the lock, then counts the first one's bytes, gets `full`, and answers `409 storage_full`. The screen then marks a file that was kept as "Depolama dolu: bu dosya eklenmedi." `abortUpload` is harmless here, because it touches only `sending` rows. **What should happen:** a finish whose upload is no longer `sending` goes on to `keepFinished`, which answers `closed`, and the route answers as the first finish did (`again`). **Smallest fix:** select `bytes, state` in that query, and call `roomFor` only when `state = 'sending'`.

A2. **should-fix**: `services/access/src/routes/api.ts` 758-763 and 786. A refusal after the join leaves the whole joined object under `brains/<brain>/up/<upload id>` (up to 2 GiB). `abortParts` on an upload that is already completed does nothing, and its error is swallowed. The row ends `aborted`, and `staleUploads` looks only at `sending` rows. So nothing will ever delete that object. It is rare, because it needs a race at the limit, but every case costs real storage. **Smallest fix:** add `remove(key)` to `platform.files` (node and worker) and call it in the branch at line 786 only. That key belongs to this one upload, so removing it is safe. Do not do the same for the one-call `raw/<sha256>` object left by the refusal at line 501 (at most 50 MiB): that key is shared by hash with a send of the same file at the same moment, so leave it and write it down as known.

A3. **should-fix (for the lead, contract)**: `docs/contracts/api.md` line 324 (the finish row) and line 396. Finish now answers `409 storage_full`, but the contract does not list that answer for finish. Line 396 still says "a drop may pass the allowance by what is in flight", which is no longer true for parts. The screen already handles the answer (`queue.ts` 903). **Smallest fix:** the coordinator adds `409 storage_full` to the finish row and rewords line 396.

A4. **should-fix**: `apps/hq/src/upload/queue.ts` 621-629. `roomLeft -= f.bytes` takes the room of every file sent, including files that will turn out `seen` on the server (a copy of the same file within the drop, or a hash the preflight did not have). So a later file that would fit can be refused on the screen with "Depolama dolu", while the server would have taken it. **Smallest fix:** refuse only when `f.bytes > room` (the room as read) and do not subtract. The server still refuses what really passes the allowance. Or subtract only once for each `sha256`.

Closing for A: **merge after fixes**. A1 and A2 are small, A3 is a contract note for the lead, and A4 is one line.

## B. PR 178, `t/B10D-change-screens`

**What holds up**

- **TellForm stops in every case.** One loop: it stops when the set is ready, at 20 minutes (`late`), when the task is `failed` or `stopped` (`ended`), and on unmount. While the panel is `inert` it reads nothing; only the timer keeps ticking. Once the set is found it reads only that set. A lost 202 reads the list once before showing the failure.
- **Memory with a 2 GB file.** The hash streams in the hash worker (`hashSource`). Each part is a lazy `Blob.slice`, sent as a Blob, so the file is never held whole. The part size comes from the server (`part_bytes`, 8 MiB).
- **The virtual list.** Fixed 64 px rows, done by arithmetic, with 6 rows of overscan. A row's facts are read only after the window has stood still for 150 ms, so a fling reads nothing. Pages of 200 are loaded by `next`.

**Findings**

B1. **must-fix**: `apps/hq/src/changes/bigUpload.ts` 19-56. It copies the parts road instead of using the one in `apps/hq/src/upload/queue.ts`, and it drops what makes that road survive a bad line:
   - No part is retried. One failed or timed-out part out of 256 throws, and the person sees "İşlem yapılamadı".
   - A second press starts over. It hashes 2 GB again, opens a new upload with a new batch, and sends from part 1. The old upload stays `sending` for 7 days.
   - Parts go one at a time, against `UPLOAD_PARTS_AT_ONCE = 4`, so a 2 GB file takes about four times as long on a good line.

   **What should happen:** a lost connection costs a wait, not the file, as in the Ekle panel. **Smallest fix:** wrap `sendPart` and `finishUpload` in the queue's `retrying` (move it to a shared helper). Keep `upload.id` in a ref in `FileActions`, so that a second press calls `getUpload` and sends only the parts that are not `done`. Send 4 at a time. The better fix is to let `createUploadStore` take `replaces` on an item and use it here. That also brings the saved entry in `localStorage` and the resume after a reload.

B2. **should-fix**: `apps/hq/src/changes/FileActions.tsx` 50-55 (`letGo`) with `bigUpload.ts`.
   - Vazgeç, or closing the panel, during a parts send does not stop it. The loop goes on in the background. A minute later the new version lands, and a `replace_file` set is written, after the person said Vazgeç.
   - Closing the page gives no `beforeunload` warning, which the Ekle queue gives (`queue.ts` 1249). The 2 GB that were sent are lost, and nothing on return says so.

   **Smallest fix:** pass a stop flag (an `AbortController`) into `replaceInParts`. Check it between parts, and on Vazgeç call `api.abortUpload`. Add a `beforeunload` listener while a parts send is busy.

B3. **should-fix**: `apps/hq/src/changes/TellForm.tsx` 149 and 111. The form takes the **newest** fix set that was not in the list before (the list is newest first). The first read is only immediate if the panel is open and the read works:
   - If the panel is closed right after "Öneri iste", line 141 skips every read while it is `inert`.
   - If the reads fail, the find is also put off.

   In both cases another person's fix set, made in the meantime, comes first in the list and is adopted as this person's. The no-answer path at line 111 does the same. The new test at line 448 covers only a set that appears after the form's own set was found. **Smallest fix:** take the **oldest** new fix set, `list.sets.filter((s) => s.kind === "fix" && !known.has(s.id)).at(-1)`, at both places. The form's own POST came before any read, so the oldest new set is its own, unless someone posted in the milliseconds between the snapshot and the POST. Add a test with the panel `inert` for one poll, then two new sets.

B4. **should-fix**: `apps/hq/src/changes/ChangeLines.tsx` 71-78 and 128-135 (reach).
   - The scrolling `ul` has no `tabIndex`, and no row holds anything focusable. In Safari, which does not make scroll boxes focusable, a keyboard user cannot scroll the list past the first rows.
   - `line-clamp-2` in a fixed 64 px row cuts a long Turkish fact after two lines, and nothing shows the whole fact. A long unbroken token (a file name or an address) is not broken (no `break-words`) and is cut at the side.
   - `aria-setsize` is the number of lines loaded (200, 400, …), not the set's `lines`, so a screen reader hears a wrong total.

   **Smallest fix:**
   - Add `tabIndex={0}` on the `ul` (it already has `aria-label`).
   - Add `break-words` on the two spans, and `title` with the full text, or make the row a press that opens the fact.
   - Pass the set's `lines` for `aria-setsize`.

   The 64 px itself is fine: two lines of `leading-snug` fit in 52 px of content.

Closing for B: **merge after fixes**. B1 must be fixed: a 2 GB new version should not be lost to one dropped part.
