# Rulings on S4D-review.md (PR 222) and S4E-review.md (PR 221), 8 Dec 2026, eighth controller

## PR 223 (T9c, flaky tests): read by the lead, merge as it is. Best-of-three rounds keeps every bound; quadratic proof given.

## PR 222 (S4D): fix both shoulds
- Should 1: the extend guard lives in ShareDialog's parent scope (or made.ts) so a closed-and-reopened dialog cannot send a second extend while one runs; the dialog cannot be closed while either call runs. Test: close during a running extend, reopen, press: one POST.
- Should 2: the secret test excludes a match that touches a `.` (stored times), so it never fails by chance.

## PR 221 (S4E): fix the must and the shoulds
- Must: `"logs": { "invocation_logs": false }` (or the current field Cloudflare names) in both the production and staging blocks, so a share token never lands in Workers Logs; a test reads wrangler.jsonc and asserts it for both. Keep our own app log lines (they never hold a token).
- Rate limit: docs/deploy.md puts it to esad as a choice in two lines: Pro plan for the rule as asked (30 a minute, block 10 minutes), or the Free rule (10-second period, 10-second block; say what number of requests fits that period). No other change.
- Staging check: "within a few seconds after 30 calls, calls answer 429", not exactly the 31st.
- Step 7: say the guest paths are the one exception to the Access token.
- Docs: Cloudflare's own security event logs of blocked calls show the path with the token; say so, and that a locked or expired link is worth nothing.
- The missing-guest-pool log line names the Worker binding HYPERDRIVE_GUEST, not the Node setting.
