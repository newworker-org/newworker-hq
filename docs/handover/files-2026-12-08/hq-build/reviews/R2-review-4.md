# Fourth review of PR 187, `t/R2-reader-failed-task`: the fix round f3af860..cf5e3e7

Read: `git diff f3af860..cf5e3e7` only (anthropic.ts `ownFetch`/`OwnFetchError`, index.ts `neverConnected`/`connectPhase`, fail.ts `OWN_FETCH`/`configWords`/`innerMessage`, sorter.ts `NOT_JUDGED_IN_ROW`, and the four test files), against review 3 findings 1, 3, 4, 5. Finding 2 is the owner's (not raised); 6 and 7 left on purpose.
Ran: `vitest run test/fail.test.ts test/model-door.test.ts` (87 passed). `pnpm with-db ... vitest run test/db/model.test.ts -t R2` (the Sorter tests live in `test/db/sorter.ts`, run from `model.test.ts`; 23 passed, 479 skipped). Probes with tsx from /tmp (real `fetch` to a closed local port, to `[::1]`, to a `.invalid` name; `failureOfFault` on real-shaped 400 bodies); deleted afterwards. Changed no file in the worktree. No model call.

## must-fix

None.

## should-fix

1. **should-fix. The anchored config match (finding 5) now lets three real config 400s fail the task instead of waiting** (`services/access/src/work/fail.ts:91-97`, `CONFIG_PARAMETER` and `CONFIG_PHRASES`).
   - **What happens:** the API's cross-parameter messages do not start with `param:`. Probed through `failureOfFault` with the body as the SDK writes it, each of these now gives `{passing:false, code:"provider_refused"}`; before this round each waited as `model_down`:
     - "`max_tokens` must be greater than `thinking.budget_tokens`. Please consult our documentation ..."
     - "`temperature` and `top_p` cannot both be specified for this model. Please use only one."
     - "Unexpected value(s) `...` for the `anthropic-beta` header. ..." (`anthropic-beta` was in the old words and was dropped, and so was "not supported (for|by|on) this model")
   - **Effect:** a slip in `config/models.yaml` or a card (or a model change that starts refusing temperature with top_p) fails every task that calls the model, and in the Sorter sends up to two calls' facts to people as low confidence before the new counter ends it. No money is lost and nothing goes live, but it is the opposite of what the config row is for, and it is a regression this round introduced.
   - **Fix:** add the three to `CONFIG_PHRASES`, e.g. ``/must be greater than `?thinking\.budget_tokens|cannot both be specified for this model|`anthropic-beta` header/i`` (check the wording against the API's errors page), and a `fail.test.ts` row for each in the JSON body shape. The content guards (rows "content that mentions the model / thinking") stay as they are.

## could

2. `sorter.ts:235`: a call whose reply comes back but `readRelations` gives null (`asked: true, failed: false`) resets `notJudgedInRow`. A bug that makes every reply unreadable (a prompt and parser out of step) is billed on every call and never trips the counter. Before task R2 this was not an error either, so it is not a regression; counting it as not judged would close it.
3. `anthropic.ts:91-99`: an `OwnFetchError` is thrown before `send`, so nothing left the process, yet `neverConnected` gives false and the step costs the hold. Safe side (over-counts, never under-counts); it is a rare bug path. Leave it, or note it.
4. `neverConnected` counts Node's happy-eyeballs `AggregateError` (no `syscall`) and `EAFNOSUPPORT` as maybe billed. Probed: a refused `127.0.0.1`/`localhost` connect reads `connect ECONNREFUSED` with `syscall: "connect"` and is 0; `[::1]` with no IPv6 gives `connect EAFNOSUPPORT` and costs the hold. Safe side; no change needed.

## What checks out

- **Money.** Every change in this diff either narrows "never connected" or moves a fault from waiting to not known or failed. No path here can make a call that may have been billed cost 0:
  - Finding 1 is right and complete. A cause-chain code counts only with `syscall` `connect` (`ECONNREFUSED`, `ENETUNREACH`, `EHOSTUNREACH`) or `getaddrinfo` (`ENOTFOUND`, `EAI_AGAIN`), plus undici's `UND_ERR_CONNECT_TIMEOUT`. In the `under` string (the only path after `clean`, since `ProviderError` keeps no cause) only `connect CODE`, `getaddrinfo CODE` or `(UND_ERR_CONNECT_TIMEOUT)` match, with a word boundary (`reconnect ...` does not). `read EHOSTUNREACH` and `write ENETUNREACH` are false both ways. Real Node `fetch` gives the expected shapes (probed). `create` still runs with `maxRetries: 0`, so no hidden earlier attempt sits under a refused connect.
- **Nothing waits for ever** from this diff: finding 3 is fixed. `ownFetch` catches what building the request throws and rejects with `OwnFetchError`; the SDK wraps it in `APIConnectionError`, `underOf` keeps "OwnFetchError: ...", and the new first row of `FAILURE_TABLE` sorts it as not known (5 tries, then failed `other`). The end-to-end test drives it through the real SDK with nothing sent. The Worker rows ("Network connection lost.", "internal error") still wait. The key cannot reach the message: `KEY_SHAPE` is checked first and `withoutKey` cleans `under`.
- **Nothing live without judgment.** Finding 4 is fixed: three calls in a row that can never pass end the task failed with the last code. The page of the third call is not written (no items, no `change_kind`); the earlier pages wait as `low_confidence`, `not_compared`. A call answered in this run resets the count; one replayed from an earlier run's note does not.
- **Finding 5** removes the false waits it named (content 400s that mention "model" or "thinking" now fail, probed and tested). `innerMessage` reads the provider's words out of the SDK's `400 {json}` and falls back to the text as it is. See should-fix 1 for what it now misses.
- **Findings 8 and 9 done.** The rerun test stops after the note of page 2's refused call; taken again, that call is not asked again (3 sent in all). The header comment of `fail.ts` is reflowed.
- **Would the new tests fail if their fix were reverted?** Yes for each:
  - 1: the `read EHOSTUNREACH`, `write ENETUNREACH` and chain rows in `model-door.test.ts`;
  - 3: the "fault in our own fetch wrapper" row and the SDK test;
  - 4: the three-pages test (the task would end done);
  - 5: the two content rows.
- **Old tests changed, all honest:** `test/db/model.test.ts` and the `code()` helper in `model-door.test.ts` add `syscall`, which is what real Node errors carry; the old positive rows still pass, and `read ECONNRESET` still gives false. No test was flipped, skipped, removed or loosened in this round.

merge after fixes
