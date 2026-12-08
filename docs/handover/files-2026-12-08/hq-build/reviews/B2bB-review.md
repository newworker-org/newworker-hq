# Review of B2bB, the review screen and the preflight

Reviewed 6 Dec 2026: commit db30a88 in `/home/user/wt/B2bB` (branch `t/B2bB-review-screen`), against the brief `briefs/B2b.md` Part B and the lead's rulings (`LISTS_IN_BODY = false`; the time and cost rates stay null). I changed no file.

Checks I ran in the worktree:
- `pnpm --filter @hq/app test`: 40 files, 612 tests passed.
- `pnpm typecheck`: passed.
- `pnpm lint`: no errors. The two warnings in `upload/queue.ts` (911, 926) are in lines this job did not write.

**Count: 0 must fix, 10 should fix, 9 notes.**

Nothing shows a summary, fact, title or file above the asker's level or from another Brain. Every read uses the slug from the address, and the service does the level work (B2bA's `readBatch`). No file is sent before "Yüklemeyi başlat", and nothing is sent after "Vazgeç" or for a file taken out. One race can lose a second pick (finding 2). The rest are counts that mislead, two bounds the brief sets, and a few screen-reader and wording faults.

---

## Should fix

### 1. The review link after a start can point at a drop that was never made
`apps/hq/src/upload/useUpload.ts:74`, `apps/hq/src/upload/EklePanel.tsx:220`.

`lastBatch` is the batch id of the last line. `start()` calls `POST batches` only when `toSend` is not empty (`queue.ts:545`).

Case: drop the same folder again. Every file is "zaten Beyinde", the person presses start, no batch is made, and the panel still shows "Bu yükleme Beyne ne kattı". The link opens "Bu yükleme bulunamadı." The same happens:
- when every file is refused on the screen;
- while `makeBatch` is still out, or after it failed.

Smallest fix: the store keeps the id of the last batch whose `makeBatch` resolved, by slug. Show the link only for that id. With no such batch, show the last 5 drops.

### 2. A second pick can be lost when the first pick's hashing ends while the second is still opening
`apps/hq/src/upload/queue.ts:429`, with `:296`, `:301` and `:469`.

How it happens:
1. Pick A (many files) starts hashing.
2. Pick B, a ZIP, is dropped while A is still hashing. `plan()` sets the step to "opening" and awaits `expand`.
3. A's `planLoop` finishes and sets the step to "ready" without asking whether a `plan()` is still opening. "Yüklemeyi başlat" turns on with A's counts only.
4. If the person presses it, `start()` passes its check (`step === "opening"` is false), sends A and deletes the plan.
5. B's `expand` returns, finds no plan (`if (!current) return; // cancelled...`), and B's files vanish. No line and no word says so.

The window is short, but the file is lost silently. Smallest fix: keep a count of `plan()` calls still opening, by slug. `planLoop` sets "ready" only when that count is 0, and `start()` refuses while it is above 0. Also: a `plan()` that finds its plan gone treats it as cancelled only when `cancel()` (not `start()`) removed it.

### 3. The preflight's file list draws more than 50 lines
`apps/hq/src/upload/Preflight.tsx:50` and `:76`. The test asserts the fault: `upload.test.tsx:902` expects 100 lines.

The brief's bound is "a list on screen never draws more than 50 lines". "Daha fazla" adds 50 each time, so a pick of 50,000 files can draw 50,000 rows after enough presses. Each row has a button.

Smallest fix: page it. Show 50 at a time from an offset, with "Önceki 50" and "Sonraki 50" (or keep "Daha fazla" but drop the first 50). Change the test to expect 50 after the press.

### 4. The page estimate for text files counts files, not pages, so it inflates by orders of magnitude
`config/preflight.yaml:60` (`text: 450`), and the same numbers in `rates.ts:53`.

The rate was measured on P0's generator, which gives every small text file one page (`ornek_archive/plan.py:76`, `est_pages: int = 1`). So "5,868 bytes over 14 pages" is about 14 files, not a byte rate. Spread over size it gives nonsense:
- a 1 MB CSV is "yaklaşık 2.330 sayfa";
- shot 8 says "78,4 MB: 1.150 okunacak (yaklaşık 183.415 sayfa)" for 1,150 small files;
- the reader (`reader/core.py:97`) counts pages only for a PDF.

That figure is sent as `pages` in `POST batches` and will scale P1's time and money lines. The docx, pptx and xlsx rates come from 2 to 7 files with the same default, so they share the doubt.

Smallest fix: for kinds with no page tree (text, xlsx), count one page a file, as the generator and the reader do, until P1 measures a rate. Say so in the file. Keep the byte rate only for a PDF with a hidden page tree.

### 5. Files the preflight holds back leave no trace on the review page
`apps/hq/src/upload/queue.ts:494` and `preflight.ts` `verdictOf`.

Before this job, a file under `exam/` was sent, refused by the service (`never_load`) and counted as `upload:refused:never_load`. That count feeds Okunamayan. Now "unsupported" and "never" files are never sent, so nothing counts them.

Case: the preflight says "6 desteklenmeyen, 2 yasak klasörde". Later the review says Okunamayan 0, and Dosyalar does not list them. In esad's flow (drop, leave, come back) the person never learns that 8 files did not go in.

The brief says the preflight's verdicts are "the screen's estimate. The service still refuses for real, and its answer wins." Here the screen's guess wins with no appeal:
- an Illustrator `.ai` file is usually a PDF and the reader would read it;
- `.pages`, `.key` and `.numbers` are ZIPs.

Smallest fix: send files marked "unsupported" as before, so the service decides and counts them. Keep never-load and too-large files local (never sending an exam file is better). Add one line to the review's counts, or to the Ekle panel, naming how many the preflight held back.

Related, for the lead (needs the contract, not this job): the preflight's "52 zaten Beyinde" also never reaches the review. `upload:seen` (Tekrar) is written only for a file the service catches at upload, and a file caught by `files/seen` is never sent. That was already true in F1. B2b now puts the two numbers on two screens, side by side.

### 6. "Bekleyen'de N bilgi daha var" mixes this drop's count with Brain-wide lines, and the link can land on the wrong filter
`apps/hq/src/review/Waiting.tsx:98` and `:191`.

N is the batch's `facts:proposed`, which is this drop's own count (`data.md`, the batch keys). But:

1. The shown lines it subtracts are the Brain's items made after `made_at`. Lines from another drop made in the same hours are subtracted from this drop's count. The group's `open` count is per group, not per drop.
2. The line names a place, Bekleyen, that holds the Brain's whole queue. Bekleyen shows a different and larger number, not "N more".
3. `tur=clash` is set when any shown line is a clash. Case: 3 clashes and 40 "Düşük güven" items. The page shows 3 clashes and 7 others, and the line says "Bekleyen'de 33 bilgi daha var". The link opens Bekleyen filtered to clashes, where none of those 33 are.

Smallest fix:
- Word it as the drop's own number: "Bu yüklemeden N bilgi daha onay bekliyor." with a link "Bekleyen'de aç".
- Set `tur=clash` only when a clash is left past the cut (in the ranked rows after the tenth), not when one is shown.
- Say in the job's report that the subtraction is an estimate (wording need 3).

### 7. Seni bekleyen is not read again while the drop runs
`apps/hq/src/review/Waiting.tsx:31`.

The batch read is polled every 3 s, but the two queue reads are read once. `staleTime` is 30 s and `refetchOnWindowFocus` is false, so only a decision on this page reads them again.

Case: open the review in the first minute (shot 7). It says "Seni bekleyen bir şey yok.". Ten minutes later the counts above it say Çelişki 50, and the list still says nothing waits. The page "opens while the upload still runs" (esad's ruling 4), so this is the state most people see.

Smallest fix: read the two queue lists again when `facts:proposed` or `change:clash` of the counts changes. That is at most 2 reads for each change, not for each poll. Bound it, for example to once every 30 s.

### 8. A finished drop can blink yellow "Şimdiye kadar" for ever
`apps/hq/src/review/Review.tsx:90`.

`running` is true when the drop is settled and the newest edition is not frozen. R4 gives up on the last edition after three failures. From then on:
- the page shows the yellow live mark and "Şimdiye kadar" on a drop that is at rest for good;
- it polls every 30 s while it is open.

`design/README.md`: yellow "never on a finished thing". The other way round, with the drop settled and no edition yet, the head says "Bitti" and can later flip back to "Şimdiye kadar" when a running edition is written.

Smallest fix: draw the live mark only while `!settled`. When settled without a frozen edition, show neither "Bitti" nor the mark: show "Son özet 14:32" (or nothing). Stop polling after, say, an hour settled without a freeze. The same stop serves a person below the report's level, whose `summary` is always null, so `refetchInterval` never returns false today.

### 9. The sentences cut off by "Devamı" can still be reached with Tab, unseen
`apps/hq/src/review/Understood.tsx:63`.

Each sentence with facts is a `<button>` inside a `line-clamp-3` paragraph. Sentences 4 and 5 are clipped, but they stay in the tab order. Focus moves onto text nobody can see, and a screen reader reads all five while the page says three. This fails WCAG 2.2 2.4.11, focus not obscured.

Smallest fix: while folded, give the buttons that fall past the third line `tabIndex={-1}` and `aria-hidden`. Simpler: draw only the lead and the first notable sentence until "Devamı" is pressed, and drop the clamp.

### 10. Dosyalar shows the document kind as an English code
`apps/hq/src/review/Files.tsx:97`.

`doc_kind` is printed raw: "offer", "contract", "report", "meeting_note" (shot 5 at 390x844). Rule 7 of the brief and `CLAUDE.md` both ask for plain Turkish.

Smallest fix: a map in `review/words.ts` from `DOC_KINDS` to Turkish words ("Teklif", "Sözleşme", "Rapor", "Toplantı notu", "Fatura", "Özgeçmiş", "Tablo", "E-posta", "Web sayfası", "Uzun belge", "Görüşme dökümü", "Yapılandırılmış veri", "Diğer"), pinned by a test against `DOC_KINDS`.

---

## Notes

11. **No answer after "Vazgeç" still asks `files/seen`.**
    - `queue.ts:419`: after `cancel()`, the loop leaves and still calls `ask()` with up to 999 hashes it had gathered.
    - It sends hashes only, no file and no batch, so it breaks nothing. But it is a call after the person said no.
    - Fix: in `ask()`, return when `plans[slug]` is gone or belongs to a newer plan.

12. **A resumed upload waits behind the preflight when the pick mixes resumed and new files.**
    - `queue.ts` `plan()` skips the preflight only when every file to read is a resume.
    - The brief says "A resumed parts upload skips the preflight". Here it waits for the person's start.
    - Better: start the resumed files at once and plan the rest.

13. **A 403 reads as a failed read with a retry.**
    - In `Review.tsx:74`, `not_allowed` shows "Bu yükleme okunamadı." with "Yeniden dene", which can never succeed.
    - Show "Bu yüklemeyi görme iznin yok." with no retry, as other pages word it.

14. **When the two queue reads fail, the heading says "Seni bekleyen: 0"** (`Waiting.tsx`). That is a count the page does not know. Use the heading without a number.

15. **The tabs Özet and Dosyalar are drawn as an ARIA tablist but do not act like one.**
    - They have no `aria-controls` and no `role="tabpanel"`, and the arrow keys do nothing.
    - Either finish the pattern, or drop the roles and use two buttons with `aria-pressed` (as the filters do).

16. **The preflight's "Hazırlanıyor: 412 / 1.240 dosya" sits in `role="status"`** and changes every 25 files, so a screen reader speaks it again and again. Announce only the start and the "ready" sentence.

17. **Costs beyond the brief's bounds, allowed by its wording.**
    - Each decision invalidates `["brains", slug]`, which reads Added's whole Map (`mapQuery`) again, only for the area names.
    - Tally and folders are worked out over every file on each update (every 25 hashes). At 50,000 files that is about 2,000 passes of 50,000.
    - Neither is a fault today. Both are worth a look in P1.

18. **Head details.**
    - The head shows the drop's date without its time, and "Bitti" shows the drop's date, not the date of the last edition.
    - `settledAt` is not reset when the address moves to another drop (from one review to another). Key the page on the batch id.

19. **Files outside the brief's list.**
    - `places/Brain.tsx`: the drop on the Map now calls `plan`. This is needed.
    - `upload/hash-core.ts`, `hash.worker.ts`, `hashing.ts` and `sha256.ts`: the PDF counter rides along with the hash. The hash itself is unchanged, and `hashSource` keeps its old shape for retry.
    - F1's tests renamed `.bin` fixtures to `.dat`, because `.bin` is now held back as unsupported. That is a real change in behaviour (see 5), not only in the test.

---

## What I checked and found sound

- **No leak across levels or Brains.**
  - Every read takes the slug from the address: batch, queue (`brain=slug`), clash groups, claims, files, map and batches.
  - The side panel opens with that slug. The summary's level is the service's (`readBatch` hides it above the asker's level).
  - The review shows no file names but the drop's own on Dosyalar.
  - Biz / Onlar is a view of the Map, not a level, and the page does not need it.
- **The send flow.**
  - Nothing is sent and no batch is made before start; the tests watch `fetch`.
  - "Vazgeç" drops the plan and its runtimes.
  - A file taken out is never sent: `start()` skips `out`.
  - A double press of start sends once, because the plan is deleted synchronously.
  - The hint is cut to 200 and goes only into `POST batches`.
  - `start()` builds the same `Runtime` and `Item` as the old `add`: a seen file has no runtime, a resumed file keeps its `uploadId` and its old batch, and a failed hash becomes a failed line that "Tekrar dene" hashes again.
  - The parts, the resume, the 4-at-once pump and the polling are untouched.
  - `files/seen` goes in calls of at most 1,000.
- **The hash.** The worker hashes one file at a time. The PDF counter reads the same pieces with a 64-byte carry and holds nothing. The hash is unchanged.
- **The review's polling.**
  - It reads every 3 s while running and every 30 s after 10 minutes at rest. It never reads after the freeze.
  - It never reads in a hidden tab (TanStack's default).
  - It never starts a second read while one is out (the query dedupes; tested).
- **Reads on page load.** 1 batch read, then 2 queue reads of 50 and at most 10 group reads. A fact is read only when its line or sentence opens. Spot checks are read only when the line opens. Dosyalar reads 50 a page by `after`, with no line twice.
- **Counts and ranking.**
  - The eleven counts are in the contract's order, and Okunamayan is the sum (tested).
  - The rank of R7 and the five fixed titles are pinned to `work/sorter-rules.ts`.
  - `change_set` items and items older than the drop are left out.
  - The updates section hides while `changed` is empty, as the lead ruled.
  - The time and share lines are absent while their rates are null, and `rates.ts` is pinned to the yaml with both still null.
  - `never.ts` is pinned to `exam-folders.yaml` and the service's cases.
- **The look.**
  - Only token classes; no radius, no shadow, no gradient.
  - The new use of `upload/Alive` on the review head fits `design/README.md` ("something is alive now"), apart from the case in finding 8.
  - The bars use the area's data colour from `map/colours.ts`.
  - Sample names start with "Örnek".
- **B8B's and B4B's files are untouched** (`waiting/`, `sheets/`, `shell/panel*`). Their components are used as they are.
- **Shots.** I looked at all 14 at 390x844 and at several desk sizes. Nothing is cut off, and the head and "Ne anladı" stay while the rest scrolls. The two faults the shots show are the English kinds (finding 10) and the inflated page count (finding 4).

## What I could not check

- The app running against a real access service and database: no shots of my own, no real 10,000-bilgi load time, and no hidden-tab behaviour in a browser.
- Whether `GET /api/month` answers a role without money. If it refuses, the share line could never show for those roles once a rate is set.
- The PDF counter on real PDFs with object streams. It falls back to the byte rate, which is fine. I checked only the test fixtures.
- B2bA's side: the editions, `report_claim` and the level of a report are outside this review.
