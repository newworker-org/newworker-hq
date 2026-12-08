# Review of S4B, making and extending a share link (PR 219, branch `t/S4B-links`)

Read against `S4.md` Part B, the contract table, security rules 1, 2, 5, 14, 15, 17 and threat lines T4, T5, T11, T17 (the lines that apply to Part B). Diff: 7 files, all new except one import and one `links:` block in `data/index.ts` and one mount line in `routes/api.ts`. No existing test was changed, loosened, skipped or deleted. No contract, migration or probe file touched. GitHub's `check` is green at the branch head.

What holds, checked line by line:
- Token: `platform.crypto.randomToken()`, stored only as `sha256Hex(token)`, returned only in `path` (rule 1, T4).
- Code: `share/code.ts` draws a 32-bit value, redraws at or above 4,294,000,000, pads to six digits, takes the random source as an argument, has no Node import (rule 2, T5). Stored only as its hash; returned once, in the 201, with `Cache-Control: no-store`.
- `makeLink`: one `work()`, Brain by slug (404), archived 409, report by `(brain_id, id)` inside `inBrain` (another Brain's report 404), `room and frozen` else 400, sections checked against the kind's non-`us_only` codes else 400 (default: all of them, in `pos` order), insert with `allow_flags false, allow_answers false`, `expires_at = clock_timestamp() + make_interval(days => $5)`, `created_by`; trigger `23514` mapped to 400; audit `share_link.make`, object `share_link:<id>`, detail `{ report_id, days, sections: count }` (rules 5, 14, 17, T17). Parameters only; `set local` / `set_config(…, true)` only through `work` and `inBrain` (rule 15).
- `extendLink`: non-uuid 404 before any statement; `share_extend($1, $2)` only, never an update of `expires_at`; on `23514` one read in a second piece of work: none 404, else 409 `already_decided` (correct: `share_extend` raises only for unknown or revoked). `share_link` is not a sealed table, so the read without `inBrain` sees the row.
- Routes: `new Hono<SignedIn>()`, mounted after sign-in beside `changeRoutes`, 16 KiB `bodyLimit`, replies parsed by `linkReply` / `extendReply`. 401 and `403 cross_site` tested for both calls, with no row made on the cross-site make.
- Tests asked for are present: path and code shapes, row hashes equal the hashes of token and code, `allow_*` false, 5 days and 1 day within a minute, default sections, `["H"]` 400 (also `["Q"]`, `["B","F"]`, `[]`, days 0 and 31), archived 409, two links differ, audit detail exact, extend +5 days, expired to now + 5, the database's `share_link.extend` line, revoked 409, unknown and not-a-uuid 404, chi-square over 100,000 codes with the redraw tested by a fed source, at scale 10,000 links and 1,000 editions in 5 statements inside the frame (9 with begin, role, the Brain reset and commit), 9.9 ms printed in the PR.
- The two renamed files (`data/share-links.ts`, `test/db/share-links.test.ts`) are right: `data/links.ts` and its test already exist on main for fact links.

Findings:

1. **should-fix**, `services/access/test/db/share-links.test.ts` lines 138 to 141 and 254. The T4 check on the logs and the audit looks for the code only in quotes (`"${out.code}"`) and never for the token's hash. A log line like `code 042817` or an audit detail holding `sha256(token)` would pass. What should happen: the test proves none of token, code, hash of token, hash of code is in the audit rows or the logs. Smallest fix: add `expect(everything).not.toContain(sha(token))`, and check the code bare in the audit JSON and the logs with a word boundary (`expect(everything).not.toMatch(new RegExp(`(^|\\D)${out.code}(\\D|$)`))`); on line 254 also assert the extend line holds neither `sha(token)` nor the code.

2. **should-fix** (for S4D, recorded here because the call has no guard), `services/access/src/routes/links.ts` line 54 / `data/share-links.ts` `extendLink`. A double press or a retry of "5 gün uzat" moves the end 10 days and writes two audit lines; a double press of "BAĞLANTI OLUŞTUR" makes two live links, and the code of the first is never seen again. The contract gives no idempotency key, so the service is correct as written. What should happen: one press, one link or one extension. Smallest fix: S4D disables the button while the call is in flight and does not retry either POST on its own; note it in S4D's brief check.

No must-fix.

merge as it is (the two should-fix points can follow in S4D's PR)
