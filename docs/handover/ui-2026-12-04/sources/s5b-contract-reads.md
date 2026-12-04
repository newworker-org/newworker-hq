# Page 5b: the reads the strip and Bugün need (proposal, 4 Dec 2026, waits for Muhammed's yes)

Why: `docs/contracts/api.md` "Later phases" says the Queue and workers get their calls when their task starts, added to the contract first. Today the screen has no call for teams and their beats, the waiting cards, the newest findings, today's spend or the next job. All the data is already in tables (`worker_card`, `worker_beat`, `worker_switch`, `queue_item`, `claim`, `task`, `run_step`). **No migration, no new table, read-only, no knowledge leaves its Brain's sealed query** (each per-Brain read runs in its own transaction with `set_config('hq.brain', id, true)`; the service merges the results).

## Task 1 adds
- `config/departments.yaml` (not a contract): department code, name, order, and which `team` codes it holds.
- `GET /api/teams` → `200 { departments: Department[], last: { at, worker, team } | null }`
  `Department = { code, name, teams: Team[] }`, `Team = { code, name, workers: Agent[] }`,
  `Agent = { worker, name, state: 'working' | 'waiting' | 'idle' | 'paused' | 'stuck', brain_slug: string | null, beat_at: string | null }`.
  From the current `worker_card` rows, their `worker_beat` (no beat for 60 s while a task runs = `stuck`, events.md "Alive") and `worker_switch.paused`. No task input, no target text.

## Task 2 adds
- `GET /api/queue?limit=1..20` → `200 { items: { id, kind, title, brain: { slug, name } | null, created_at }[], total }`: open items, newest first; `total` counts all open ones ("N daha"). Read only: the decision buttons wait for the Queue page.
- `GET /api/brief` → `200 { items: { claim_id, brain: { slug, name }, thing: string | null, statement, at }[] }`: the three newest live claims whose trust is `checked` or `confirmed`, across the Brains the person may see, newest first.
- `GET /api/month` gains `today_usd` (sum of `run_step.cost_usd` since the start of today, Europe/Istanbul). Additive; old screens ignore it.
- `GET /api/next` → `200 { next: { worker, brain: { slug, name } | null, wake_at } | null }`: the queued task with the soonest `wake_at` after now.

## Calls (not ruled)
- "Önerilen" (moves the Brain proposes, with a price) has no source anywhere yet: the block shows one line, "Önerilen hamle yok".
- Exam score under each Brain on the ladder: not shown until a read for it exists.
- A P4 or P5 customer's own teams: no data for them yet, so their Brains show no strip.
