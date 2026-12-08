# H3f. Teams say what runs and what waits: `running` and `queued`, and the rail's "N çalışıyor · M sırada"

Written 6 Dec 2026 for the v1 lead, after contract PR 3 (PR 162, change 22, from A3's "Contract need 2"). Builder: Sonnet. Size S: access service and the rail. One pull request; then a fresh reviewer reads only this brief and the diff.

**Start only when all are merged into `origin/main`:** contract PR 3 (`teamLine.running` and `teamLine.queued`, optional, in `packages/contracts/src/api.ts`), A3B (the frame part of A3: `apps/hq/src/shell/FrameRail.tsx` says "açık iş") and A4B (`t/A4B-nothing-dead`, which also edits `FrameRail.tsx`). If one is missing, stop and say so.

## Where and how

- `git -C /home/user/newworker-hq fetch origin`, then `git -C /home/user/newworker-hq worktree add -b t/H3f-team-counts /home/user/wt/H3f origin/main`, then `pnpm install --frozen-lockfile` in it. Work only there.
- Never `git stash` (all worktrees share one stash list): commit or copy instead. Commit early, once per step, plain messages that say what changed and why, ending with:
  ```
  Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>
  Claude-Session: https://claude.ai/code/session_016o35dVAdr5VaSqmBsCF456
  ```
- Never push, open a PR or merge. `git fetch` again before you finish; if `origin/main` moved, merge it and say so.
- Read this brief, the repository's `CLAUDE.md`, `design/README.md`, `docs/contracts/api.md` ("Teams and their window", `GET /api/teams`), and `/mnt/project-files/hq-build/agent-rules.md`. `/mnt/project-files` is a slow network mount: read by exact path, never search it. Build from this brief alone.

## The rule (api.md, `GET /api/teams`)

`TeamLine` gains, optional: `running` (state `running` and `lease_until > now()`: a runner holds it) and `queued` (state `queued` or `waiting`, no open item, not held). `working` keeps its meaning for old screens. The rail says "N çalışıyor · M sırada".

## Steps

1. **The counts** (`services/access/src/data/teams.ts`, `teamCounts` and its type only): in the same grouped statement, two more sums: `running` = `count(*) filter (where t.state = 'running' and t.lease_until > now())`; `queued` = `count(*) filter (where t.state in ('queued', 'waiting') and (t.lease_until is null or t.lease_until <= now()) and not exists (select 1 from queue_item q where q.task_id = t.id and q.state = 'open'))`. `TeamCounts` gains both. `BUCKET`, `working`, `waiting_for_person` and `stopped` do not change. The route (`routes/api.ts`, `/teams`) already spreads the counts; change it only so its fallback for a team with no row also has `running: 0, queued: 0`.
2. **The rail** (`apps/hq/src/shell/FrameRail.tsx` and the label function A3B uses, `teamLabel` or its successor): when the line has `running` and `queued`, it says "<running> çalışıyor · <queued> sırada" (each part left out when 0; both 0: what A3B shows for an idle team), plus the "bekliyor" part as today. Without the fields: exactly what A3B shows ("açık iş"). The yellow corner keeps A3B's rule.
3. **Tests**
   - `services/access/test/db/teams.test.ts` (add, or a new file beside it; its own tasks, Örnek data): a running task with a live lease counts in `running`; one whose lease ran out counts in neither (and stays in `working`); a queued task with no item counts in `queued`; a waiting task with an open item counts in neither and in `waiting_for_person`; `working` is unchanged by the new sums for all of these. The reply parses with `teamsReply`.
   - `apps/hq/src/shell/` rail test (A3B's, add): `running: 2, queued: 34` → "2 çalışıyor · 34 sırada"; `running: 0, queued: 34` → "34 sırada"; no fields → "açık iş" as A3B; `look.test.ts` still passes.
   - No fixed sleeps: set `lease_until` in the past or the future in the setup, never wait for it.

## Do not

- Touch `db/migrations`, `docs/contracts`, `packages/contracts`, `db/probes`, `services/record`. If you need one, stop and report it.
- Change a task's state, lease or attempts, or `BUCKET`.
- Write a bare `filter`, `blur` or `shadow` anywhere in `apps/hq/src` (a variable, a comment, a string): Tailwind scans source text and emits CSS that `look.test.ts` refuses. (The SQL `filter (where ...)` lives in `services/access`, which Tailwind does not scan.) Screen words in plain Turkish. Sample names start with "Örnek".
- Build SQL from text.

## Checks

- `pnpm with-db pnpm --filter @hq/access test:db` and `pnpm --filter @hq/app test`, pasted.
- `pnpm check` pasted whole. Locally pgvector 0.6.0 makes two `meaning-index-script` tests fail and stops the check before the leak probes: copy `/mnt/project-files/hq-build/check-db-local.ts` into the worktree's `scripts/` (never commit it), run it, and paste that too. CI is the judge.
- Report: one line per file, the checks with what they printed, what you did not do, and anything this brief did not expect.
