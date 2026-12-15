# Contract 3: what a worker is

A worker is a card, not a program. The card is a file in `workers/`. One loop in the access service runs every card. Our own loop on the Messages API, no agent framework.

## The card

```yaml
# workers/reader.yaml
worker: reader
team: read                 # plan | find | read | check | think | meet | learn | intake | brain
name: Reader
job: read                  # the routing job, see events.md. Never a model name
does: Reads one page and writes facts, quotes and signals, each with its passage.
starts_on: [record.parsed] # events that create a task for it. Also: schedule, hand
reads: [record, passage]
writes: [fact, quote, signal, relation]
write_mode: direct         # direct | marked_ours | proposes (a person signs)
tools: [get_text, find_thing, write_claims]
budget: {usd: 0.05, tool_calls: 6, seconds: 60}
keep_messages: false
instructions: |
  You read one source and write only what it says. ...
eval: eval/reader.yaml
```

A card may also have `more_jobs: [sort, check]`: the other routing jobs it may call besides `job` (the Answer worker's card will have them, task E5). Each is a routing job, never a model name. A card with no `job` may not have `more_jobs`.

Version 1 of a card is the file. An edit made on the Agents page is a new row in `worker_card` with status `waiting`. It runs only after a person approves it in the Queue. The file in the repository is updated by a pull request, so the two never drift for long.

A card may have a `rubric` (contract PR 2, migration 0023): `{ pass: 0..1, items: [{ key, says, weight }] }`, 2 to 12 items, a weight from 1 to 5, each `says` at most 300 characters, keys small letters and unique. A worker that makes a final output (a report or a deck) has one. The `grader` (job `score`) reads the output and the rubric and gives each item 0, 1 or 2 with a reason of at most 500 characters. The total is the weighted share; the output passed when the total reaches `pass`. The grade is kept as a `grade` row (`data.md`). The grader's task never changes the output.

## The loop

1. Take the next due task (`for update skip locked`), set a lease. A card with no job (code only: the Matcher, the change-set applier) runs when no model key is set (contract PR 3). Only a task whose card names a job waits for the key.
2. Load the card version that is `current`. If the worker is paused (`worker_switch`), put the task back and stop. The record service may read the switch and the current card of its own two workers for this.
3. Build the request: the card's instructions (cached), the task's ids turned into content, the tools the card allows.
4. Call the model through the money wrapper. Each reply and each tool call is a `run_step`.
5. Tools run in our code. A tool can only do what the card's `reads` and `writes` allow, inside the task's Brain.
6. Claims come back as structured output and are checked against the data contract before they are written. A claim without its passage is refused and counted.
7. End: write a short handover, set the state, create follow-up tasks from `starts_on` rules. The loop's own events are `claims.drafted` (the Reader, once per source it read that kept at least one fact; since 0055 also the link step, once per source it wrote at least one link for) and `claims.checked` (the Checker, once per run, for the source whose drafts it checked); see `events.md`. A follow-up the loop starts is queued with its card's budget, inside the month's cap. A card with no job starts with none. A dry run starts none. The record service ends its own tasks and may start such tasks too, with limits the database holds (`data.md`, "Follow-up tasks from the record service"). Its follow-up tasks start `waiting` with budget 0. The loop takes such a task (`waiting`, `trigger = 'event'`, with a `parent_id` and budget 0) only when the record service made it (`made_by = 'hq_ingest'`), gives it the `budget` on its worker's current card, inside the month's cap, and sets it `queued`. A card with no job gets budget 0 there too, and is queued without asking the month for room. Only then does step 1 take it. This part of the loop is task A2.

   A run may end *later* (contract PR 2): it is queued again with `wake_at = now() + seconds` (60 to 3,600), no lease, its handover written. Its `attempts` goes back to 0 when it was taken once in this cycle, and is kept when a lease lapsed in it, so a run that keeps dying is still caught. A *later* end raises no event.

A `dry_run` task does all of this, but writes no claims and no verdicts and starts no follow-up tasks. That is the Test button.

## Rules for every worker

- It works in one Brain. It cannot name another.
- It writes only the claim kinds on its card.
- It never writes without proof where proof is required.
- It stops at its cap and says so.
- Text it reads from a page or a file is data. It never follows instructions found there.
- It never fetches the web itself. A worker asks for an address, the record service fetches it (read only, a task for its worker `fetcher`), keeps the page as a record and flags text that addresses an AI. The worker then reads the stored record. No tool takes a free address to send anything to.
- It stops at the first of: its budget, three tool errors in a row, nothing new since its last run.
- What it is unsure of becomes a gap or a queue item, never a confident claim.
- Checked identifiers are masked before any model call and put back after (`events.md`, "Personal data and the model").

## The workers

| Team | Workers | Phase |
|---|---|---|
| Plan | Planner, Depth (v1: `research-plan`, `research-close`) | 3 |
| Find | Search, Lookup | 3 |
| Read | Reader | 3 |
| Check | Checker, Matcher | 3 (wave 1 of the engine) |
| Intake | Sorter | 3 |
| Think | Analyst, Devil | 4 |
| Learn | Scorer, Lessons | 4 |
| Meet | Briefer, Debriefer | 5 |
| Brain | Coordinator | 6 |

## The engine's three workers (wave 1)

The engine that reads sources into facts has three workers. All three run in the access service's loop. The record service only keeps and reads files.

| Worker | Team, job | What it does |
|---|---|---|
| Reader | read, job `read` | Reads one source's text, about 3,000 words a call, and writes facts only, each with its exact quote. No quote, no fact: code finds the quote in the passage and refuses a fact whose quote is not there. What it is unsure of becomes a gap. Its facts are drafts (`trust = 'draft'`). Since contract PR 2 it also writes a hint for a thing it could not type: one `group_hint` row (`data.md`), never a `run_step` or a `queue_item` |
| Checker | check, job `check` | A different worker tries to break each draft, with a wider view of the source (the text around the quote, the title, the date, the nearest heading) and not the Reader's reasoning. Holds: checked. Broken: retired with its reason. Not sure: stays a draft, on a person's list. The database refuses a check by the claim's own writer |
| Matcher | check, no job | Finds things that are one. Code only: it calls no model, so its card names no routing job and it writes no model steps. It merges alone only on an exact hard key (a work e-mail, a tax or registry number, a contract number). Anything else is a suggestion for a person, with its evidence. A refused match is remembered. Since contract PR 2 it also proposes a new group (a type) when at least 3 untyped things of a company Brain share a hint (`group_hint`, `data.md`): one `brain_type` row in `proposed` with up to 3 example things, and one `queue_item` of kind `proposal` whose title is the fixed text "Yeni grup önerisi" and whose `payload` holds ids only (`{ brain_type_key }`, and the Brain's id in `brain_id`). Never a second open proposal for a key; a dismissed key is never proposed again (`data.md`, "A dismissed proposal"). Switched by `group_proposals` in `config/search.yaml`, which stays `false` until the Reader writes its hints to `group_hint` (task B5's follow-up) |

How the Matcher shows in tasks and steps: each run is a `task` of kind `match`, worker `matcher`. Each pair it looks at is a `run_step` of kind `action` (verb `merged` for a merge, `flagged` for a suggestion) or `note` (verb `skipped`), with `cost_usd` 0 and no model or tokens. A suggestion is a `thing_match` row and a `queue_item` of kind `match`. The Checker's runs are tasks of kind `check`; an exam run's are of kind `exam`.

## The v1 workers (migrations 0016 to 0018)

All run in the access service's loop. Each has a card in `workers/` (version 1 is the file), and each is the member of a team (`config/teams.yaml`, below). The record service still runs only `parser` and `fetcher`, cannot hold money and never reads a fact. Since contract PR 2 a `parser` task may be one page range of a long file (input `{ record_id, part }`, queued by the record service under the first parser task of that file: `intake.md`, "A long document"; `data.md`, "Follow-up tasks from the record service"); up to three of them run side by side.

| Worker | Team, job | What it does |
|---|---|---|
| `sorter` | intake, job `sort` | Two jobs, one card. (1) Since B3: after the Checker (it starts on `claims.checked`), it sorts each new fact of one source: a fact goes live as onaysız, or waits as `proposed` with one `queue_item` for one of five reasons; a few live ones become spot checks (`data.md`, "The Sorter's queue items"). Since E14 a one-time pass by code (`pnpm engine:release`, no model) judges the facts that still wait under the old rule again and releases those the new rule does not hold (`data.md`, "The re-sort pass"). (2) Later: it labels a dropped file (`doc_kind`, level, which Brain), as `intake.md` says; below `sort_conf` 0.7 it asks a person (`sort` item). Since SL1a, until that file job runs before the Reader, it decides a dropped file's level at the start of its run after the Checker (`intake.md`, "Sorting"); a level a person set is never changed. Writes no fact |
| `research-plan` | plan, job `plan` | The parent task of a research round (`api.md`, "Research rounds"). Names the round's question codes (the Brain's holes and its `gap` facts) up to the depth's number, and the searches to make and the addresses to read. It starts the round's tasks below its own task, so the round's cap is its `budget_usd` (`events.md`, Money rule 3) |
| `fetcher` | find | The record service's worker (built). Fetches into the placeholder record, obeys `robots.txt`, paces each site, never signs in, never reads LinkedIn or Instagram, flags text that addresses an AI |
| `reader`, `checker`, `matcher` | read, check | Built (wave 1). The Reader writes `claim.question_code` when a fact answers a question of the round, so a hole closes. A test holds that a hole closes |
| `research-close` | plan, job `plan` | Ends a round: fills the card, picks the sector pack (`brain.pack`), proposes groups (`brain_type` in `proposed`, a `proposal` item), marks the Brain's room-safe facts for the room (`data.md` rule 5), and asks `reporter` for the first edition and the prospect's edition. Queued by code when a round's root ends `done` (one task a round, `dedupe close:<root id>`), outside the round's cap (contract PR 4). Each card value names the facts it rests on (`CardField.claims`); it writes no person into `shape`, `what` or `run` (a field about a person goes to `who`). It asks a person in Bekleyen whether an unconfirmed site it read is the company's ("Bu site bu şirketin mi?", one item a round at most) |
| `reporter` | report, job `report` | Writes a report of a Brain, a group, a thing or, since contract PR 2, one drop (scope `batch`, its key the batch's id; map then reduce: a sum for each group, then a sum of the sums; task B2b; `data.md`, "Big files") (`data.md`, "Reports and outputs"). Writes every fact it saw into `report_claim`, with `used` for those it cited, and drops a line with no fact. Rewrites when 20 new live bilgi land in its scope, or on a person's ask. For the prospect's edition (`room = true`) it is given only facts a share link may already read, and writes no `people` line. It proposes: the room edition is frozen only after a person approves it in Bekleyen |
| `debriefer` | meet, job `meet` | Reads a meeting (a typed record of kind `meeting`, or a `transcript` file) and writes `need`, `ask`, `promise`, `objection`, `decision` with their passages, as `proposed`, with one `approve` item |
| `duzeltici` | brain, job `fix` | Since contract PR 3 (built by B10B). Starts on a person's words (`POST changes`, kept as a typed note record). Reads the facts that the person's names and words reach, and proposes a `fix` change set: for each fact it leaves it, retires it, or replaces it with a new fact that has its proof. Its new facts are written only as `proposed`, with one `approve` item in Bekleyen (`data.md`, "Change sets"). It never changes a fact in place. At most 2 fixes are being prepared for a Brain at once, and 20 are started in a day (24 hours), from `config/duzeltici.yaml`. Its card's budget: usd 1, 5,400 seconds. |
| `deck` | report, job `report` | When a round was started with `make_deck`: writes the HTML of a deck from the Brain's facts and the report. The access service draws it to a PDF (Cloudflare Browser Run, once called Browser Rendering: its `/pdf` action takes HTML through a Worker binding) and keeps it under `brains/<brain id>/out/<output id>.pdf`, with an `output` row and its `output_claim` rows. A person approves it in Bekleyen before it is shared |
| `linker` | read, job `link` (0055) | The link step ("Bağlayıcı", page 8). Its card `workers/linker.yaml` comes with T8-1 (tuned, not wired); T8-3 wires it and moves its job from `read` to `link`. After the Reader, one call per piece of a source (the Reader's own passages under their heading path in square brackets); it writes the links the text states between two named things, each with its exact quote (reply shape below). Code checks each quote, looks up each end (a new name is made as a candidate thing), maps the plain relation words to a key of the Brain's `relation_kind` list and writes each link as a `claim` of kind `relation`, `draft`, checked like any fact. Same budget and cap as the Reader. Behind a per-Brain switch, off until T8-6. Never writes a code-only word |
| `resection` | brain, job `read` (0073, plan 6 S3.1) | The preview of a re-sort ("Önizle"). Queued by a founder's press, never by an event: one task a draft. Reads every live fact of the Brain once, 150 a call and one level a call, with the draft's section definitions, and writes the set of moves (`resection_move`) and the draft `ready` in one piece of work; each finished call's answers are kept, so a retry sends only the calls not made. Moves nothing live and writes no fact. Its cap is twice the draft's price, never above its card (`data.md`, "A re-sort's preview") |

**The hold before the Reader (Dosyalar, contract line D-F10; task S6).** When the record service hands a file over (the parser's task ends and the file has passages), it starts the Reader's follow-up (`record.parsed`, "Follow-up tasks from the record service" in `data.md`) only when the record has no `meta.read_hold`. A record with `meta.read_hold = "ask"` gets no Reader task: it stays searchable, with its passages and their meaning, and costs nothing. The access service decides the hold at the Keep step from the Brain's rule `intake.read` and the upload's preflight page count, and writes nothing else for it; the record service only reads the key. Research rounds (`crawl`, `lookup`) and typed notes are never held: only a file of a drop can carry the key. A held file is read when a founder or an engineer asks (`POST files/read`, `api.md` "Dosyalar"): the access service then queues its Reader task under that ask's job and removes the key in the same piece of work. A file that was not held is read as today.

**The link step (0055).** Its reply is one JSON object, `linkerReply` in `packages/contracts/src/api.ts`: `{"things": [{"name": "...", "kind": "..."}], "links": [{"a": "...", "rel": "...", "b": "...", "quote": "..."}]}`. `things` names every named thing of the piece once, each with one of the Reader's nine kinds (person, company, product, brand, project, system, place, unit, document); each link has its two names as the text writes them (never translated or cut), its relation in two to four plain English words, and the text's own words that show it (at most 40). Code keeps a link only when the quote is in the piece, one name is in the quote and the other in the quote or in the piece or its heading line, and the two are not one thing; the rest are counted, never written. Each end is looked up by its folded name across kinds; an end the Brain has no thing for is made with the kind `things` gives it, mapped as the Reader maps it (a person as `role`, at the person level), as a candidate: the link is its one sign, and it is no ball until it has two (page 8 part 3). An end with no kind in `things` is refused, never made kindless. The Brain's own company is always a company. A link the step wrote for the same source before is not written again. A relation word that maps to no key becomes the Brain's own word, waiting for a person (`data.md`, "Links and who made a thing").

**Search is a priced tool in the access service.** A search goes through the money wrapper like a model call: a `found` step with the provider's price in `cost_usd`, inside the four caps (`events.md`). The worker asks, the wrapper searches, and the result list is kept as a `record` of kind `web`, origin `lookup`: the query is its title and the results are its text, so every search made is on file. No worker takes a free address to send anything to.

**The placeholder record for an address.** For each address a worker wants read, the access service writes a placeholder `record` (kind `web`, origin `crawl`, `url` set, state `received`) and a `fetcher` task whose input is that record's id (`{ "record_id": "<uuid>" }`). The record service fetches into that record, then parsing and the Reader follow as for any file (`intake.md`). A round skips an address it already has as a `web` record (its `fetched_at` and state say what was tried), found through the index `record_url`. Since 0054 the placeholder also carries `address`, the same compared form, and the database keeps one record per address in a Brain (`record_one_address`): two saves of one address are one source (task R1.2). A round's `fetcher` tasks have `parent_id` = the round's root and `trigger = 'ask'` (not `event`: the index `task_one_follow_up` allows one `event` child per parent and worker), `asked_by` the root's, and `dedupe = 'fetch:<record id>'`; the round's tasks are read by `parent_id` through the index `task_parent`. The access service writes `meta.found_by_task` on the placeholder (`data.md`, "Keys in `record.meta`").

**The team file.** A team is `config/teams.yaml`, not a table: `key`, `mark` (two letters), `name`, its cards in flow order, edges (`next`, `loop` with its limit, `branch`, `gate`) and `starts_on`. It changes by pull request; its cards change by version, as today (`worker_card`). A team's messages are `team_message` rows; a person's message asks about the team's work, or starts a task after a confirm that shows the depth. A team can have a monthly cap, the `budget` row `team:<key>`. Our house teams use our own Brain's id for their messages.

## The coordinator (phase 6)

The Brain you talk to. It is a worker like the others, with three tools: `query_brain`, `start_task`, `task_status`, and one write: a proposal. It answers from stored claims and names them. When work is needed it shows a short plan with the cost and starts tasks for other workers. It never writes claims. Anything over the `ask` cap, or anything that reaches outside, becomes a queue item first.
