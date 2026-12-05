# Teams: rules for the builders of T2, T3 and T5

Written by T1 (5 Dec 2026). The contract is `docs/contracts/api.md`, "Teams and their window (C6)". This page holds what the contract does not say yet; the lead will move it there.

## Where a task stands (the three counts)

`GET /api/teams` counts a team's tasks in three buckets. A task is in at most one.

- **working**: `task.state` is `queued`, `running` or `waiting`, and no open `queue_item` names the task. `waiting` is not a person: it is a record-service follow-up that waits for the loop to give it budget (see "Where its money comes from" in `data.md`).
- **waiting for a person**: the task is not `stopped` and not `failed`, and an open `queue_item` (a Bekleyen item) has its `task_id`. This is the only way to wait for a person.
- **stopped**: `task.state` is `stopped`.

`done` and `failed` tasks are in none of the three, except a `done` task that still has an open item (it waits for a person).

## The `state` filter of the task list

`GET /api/teams/:team/tasks?state=` takes either a stored task state (`queued`, `running`, `waiting`, `done`, `failed`, `stopped`: the filter matches `task.state` exactly) or one of the three count names (`working`, `waiting_for_person`, `stopped`: the filter matches the bucket above, so `working` also returns `waiting` tasks). Anything else is `400 bad_request`. Left out: every task of the team.

## Paging

- The list is newest first by `started_at` (the task's `created_at`), then by id.
- `before` is a moment in milliseconds (an ISO string such as `2026-12-05T10:00:00.123Z`) and means strictly older, compared in whole milliseconds. `next` in a reply is a moment of the same form, to be sent back as `before`; it is `null` when the page was not full.
- Tasks made in one transaction share `created_at`. A page is never cut inside such a group: when a page is full, the trailing rows that share the last row's millisecond are left for the next page, and `next` is the last kept row's moment. If all rows of a full page share one millisecond, the whole group is returned, so a page may be longer than `limit`. A page may also be shorter than `limit` and still have a `next`.
- `limit` is 1 to 50, default 50.

## started_at and ended_at

- `started_at` is when the task was made (`task.created_at`).
- `ended_at` is `null` while the task is `queued`, `running` or `waiting`. For `done`, `failed` and `stopped` it is the moment of the task's last step (`max(run_step.at)`), or `started_at` when it has no step.

## Money

`cost_usd` is the sum of the task's steps. It is `null` for every role that may not see money: only `founder` and `engineer` do (`auth/money-role.ts`), a guest never.

## The file

`config/teams.yaml` is the one source. Node reads it from disk (`teams-file.ts`) and checks every worker against the cards of `workers/`. The Worker has it bundled as a text module (the `rules` entry of `services/access/wrangler.jsonc`, imported in `src/worker.ts`) and checks shape and edges only; the cards check is made by `loadConfig` in `pnpm check`. A worker that is a step of more than one team (`checker` is in three, `reader` and `matcher` in two) counts in each of them. Edges: `next` points on (a step id, or `{to, when}` when conditional), never back or at itself; only `loop` goes back, with a limit; `service: record` is for `parser` and `fetcher` only; a `gate.item` is one of the Queue item kinds.
