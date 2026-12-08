# Second review of PR 187, `t/R2-reader-failed-task`: the fixes after 19589dd

Read: the fix commits e7ae47c, 71026fb, db87a10, 9d62e09, 5800c19, cd45903, 3146b9c, 639db7c, ed87f83, 7a9bda0 and 425f522 (each with `git show`), with `fail.ts`, `run.ts` (`waitForModel`, `endFailed`, the stop path), `loop.ts` (`endLater`), `reading.ts`, `reader.ts`, `sorter.ts`, `measurer.ts`, `duzeltici.ts`, `model/index.ts` and `model/anthropic.ts` on the branch. I checked the table against `@anthropic-ai/sdk` 1.11.0 in `node_modules/.pnpm/@anthropic-ai+sdk@1.11.0_zod@4.6.7` (`src/core/error.ts`, `src/core/error-classes.ts`, `src/resources/shared.ts`, `src/client.ts`). Nothing was run.

## Findings

1. **must-fix. The Sorter now fails a whole file for one page that can never pass** (`sorter.ts`, the new `failed` return after `askCall`, about line 226).
   A lasting failure on one call ends the task `failed`. That covers a lasting `held_back` (too many personal values in one page's facts), a 400 or 413 about the content, and `BAD_REPLY` when `askForText` gives `cut` or `empty` (runsheet finding 11 says thinking can use up `max_tokens`). After the failure no page after that one is ever sorted, so their facts never go live. "It can be asked again" does not help, because the same request fails the same way every time.
   The old behaviour was kinder and right for these cases: send that one call's facts to a person as low confidence and go on.
   Fix: for `provider_refused`, `bad_reply` and a lasting `held_back`, keep the old low-confidence route. Also write a failed step with the reason (target `record:<id>`) so Sorunlar shows it. End the task `failed` only for `other` (no route or no price). Change the test "review R2, 8" to match.

2. **should-fix. On a Cloudflare Worker a network outage becomes "unknown" and fails files after about 15 minutes** (`fail.ts`, the row "no status, the connection was lost or refused").
   The SDK raises `APIConnectionError` only for a fetch-layer failure (`client.ts` about line 1741: no middleware is set and `maxRetries` is 0). On Node the cause is "fetch failed", which matches `NETWORK`. On Workers the cause reads "Network connection lost." or "internal error", which does not match. Those errors fall to `unknown`: 5 tries (waits of 60+120+240+480 s), then `other`, and the record is `failed`. Decision 0004 plans for Workers.
   Fix: treat `APIConnectionError` as `model_down` whatever lies under it. Leave only errors that are not the SDK's as unknown. Add a test row with `under: "Error: Network connection lost."`.

3. **should-fix. `400 request_body_timeout` fails a file for good** (`fail.ts`, row "400 invalid_request_error").
   The SDK names this code in its error map (`error-classes.ts:174`, `BetaRequestBodyTimeoutError`). It means "the body did not finish arriving in time, send it over a faster connection": a slow line, not the file. Today it lands on `lasting`.
   Fix: add a row before the 400 row: `f.code === "request_body_timeout"` gives `wait("timeout", ...)`.

4. **should-fix. A 400 caused by our own config fails every file in flight, unlike the 404 next to it.**
   Examples: a `max_tokens` over the model's limit, or a parameter the newly routed model does not take (`thinking`, `temperature`). These are `invalid_request_error` 400s with no code, so they land on `lasting`. They are a config fix, the same kind as the 404 for a model name, which the fixer made wait. With finding 1 fixed, every file can be read again, but only one by one, by hand.
   Smallest fix: note it in the PR, and make `pnpm model:try` on every route in `config/models.yaml` a step of the run sheet before a run.
   Minor: `501 NotImplementedError` waits for ever on the 5xx row, although it never passes. The API does not send it for messages today.

5. **should-fix. A lost connection is still billed at its worst case on every hourly wake** (`model/index.ts`, `refusedByProvider`).
   "Nothing held after a try" is true: `held_usd` goes back to 0, and the test checks it. But each try with no status records `costUsd = held` against the caps. A connection that was refused or never opened (`ECONNREFUSED`, `ENOTFOUND`, `EAI_AGAIN`, `UND_ERR_CONNECT_TIMEOUT`) cannot have been billed. If 5,000 waiting tasks wake once an hour through an outage, they reach the run cap. After that everything sits on `cap`.
   Fix: count connect-phase errors as unbilled.

6. **should-fix (small). The 5,000-task test uses the real `Math.random`** (`test/fail.test.ts`, "5,000 tasks that failed in one moment ..."). The chance that it fails is effectively nil: about 208 tasks a second against a limit of 400. Still, it depends on chance. `modelWaitSeconds` already takes `random`, so pass a seeded generator.
   The DB wait test is fine. Its bounds (47 to 73 s, 95 to 145 s) cover the whole ±20% range, so it does not depend on chance. The loop itself does not inject the random source, which is acceptable.

## Checked and right

- **Unknown errors:** `before + 1 >= tries` gives exactly 5 calls, then `failed` with `other` and the class name. The DB test counts 5 model steps and 4 `model:retry` notes, with `held_usd` at "0" after every try.
  Nit: the retry note's `reason` is `model_down`, so the screen says it is waiting for the model when the fault is ours.
- **Back-off:** the spread is ±20%. The count is the task's own notes, so it survives a restart. A grown wait is 3,600 to 5,400 s. `endLater(..., "one")` gives back `attempts - 1` at any attempt number, and a test covers a lapsed lease.
  Nit: the note is written after `endLater`. If writing it fails, the count does not grow, and an unknown error could then go past 5 tries. Write the note first, or in the same transaction.
- **`engine:settle-read`:** runs through `inBrain` (the seal and `brain_id`), one update a Brain, and only on `parsed`, so running it twice moves nothing (tested). A record moves only when a non-dry Reader task is `done` and has an ok `read` for every batch 1..N of one N, or when the record has no passages. It cannot mark an unfinished file `read`.
  One edge: passages made again after that task finished would not be checked.
- **A failed file read again:** `endReading` moves `failed` to `read` only for a record that has passages, so a file the parser failed stays failed (tested by the loop and by `engine:read`). A named run that meets a failure that can pass ends the task `failed`, passes `lasting=false` and leaves the record `parsed` (tested for 529, 429 and a timeout).
- **The measurer** now fails or waits for any failed call of an item, where before it kept a fallback. That is right for a measurement, and it touches no user file.
- **Rows checked against the SDK and placed correctly:** 401, 402, 403 (with `user_profile_*`), 404, 408, 409/412/431 as unknown, 413 (with `request_body_too_large_after_decoding`), 422, 429 (with the spend and ramp codes), 499, 500, 503 (with `cmek_*`), 504, 529, `billing_error`, and a 400 that speaks of credit.
  `ACCOUNT_WORDS` runs over the SDK's message, which is "400 " plus the whole JSON body. A random request id matching it is negligible.
- **Existing tests changed, all honest:**
  - `reader.ts`: two `stepsOf` filters go from `target is not null` to `target like 'record:%'`, because the end note now carries a file name.
  - `sorter.ts`, the lease test: `fake.sent` goes from 2 to 1. It is stronger: nothing is paid twice.
  - `reader-fails.ts`, the wait bounds: widened for the spread, with an upper bound added.
  - `upload.test.tsx` (425f522): it now counts only its own drop's polls and adds `> 0`. That makes it exact, not looser.
- **The Düzeltici:** the fixer's reason holds. `understood.names` and `words` and a `replace` verdict's `body` and `quote` are Brain words, and events.md keeps them out of `run_step.message`. A hash alone saves nothing, because the answer must be kept too.
  A part fits within the contract: keep `doWhat`, the candidate ids (ids only), and each chunk's `leave` or `retire` verdicts in a note, then re-ask only the chunks that hold a `replace`. The card's $1 budget bounds the cost, so this can wait.

merge after fixes
