# Review of PR 187, `t/R2-reader-failed-task` (run 6, finding 2)

Read: the diff against `origin/main` (4 commits), `run.ts`, `fail.ts`, `reader.ts`, `sorter.ts`, `checker.ts`, `duzeltici.ts`, `reply.ts`, `model/index.ts`, `data/loop.ts` (`endLater`), `data/uploads.ts` (`settledOf`, problems filter), `apps/hq/src/upload/steps.ts`, `Deck.tsx`, `docs/contracts/intake.md` and `data.md`. Nothing was run.

## Findings

1. **must-fix. A `failed` record can never become `read`, and a named run fails it for a reason that can pass.**
   `services/access/src/data/reading.ts:64` moves a record only from `parsed` or `sorted`. `reader.ts:719` (`readerGiveUp`) and `run.ts:1218` together mean this: a named Reader run (`pnpm engine:read <record>`, the documented way back by hand) that meets a 429, 529 or timeout ends `endFailed`, then `giveUp` sets the record to `failed`. The lead's rule says that reason must not fail the work. After that, every later read that succeeds still leaves the record `failed` (`finish("read")` does nothing), and the file stays in the problems filter for good. A lasting failure also cannot be repaired by hand.
   Fix: (a) let `endReading(..., "read")` also move a record from `failed` when that record has passages (a parser `failed` has none, so the Reader returns early there anyway); (b) in `readerGiveUp`, do nothing when the failure can pass (`end.data` plus `tools.failure()`, or pass the `CallFailure` into the `GiveUp` hook).

2. **must-fix. Two classes in `fail.ts` drop whole drops for good.** `fail.ts:58-62` makes every 4xx other than 401, 403, 408 and 429 lasting.
   - The provider answers `400 invalid_request_error` with "credit balance is too low" when the account runs out. Every file in flight would end `failed`, and with finding 1 it could not be read again.
   - `404 not_found_error` (a model id wrong in `config/models.yaml`) is a config fix, the same as `no_route`.

   Fix: treat a 400 whose provider message names credit or billing as passing (`model_down`, or a cap-like wait), and treat 404 as passing (or as `other`, with a wait). Add a test for each.

3. **should-fix. A failure with no status is always passing, and is billed at its worst case on every try** (`fail.ts:37-40`, `model/index.ts:1004-1028`). A bug in our own client (a TypeError, or a body we cannot parse) is retried every hour for ever. A real outage charges the worst-case hold to the month cap on every wake. With thousands of tasks, the outage alone can reach the cap.
   Fix: give passing only to network codes (`ECONNRESET`, `ETIMEDOUT`, fetch `TypeError: fetch failed`, `AbortError`); anything else is lasting.

4. **should-fix. Back-off.** The count lives in the task's own notes (`model:wait`). That is good: it survives a restart, and the note is written once per wait, not once per tick.
   But: (a) it never gives up: one note and one call an hour, for ever; (b) there is no jitter, so tasks that failed in the same minute wake in the same minute (the loop's room limit stops a true stampede, but every one of them pays a probe call); (c) `endLater` (`data/loop.ts:174`) gives the take back only when `attempts = 1`, so a task whose lease ran out once keeps climbing toward its try limit on every wait.
   Fix: add ±20% jitter in `modelWaitSeconds`; after about 24 waits (a day), end `failed` with `model_down`; give the take back whenever the run ends in `waitForModel`.

5. **should-fix. Records already `parsed` in a live database stay `parsed` for ever.** Nothing moves them, so every old drop stays unsettled (`settledOf` counts `file:parsed`). `review.ts:229/238` now reads only `state = 'read'`.
   Fix: a one-off in `scripts/` (not a migration): set `read` where the record's Reader task is `done` and all its batches have an `ok` step, and leave the rest for `engine:read`. State this in the PR.

6. **should-fix. The Reader still ends `done` with the record `parsed`** when the record has no passages or is not found (`reader.ts:429-431`). That drop never settles.
   Fix: `finish(recordId, "read")` before the "no text" return.

7. **should-fix. Money is paid again on a retry.** Sorter (`sorter.ts:146-160`): if call 1 of a page answered and call 2 waits, the retry starts the page over and pays call 1 again. Düzeltici (`duzeltici.ts:91-105`): it starts over and pays the understand call and every judge call again. The Reader and the Checker do not pay twice (done batches are skipped and verdicts stand, which is right).
   Fix: keep the judged results per call in a step's `message`, as the Reader does, or accept and note the cost.

8. **should-fix. Not every worker follows the lead's rule.** On a lasting failure the Sorter still ends `done` and sends the facts to a person as low confidence (`sorter.ts:97`), so nothing shows in Sorunlar. The measurer, resort and search-prep swallow a single passing failure and end `done` with a fallback. The rule applies to them only after 3 errors in a row.
   Fix: return `failed` (Sorter) or `later.wait` when `tools.failure()` is set, the same way as the others.

9. **should-fix. Sorunlar does not name the file.** The end note of `endFailed` (`run.ts:1104`) has `target` null, so the line in Sorunlar does not say which file failed.
   Fix: pass `record:<id>` as the note's target.

10. **should-fix. Turkish words are missing for some codes.** `PROBLEM_WORDS` (`Deck.tsx:42`) has no words for `held_back` (too many personal values, lasting), `other` (no route or no price) or `cap`, so those lines show "olmadı". Add for example "çok fazla kişisel veri", "model ayarı eksik", "harcama sınırı". The words that are there are plain and correct.

## Existing tests changed

All three are honest. In each, `done` becomes `failed`, which is the brief's own change:
- `checker.ts` "1 left unchecked": the failed-step count now leaves out the new end note.
- `reader.ts` "Read 0 of 1 batches" (cut twice).
- `reader.ts` "hiç JSON değil" (two bad replies).

The `stepsOf` filter in `reader.ts` (`target is not null`) leaves out only the new loop note.

## Contract

There are no changes in `db/migrations`, `docs/contracts` or `packages/contracts`. `data.md` lets the access service update `record`. `intake.md` step 4 names `read`, and `failed` is in the record's check constraint. The record service looks only at `received` and parts. `links-scan.ts`, `rounds.ts` and `starterPicks` leave out `failed` records, so a file whose Reader failed drops out of link scans and research rounds, though Ask's search still finds its passages.

merge after fixes
