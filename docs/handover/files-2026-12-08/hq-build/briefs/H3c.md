# H3c. The queue: a clash shows the old fact, and "N iş sizi bekliyor" is the true number

Written 6 Dec 2026 for the v1 lead, after contract PR 3 (PR 162, change 6; A2's "Contract need 1"; A3's "Contract need 3"). Builder: Sonnet. Size M: access service and Bekleyen. One pull request; then a fresh reviewer reads only this brief and the diff.

**Start only when both are merged into `origin/main`:** contract PR 3 (`queueLine.other_claim_ids` and `queueReply.total`, optional, in `packages/contracts/src/api.ts`; the index `queue_open_unbrained` of migration `0025`) and A2 (`t/A2-clash-compare`: `apps/hq/src/waiting/Compare.tsx` with `olderIdsOf`). If one is missing, stop and say so. A4B (`t/A4B-nothing-dead`) also edits `waiting/Bekleyen.tsx`: `git fetch` before you start and merge `origin/main` if it landed. **Step 4b (the bar's count) only if** A3B (the frame part of A3: `apps/hq/src/frame/Counts.tsx` reading the queue) is merged when you start; otherwise skip it and say so.

## Where and how

- `git -C /home/user/newworker-hq fetch origin`, then `git -C /home/user/newworker-hq worktree add -b t/H3c-queue-reads /home/user/wt/H3c origin/main`, then `pnpm install --frozen-lockfile` in it. Work only there.
- Never `git stash` (all worktrees share one stash list): commit or copy instead. Commit early, once per step, plain messages that say what changed and why, ending with:
  ```
  Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>
  Claude-Session: https://claude.ai/code/session_016o35dVAdr5VaSqmBsCF456
  ```
- Never push, open a PR or merge. `git fetch` again before you finish; if `origin/main` moved, merge it and say so.
- Read this brief, the repository's `CLAUDE.md`, `design/README.md`, `docs/contracts/api.md` (C7 "Bekleyen, the Queue"), `docs/contracts/data.md` ("Counts kept as work lands"), and `/mnt/project-files/hq-build/agent-rules.md`. `/mnt/project-files` is a slow network mount: read by exact path, never search it. Build from this brief alone.

## The rules (api.md, C7)

- `QueueLine.other_claim_ids` (at most 5 ids): copied from the payload of a `clash` or `approve` item of the Sorter, left out on other kinds.
- `queueReply.total`: the number of open items the same query pages through, `before` left aside. With `brain`, from `tally_sum`: `queue:open`, or `queue:open:<kind>` with `kind`. Without `brain`, the sum of those rows over every Brain, read Brain by Brain in one piece of work (each read names its Brain), plus the open items with no Brain, counted through `queue_open_unbrained`.

## Steps

1. **The line** (`services/access/src/data/queue.ts`, `LINE`, `LineRow`, `lineOf`): select `case when q.kind in ('clash', 'approve') then q.payload->'other_claim_ids' end as other_ids`. In `lineOf`, set `other_claim_ids` only when it parses with `sortItemPayload.shape.other_claim_ids` and is not empty; keep the first 5. Left out otherwise (never `[]`).
2. **The total** (`services/access/src/data/queue.ts`, `queueList`, and a helper `openTotal(tx, brainId | null, kind | null)` in the same file):
   - With a Brain: in `inBrain`, `select coalesce(sum(n), 0)::text from tally_sum where brain_id = $1 and batch_id is null and key = $2`, with `$2` `queue:open` or `queue:open:<kind>` (build the key in code from a kind that has already passed the query's own check, and pass it as a parameter).
   - Without a Brain: one piece of work (the transaction `queueList` already runs in): `select id from brain`, then for each Brain the read above inside its own `inBrain`; plus `select count(*) from queue_item where state = 'open' and brain_id is null and ($1::text is null or kind = $1)` (served by `queue_open_unbrained`). Sum.
   - `queueList` returns `total` beside `items`, `next`, `next_id`. The route (`services/access/src/routes/queue.ts`) passes it through `queueReply.parse` (change only what is needed there).
3. **Not changed:** the paging, the order, `decide`, the clash group calls.
4. **The screen**
   - a. `apps/hq/src/waiting/Compare.tsx`: `olderIdsOf(line)` reads `line.other_claim_ids ?? []` with no cast; drop the comment that names the contract need. `apps/hq/src/waiting/words.ts` and `Bekleyen.tsx`: the heading "N iş sizi bekliyor." uses `total` when the reply has it (the exact number, no "+"), and today's loaded count with "+" when it does not. Only the lines that build the heading.
   - b. (only if A3B is merged) `apps/hq/src/frame/Counts.tsx`: the "bekliyor" number uses `total` when present, else what A3B shows ("50+").
5. **Tests**
   - `services/access/test/db/queue.test.ts` (add; its own Brains, Örnek items):
     - A `clash` item whose payload has `other_claim_ids` of 2 ids: the line carries them; 7 ids: the first 5; an `approve` item with ids carries them; a `sort` item with the key in its payload does not; a `clash` item without the key: field left out.
     - `total` with a Brain equals the number of its open items; with `kind=clash` the clash ones only; a second page (`before` set) answers the same `total`; after one item is decided, one less.
     - `total` without a Brain: two Brains' open items plus two open items with no Brain; with `kind`.
     - The reply parses with `queueReply`. `tally_counts` equals `tally_sum` for `queue:open` after the test's writes.
     - A scale case: 5,000 open items in one Brain and 200 with no Brain, `analyze queue_item` after planting: `total` is right and `EXPLAIN (format json)` of the no-Brain count names `queue_open_unbrained`. No wall-time bound, no fixed sleeps.
   - `apps/hq/src/waiting/compare.test.tsx` (add): a line with `other_claim_ids` shows the first older fact's words and "+N eski bilgi daha".
   - `apps/hq/src/waiting/bekleyen.test.tsx` (change the cases that pin "50+"): with `total: 1234` the heading is "1.234 iş sizi bekliyor."; without `total`, today's "50+" stays.
   - (4b only) the bar's test: `total` shown exactly.
   - `look.test.ts` still passes.

## Do not

- Touch `db/migrations`, `docs/contracts`, `packages/contracts`, `db/probes`, `services/record`. If you need one, stop and report it.
- Count open items by scanning `queue_item` of a Brain on load: Brain counts come from `tally_sum`; only the items with no Brain are counted, through their index.
- Change any other words in `waiting/`, or any file of `review/`.
- Write a bare `filter`, `blur` or `shadow` anywhere in `apps/hq/src` (a variable, a comment, a string): Tailwind scans source text and emits CSS that `look.test.ts` refuses. Screen words in plain Turkish. Sample names start with "Örnek".
- Build SQL from text.

## Checks

- `pnpm with-db pnpm --filter @hq/access test:db` and `pnpm --filter @hq/app test`, pasted.
- `pnpm check` pasted whole. Locally pgvector 0.6.0 makes two `meaning-index-script` tests fail and stops the check before the leak probes: copy `/mnt/project-files/hq-build/check-db-local.ts` into the worktree's `scripts/` (never commit it), run it, and paste that too. CI is the judge.
- Report: one line per file, the checks with what they printed, whether 4b was done, what you did not do, and anything this brief did not expect.
