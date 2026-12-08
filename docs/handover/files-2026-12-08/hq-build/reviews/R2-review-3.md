# Third review of PR 187, `t/R2-reader-failed-task`: the fix round 7a9bda0..f3af860

Read: `git diff 7a9bda0..f3af860` (c5fe3fb, 593b56f, 98f72a5, f3af860), with `sorter.ts`, `sorter-rules.ts` (`judgedOf`, `decideFact`), `run.ts` (`counted`, `tools.ask`, `tools.step`, the stop path), `fail.ts`, `model/index.ts`, `model/anthropic.ts` (`underOf`, `clean`, `ownHeadersOnly`), the SDK 1.11.0 error map, events.md "Money", and the PR body.
Ran: `vitest run test/fail.test.ts test/model-door.test.ts` (82 passed). Ran a probe of `neverConnected` and `failureOfFault` with tsx from /tmp; deleted it afterwards. Changed no file in the worktree.

## must-fix

1. **must-fix. `neverConnected` treats a route lost mid-reply as "never sent", so a billed call costs 0** (`services/access/src/model/index.ts:369`, the codes `ENETUNREACH` and `EHOSTUNREACH`).
   - **What happens:** On Linux, an open TCP socket can fail with `EHOSTUNREACH` or `ENETUNREACH`, not only `ETIMEDOUT`. This happens when retransmits or keep-alive probes time out after an ICMP "unreachable" (`tcp_write_err` takes `sk_err_soft`). Node then reports `read EHOSTUNREACH` (syscall `read` or `write`). Our request was already sent, and the model may be generating.
   - **Probe:** `neverConnected(TypeError("terminated", { cause: Error("read EHOSTUNREACH", code EHOSTUNREACH) }))` gives `true`. So does `{ status: null, under: "Error: read ENETUNREACH (ENETUNREACH)" }`. The step costs 0 and the hold leaves the caps, but the provider billed the call. That breaks Money rule 4 ("maybe billed").
   - **The other four codes are safe.** `ECONNREFUSED` comes only from a reset while the connection is still being set up (`SYN_SENT`); a reset on an open connection is `ECONNRESET`. `ENOTFOUND` and `EAI_AGAIN` are DNS errors and come before any socket. `UND_ERR_CONNECT_TIMEOUT` is undici's connect phase. A pooled socket that is reused makes no new connection, so none of these four can arise on it.
   - **Fix:** count a Node code only when it comes from the connect phase. In the cause chain, require `syscall` to be `"connect"` or `"getaddrinfo"`. In the `under` string, match `connect (ECONNREFUSED|EHOSTUNREACH|ENETUNREACH)` and `getaddrinfo (ENOTFOUND|EAI_AGAIN)` instead of the bare `(CODE)`. Keep `UND_ERR_CONNECT_TIMEOUT` as it is. Add the negative rows `read EHOSTUNREACH` and `write ENETUNREACH` to the model-door test.

## should-fix

2. **should-fix. Merging needs the coordinator's yes on Money rule 4.** events.md rule 4 has two cases: Refused (a status and the provider's own body) and Maybe billed ("anything else"). As written, a refused connect is "anything else" and must cost the hold. The PR lists the change under Contract needs, which is the right route (CLAUDE.md rule 2). After finding 1 is fixed the change is sound in substance: nothing left the process, so nothing can have been billed. But this lowers costs against a rule as written, so it should not merge without the coordinator's word. The coordinator can say yes now and update the text afterwards. It should not slip in quietly.

3. **should-fix. Any `APIConnectionError` now waits, including a fault in our own fetch wrapper** (`fail.ts:136`, `anthropic.ts:181`).
   - **What happens:** the comment at `fail.ts` says "nothing of ours is wrapped in it". That is not true. `ownHeadersOnly` is our code, passed to the SDK as its `fetch`: it runs `new Request(...)` and `ownHeaders(...)`. The SDK wraps anything that function throws in `APIConnectionError`. A bug there now gives `model_down`, and every task waits once an hour for ever with "the model could not be reached". Before this round it was "not known": 5 tries, then failed with `other` and the class name.
   - **Probe:** `APIConnectionError` with `under: "TypeError: Cannot read properties of undefined (reading 'get')"` gives `{passing:true, code:"model_down"}`.
   - **The old test was flipped, not removed.** The row "a connection error over a fault in our own code" (NOT_KNOWN) is now "... does not read as a network one" (WAIT, `test/fail.test.ts:228`). That follows review 2, finding 2, but it removes the only guard against this case.
   - **Fix:** in `ownHeadersOnly`, catch whatever building the request throws and rethrow it under a name of our own (for example `OwnFetchError`). In `fail.ts`, treat an `under` that names it as unknown, before the connection row. Keep the two Worker rows and add one row for the marker.

4. **should-fix. The "three errors in a row" guard can no longer trip in the Sorter** (`run.ts:852` with `sorter.ts:258`).
   - **What happens:** after every call that can never pass, the Sorter writes the `ok` note "scored ... judged" through `keepJudged`. `tools.step` calls `counted(false)` for it, so the error count goes back to 0. The sequence is: the call fails (1), the `not_judged` note is skipped (1), the ok note resets it (0).
   - **Effect:** a fault that repeats on every call goes on without a stop. Examples: a request-shape bug of ours that the API answers with a content 400, or every reply cut at too low a cap (cut replies are billed). Each such call sends its compared facts to people as low confidence, page after page and file after file. The only sign is the `not_judged` steps.
   - **Before this round,** the first such call ended the task. Before task R2, three failed calls stopped it.
   - **The `kind !== "note"` change itself is harmless.** No other handler writes a failed note; they use `kind: "action", verb: "failed"`. But nothing needs it either, and no test fails if it is reverted.
   - **Fix:** in the Sorter, count `not_judged` calls in a row and end the task failed (`provider_refused` or `bad_reply`) at 3. Reset the count on any call that answered. Add a test with three pages, each refused with a 400, that expects the task to end failed. Making every note neutral to the counter would also work, but it changes every handler.

5. **should-fix. `CONFIG_WORDS` is wider than our settings** (`fail.ts:84`).
   - **What happens:** `\bmodel\b` and `\bthinking\b` match anywhere in the provider's message. Any 400 whose words mention "model" or "thinking" waits for ever as "a setting of ours", even when it is about the request.
   - **Probe:** `400 ... "messages.1.content.0.type: Expected \`thinking\` ..."` waits, and so does a made-up content 400 that reads "this model cannot process the given text". The API's real content 400s rarely use these words, so the risk is low. But the result is the one this round set out to prevent: a page that never passes waits instead of going to a person.
   - **Fix:** match the parameter path the API puts first in the inner message, `^(model|max_tokens|thinking(\.budget_tokens)?|temperature|top_[pk]|output_config(\.effort)?)\s*:`, after taking the message out of the JSON body. Keep "Extra inputs are not permitted" and "... may only be set ... when thinking is enabled". Add a test row for a content 400 that mentions the model.

## could

6. `sorter.ts:252`: `verb: "not_judged"` is not in `RUN_STEP_VERBS` (`values.ts:273`) or events.md's list of verbs. The database takes any text, and other code already uses verbs off the list (`answered`, `judged`, `repaired`), but a screen that groups by verb will not know it. Use `failed`.
7. `sorter.ts:239`: the branch `failure?.code === "other"` cannot be reached. `no_route`, `no_price` and `task_not_running` throw `StopRun` inside `tools.ask`, and an unknown error is `passing`. Its test, "a call with no route still ends ... failed", fakes an answer that production never returns. Harmless, but the test proves only the branch.
8. No test runs the Sorter again after a `not_judged` call (a lease that runs out between the note and `sorted`). Reading the code, it is right: `before` holds the nulls, `askCall` returns early, nothing is paid twice, and no second `not_judged` step is written. A test would hold it.
9. `fail.ts:7`: the header comment line is much longer than the rest of the file. Reflow it.

## What checks out

- **Sorter, nothing lost and nothing live without judgment.** `judgedOf(call, null)` gives every pair `relation: null`. `decideFact` then adds `low_confidence` and `not_compared`, so those facts wait for a person and none goes live. The other facts on the page are decided as usual, and later calls and pages run (tests: 400, 413, cut twice, too many personal values; each checks pages 1 and 3 live, page 2 waiting with `["low_confidence","not_compared"]`, and one `not_judged` step).
- **Retry.** The judged note is written before the page is written. A run taken again starts after the last `sorted` page and finds the call in `before`, so it asks nothing and pays nothing. The page write's existing rerun guards (`movedIds`, `kindIds`) are unchanged, so no fact is written twice. Failures that can pass still wait from the page they stopped on.
- **Not looping for ever.** The page loop moves forward on every page, and a call that can never pass is kept as judged.
- **`request_body_timeout`.** `Fault.code` is `error.details.error_code` (`anthropic.ts:107`), matching the SDK's map (`error-classes.ts:174`). The row comes before the 413 and 400 rows.
- **501** now falls to "not known" (5 tries). The length 400 ("input length and `max_tokens` exceed context limit") stays lasting.
- **The seeded generator** (fix 6) is right.
- **Would each test fail if its fix were reverted?** Yes for fixes 1 to 6:
  - the `fail.test.ts` rows (Worker connection, `request_body_timeout`, three config 400s, 501);
  - `model-door.test.ts` and `db/model.test.ts` (an unbilled step, cost 0, nothing held);
  - the four Sorter tests.
  
  The exception is the `run.ts` counter change, which no test covers (finding 4).
- **Old tests changed:**
  - "review R2, 8" was replaced honestly, because review 2 asked for the opposite behaviour. The case with no route is kept as its own test (see 7).
  - The NOT_KNOWN row was flipped to WAIT on purpose, but that removed a guard (finding 3).
  - The 409 row only moved.
  - No test was skipped or deleted beyond these.

merge after fixes
