# Contract 2: the event log and the money

One log serves four needs: the Live page, the strip, the worker pages, and cost tracking. It is the `run_step` table. There is no second log.

## A step

Every single thing a worker does writes one `run_step` row: a model call, a tool call (search, fetch, parse), an action (wrote claims, opened a queue item), or a note (stopped, skipped).

| Field | Rule |
|---|---|
| `verb` | One past-tense word from the list below |
| `target` | What it worked on: an address, a file name, a thing. Never content |
| `state` | `ok`, `failed`, `skipped` (a rule said no), `blocked` (the site said no) |
| `reason` | Since contract PR 2 (0019): one code of `REASON_CODES` (`values.ts`) for a step that failed, was skipped or was blocked, written by whoever writes that step. Empty for any other step. It is the code the screens show (Sorunlar, the trace) |
| `model`, `tokens_*` | Exactly as the provider returned them. Empty for tools |
| `tokens_cache_write` | Cache writes that last 5 minutes |
| `tokens_cache_write_1h` | Cache writes that last 1 hour. They cost more. Writes the provider did not split by time count here, as the dearer kind. Until task A1c the access service still puts every cache write into `tokens_cache_write` and leaves this one empty. So in steps written before A1c, `tokens_cache_write` holds both kinds, and the split is right only from A1c on |
| `cost_usd` | Tokens times `model_price` on the day of the call. Tools with a price (search) write their price |
| `claims` | How many claims this step wrote |
| `error` | A line for a person, in plain words. It is never sent where it could carry Brain words: it holds no fact text, quote, thing name, file name or area name. `reason` is the code the screens show (Sorunlar, the trace) |
| `ms` | How long it took |
| `message` | The request and reply of a model step, kept only when the card says `keep_messages: true`. A `note` step may hold keys, ids and counts in `message` (a round's pass and its question keys, say), never knowledge text: `run_step` is not sealed and goes to every screen |
| `call_id` | The id of the model call the step belongs to, made by the wrapper once per call. A task has at most one step per call id. Empty for every other step, and for steps written before migration 0005 |

A `found` step that is a search carries the search's price in `cost_usd` (v1): search is a priced tool in the access service, so it is a step with a cost like a model call, and it counts in every cap. The query is its `target`; the result list is kept as a `record` (`worker.md`).

Verbs: `queued`, `found`, `fetched`, `read`, `wrote`, `guessed`, `doubted`, `checked`, `flagged`, `merged`, `sorted`, `asked`, `scored`, `learned`, `briefed`, `stopped`, `skipped`, `failed`, `ran`.

## Events that start work

An event is a name in a card's `starts_on`. When a task ends, it may raise one, and every other worker whose current card names it may get a follow-up task with the same ids as input (`worker.md`, step 7 of the loop). None is started for a paused worker, a worker already in the chain of tasks that led here, a card with a job and no budget, or when the month has no room. An event is not a `run_step`: the new task is the trace. `record.parsed` is the record service's (`data.md`, "Follow-up tasks from the record service"). The loop raises these two:

| Event | Who sends it | When | Starts today |
|---|---|---|---|
| `claims.drafted` | The Reader; since 0055 also the link step (`linker`) | Once at the end of each run that read a source and kept at least one fact (the link step: wrote at least one link). A run that kept none raises nothing. Input `{ record_id }` | The Checker (and, for the Reader's, the link step) |
| `claims.checked` | The Checker | Once at the end of each run, for the source whose drafts it checked, also when it checked none (no drafts left, or its model calls failed). Input `{ record_id }` | The Matcher, the Sorter |

A run that fails or is stopped, and a dry run, raise none. A round's close is not an event: `research-close` is queued by code when a round's root ends `done` (`worker.md`, contract PR 4).

**Jobs.** `report` is a job since v1 (`ROUTING_JOBS`, G1): the `reporter` and the `deck` worker name it, and `config/models.yaml` routes it (`report: claude-sonnet-5-5`). `search` is a job since contract PR 2: a web search goes through the money wrapper under it (`config/web-search.yaml`, `claude.job`), routed to the same small model as `read`. A search's own price stays in that file, per engine, with its date. `link` is a job since 0055 (page 8, T8-2): the link step (`linker`) names it, and `config/models.yaml` routes it to the model `report` names, the one T8-1 met the link gate on.

## Alive

A worker that is working rewrites its `worker_beat` row every 5 seconds with its state and current target. No beat for 60 seconds means stuck: the screen shows it and offers Restart. A task whose lease ran out is picked up again by the next runner.

The sweep that releases the holds of a runner that is gone (Money rule 3) leaves a task alone while it has a request out at the batch door (`model_batch`, `data.md`): for up to 24 hours from when the request was sent, because the provider still has it. Its step, written when the batch ends, takes its hold back.

## Live

The screen asks `GET /api/live?after=<cursor>` about once a second (see `api.md`). The access service answers with the steps written since then. The strip and the Live page read only this and `worker_beat`.

Every step gets a number when it is written: `run_step.seq`. The numbers only go up. The cursor is the highest number the screen has got so far.

One thing can go wrong. Two workers write at the same moment, and the step with the lower number is saved a moment after the step with the higher one. A reader that looked only past its cursor would never see it. So the cursor also carries how many steps had numbers in the 500 numbers behind it, and which step sits at its top (`api.md`). On every call the access service counts that range again. When the count is the same, it sends only the steps past the cursor, which is usually nothing. When the count went up, a step was saved late there, so it sends the range again, and the screen drops any step it already has, by `seq`. The count in the cursor is taken in the same statement as the steps sent with it, so a step saved between two reads is never counted without being sent. When the step at the cursor's top is gone or is another step (the database was made again or restored), the answer says `reset` and the screen starts its list again. A step is written in a short piece of work of its own, so it is never saved long after it got its number. A step saved more than 500 numbers late is still missed.

Asking back writes no new kind of step and no event. A question back is seen by reading the answer. A tap writes no step. Nothing about a person stopping an Ask is here: Ask has no stop.

Nothing announces steps on a database channel. Every account that can connect to the database can listen to a channel, also the one for share links. Migration 0002 took the announcement out.

## Money

1. **One door.** Every model call goes through one wrapper in `services/access/src/model/`. It picks the model from `model_route` by job, checks the caps, calls the provider, and writes the `run_step` with tokens and dollars before it returns. Code that calls a provider anywhere else fails review.
2. **Prices are data.** `model_price` is filled from the provider's price page with a date. Never from memory.
3. **Caps.** Where the `budget` table has the scope `total`, it is checked first (below). Then, before every call, the wrapper checks four caps: the worker's own (`budget` in its card), the run's (`task.budget_usd`, and for a research round the round's cap, below), the team's (`budget` table, scope `team:<key>`, dollars a month, v1; a worker with no team cap is checked against the other three), and the month's (`budget` table, scope `month`). Over a cap, the step is written as `skipped` with the reason and a `spend` item goes to the Queue. A1.1: over a cap a person can raise from that item (the run's, the round's: `RAISABLE_CAPS`), the task waits for the person on it (`person`, reason `cap`; api.md, "Jobs"); over any other, the task stops with `stop_reason = 'cap'`.
   - **A research round's cap (contract PR 2).** A round's cap is no longer a named run. A round is its root task (worker `research-plan`, kind `research`, no `parent_id`) and every task below it by `parent_id`. Its cap is the root's `budget_usd`, set from the budget row `run:<depth>` when the round starts, so it never changes under a running round. The wrapper counts spent plus held over the root and every task below it. Named runs stay for other uses (`config/runs.yaml`).
   - **The total (test copy).** The most a database may ever spend, in dollars, over all months: the budget row `total`. It counts every step, every hold, every billed call whose step was lost, and what an erase took away with its steps, so erasing never makes room. Only a change of the row makes room, never a new month and never a tap in the Queue. With `HQ_TOTAL_NEEDED=on` a database without that row makes no paid call. The live HQ has neither the row nor the setting. Which number the test copy has: `test-copy.md`.
   - **A run of a customer's team (0101)** goes through the same wrapper and the same lock. Its caps are the run's own limit, its product's month, the month and the total. Its money counts in the last two without a name, and a cap it reaches stops the run and opens no item in the Queue. More: `data.md`, "A run on a case".
   - **A cheap check first.** Before anything is sent, the wrapper asks whether even the smallest possible bill (`max_tokens` at the cheaper output price, no input) would pass a cap. If so, it refuses at once and sends nothing.
   - **Then the count.** When the cheap check passes, the request is sent to the provider's token counter, which is free. So the provider sees the request even when the call is then refused at its worst case. A call refused after counting was still counted: that is the price of knowing its size.
   - **Holds.** When the worst case fits, it is held in `task.held_usd` from just before the call is sent until its step is written. The caps count money spent plus money held, so calls at the same moment cannot pass a cap together. Then the step's real cost goes into `task.spent_usd` and the hold goes.
   - **A hold at the batch door (CA4).** A request sent by batch keeps its hold while its batch is out, up to 24 hours, also while its task waits and its runner is gone. Its row in `model_batch` says how much it holds (`data.md`). When the batch ends, each request's step is written and its hold goes, as for any call.
   - **A hold with no step.** If the step of a billed call cannot be written, the task is set to `failed` with a handover that says what was billed, and its hold stays counted: in its run for good, and in the month its step was lost.
4. **One attempt per call.** A step is written once per call: a retry of the same call writes nothing and moves no money. A call is sent once. Neither the provider's library nor the wrapper sends it again by itself, also not after a timeout. A failed call is a `failed` step, and whoever asked decides whether to ask again. Its cost depends on how it failed:
   - **Refused.** The provider itself answered with an error status (4xx or 5xx) and its own error body. An error page from a gateway in between (a 502, 504 or 524 with an HTML body, say) is not a refusal: the call may have reached the model. Cost 0, and the hold goes.
   - **Maybe billed.** Anything else: a timeout after the request was sent, a lost connection, or a reply cut after a 2xx status. The provider may have billed it, so the step costs the whole hold (the worst case), and its reason says "may have been billed". The hold moves into `spent_usd` like any cost, so the caps and the screens count it. Asking again is a new call, with its own caps check and its own step.
   - **Inside a batch (CA4).** A request that expires or errors inside a batch counts as refused, cost 0, unless the provider bills it. (The provider's batch page, read 2026-12-10: errored, canceled and expired requests are not billed.) A request that succeeded costs its tokens at the batch price. A send whose answer was lost, or a request with no result when its batch ended, is maybe billed.
5. **Routing.** A worker's card names a job (`read`, `check`, `plan`, `guess`, `argue`, `meet`, `score`, `sort`, `answer`, `coordinate`, and since V1 `meaning` and `report`, and since contract PR 2 `search` and since contract PR 3 `fix`), not a model. `model_route` maps job to model. Changing a row in Rules changes every worker with that job. The job `meaning` calls the meaning server on our own machine, not the provider: its price is 0, it holds no money, and its step has the verb `ran`. A full cap refuses it like any other call, and then the step is `skipped`.
6. **Cheaper by design.** Long shared instructions are cached. Reading that can wait overnight goes through the batch door at half price, for a Brain whose contract allows it. The provider keeps a batch's results 29 days, and batches are not zero-data-retention eligible: so the door is on only for the Brains on `batch_brains` (empty in the repository), and only for a drop of more files than `batch_lane_from_files` (`config/search.yaml`; `data.md`, "Money in a task"). The cheap model reads, the strong model judges.
7. **What the screens show (v1).** There is no running money in the top bar or the strip. Money shows in a task's trace (folded, `GET /api/tasks/:id`) and in Analiz (money per week, `GET /api/teams/:team/analysis`, and `GET /api/month`). Sums are over `run_step.cost_usd`, never `task.spent_usd` or `task.held_usd`. Money fields go only to the roles `founder` and `engineer`; any other role and every share link gets `null` (`api.md`, "Phase 4: v1"). A test holds it.

## Personal data and the model (contract PR 3)

Written by task G6, on esad's yes of 6 Dec 2026, 3:57 PM Istanbul ("ok for storage, personal data and wordings"). Two rules guard what a model provider may read: checked identifiers are masked in every Brain, and a Brain may hold level 3 back whole.

**Masking checked identifiers** (contract PR 3, change 18; the masking job builds it).
1. **What is masked.** Every request to a model provider that carries Brain text (a passage, a fact, a title, a file's first page, a person's words) has its checked identifiers masked: each `PII_KINDS` value that a finder found and its check passed. In a passage these are its `passage.pii` spans. In any other text the access service runs the same finders at the send. Masking is always on, in every Brain. It is not a switch.
2. **How.** The money wrapper (`services/access/src/model/`, the one door) replaces each value with a placeholder `[[<kind>-<n>]]` (`n` from 1 in each call; the same value in one call gets the same placeholder; `PII_PLACEHOLDER` and `piiPlaceholder` in `values.ts`). The card's own instructions are ours and are not masked.
3. **Put back.** The wrapper puts every placeholder it sent back to its value in the reply, and in every tool call, before any code reads them. So a quote is checked against the passage with its real text. A placeholder the call did not send stays as written. A fact whose text still holds a placeholder after the put-back is refused and counted, like a fact without its quote.
4. **Never stored.** The values and their placeholders live only in the memory of one call. A `run_step.message` (kept only with `keep_messages: true`) holds the masked request and the reply as it came, never the values.
5. **Not masked:** the job `meaning`, which runs on our own machine and sends nothing to a provider.
6. **A web search** whose query holds a checked identifier is not sent: its step is `skipped` with the reason `held_back`.

The finders in the access service (a TypeScript copy of `reader/personal.py`, with one shared sample file that both must agree on) are the masking job's, not this contract's.

**Hold back level 3** (`brain.hold_level3`, default off, set per Brain). While it is on, no text of level 3 or more of that Brain goes to a model provider: no passage, fact, thing name or file text whose level is 3 or more. Every model call states the highest level of the Brain text it carries. A call that states no level is treated as the highest level (4), so in such a Brain it is held back like any other; only a call that states a level below 3 is sent. The wrapper refuses a call whose level is 3 or more in such a Brain: its step is `skipped` with the reason `held_back`, nothing is sent and no money moves. The reads that build a request leave such text out first, so a run goes on with what it may send. The switch is read in the same piece of work that builds each request: turning it on stops the next send. It does not take back what was sent before. The job `meaning` is not held back (it never leaves our machine). The call that sets it is `POST privacy` (`api.md`, "Personal data and the model").

**What it means in practice.** A file from outside is level 3 until it is sorted (`intake.md`). So in a held Brain the Sorter sends no file text: a file is labelled by the rules or by a person. A held passage stays tier 1: kept, found by words and by meaning, never read into facts. Facts about people (level 3) are not sent, so a report or an answer of a held Brain says nothing about people.

## Tests every change must keep green

- A call over a cap writes no provider request.
- Every provider reply has exactly one `run_step` with a cost above zero.
- The month's figure in Analiz equals the sum of `run_step.cost_usd` for the month.
- A call over a team's cap writes no provider request, as for the other three.
- A call over the total writes no provider request, also in a new month, after an erase, and with several calls at one moment.
- Where a total is needed and none is set, no paid call is made.
- A round's tasks together never pass the round's cap.
- With `hold_level3` on, no provider request holds text of level 3 or more of that Brain. (From the switch's job, contract PR 3.)
- With `hold_level3` on, a call that states no level is not sent: its step is `skipped` with the reason `held_back`, and no money moves. A call that states a level below 3 is sent. (From the switch's job, contract PR 3.)
- No identifier in a passage's `pii` reaches a provider request; the reply's placeholders are put back before a fact is checked. (From the masking job, contract PR 3.)
