# Contract 2: the event log and the money

One log serves four needs: the Live page, the strip, the worker pages, and cost tracking. It is the `run_step` table. There is no second log.

## A step

Every single thing a worker does writes one `run_step` row: a model call, a tool call (search, fetch, parse), an action (wrote claims, opened a queue item), or a note (stopped, skipped).

| Field | Rule |
|---|---|
| `verb` | One past-tense word from the list below |
| `target` | What it worked on: an address, a file name, a thing. Never content |
| `state` | `ok`, `failed`, `skipped` (a rule said no), `blocked` (the site said no) |
| `model`, `tokens_*` | Exactly as the provider returned them. Empty for tools |
| `cost_usd` | Tokens times `model_price` on the day of the call. Tools with a price (search) write their price |
| `claims` | How many claims this step wrote |
| `ms` | How long it took |
| `message` | The request and reply, kept only when the worker's card says `keep_messages: true` |

Verbs: `queued`, `found`, `fetched`, `read`, `wrote`, `guessed`, `doubted`, `checked`, `flagged`, `merged`, `sorted`, `asked`, `scored`, `learned`, `briefed`, `stopped`, `skipped`, `failed`, `ran`.

## Alive

A worker that is working rewrites its `worker_beat` row every 5 seconds with its state and current target. No beat for 60 seconds means stuck: the screen shows it and offers Restart. A task whose lease ran out is picked up again by the next runner.

## Live

The access service sends new steps to the browser as server-sent events at `GET /api/live`. While a browser is connected it reads the steps newer than the last one it sent, about once a second, by `(at, task_id, n)`. The browser itself never polls: the strip and the Live page read only this stream plus `worker_beat`. A database trigger also announces every step on the channel `live`. Where the database connection allows listening (a laptop, a plain server) the service may use it to wake up sooner. Through Hyperdrive it does not rely on it.

## Money

1. **One door.** Every model call goes through one wrapper in `services/access/src/model/`. It picks the model from `model_route` by job, checks the caps, calls the provider, and writes the `run_step` with tokens and dollars before it returns. Code that calls a provider anywhere else fails review.
2. **Prices are data.** `model_price` is filled from the provider's price page with a date. Never from memory.
3. **Caps.** Before every call the wrapper checks three caps: the worker's own (`budget` in its card), the run's (`task.budget_usd`), and the month's (`budget` table, scope `month`). Over a cap, the step is written as `skipped` with the reason, the task stops, and a `spend` item goes to the Queue.
4. **Routing.** A worker's card names a job (`read`, `check`, `plan`, `guess`, `argue`, `meet`, `score`, `sort`, `answer`, `coordinate`), not a model. `model_route` maps job to model. Changing a row in Rules changes every worker with that job.
5. **Cheaper by design.** Long shared instructions are cached. Reading that can wait overnight goes through the batch door at half price. The cheap model reads, the strong model judges.
6. **What the screens show.** Top bar: this month against the cap. Brains: cost per Brain. Agents: cost and runs per worker. Live: cost of the run so far. All are sums over `run_step`.

## Tests every change must keep green

- A call over a cap writes no provider request.
- Every provider reply has exactly one `run_step` with a cost above zero.
- The sum on the top bar equals the sum of `run_step.cost_usd` for the month.
