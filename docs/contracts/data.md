# Contract 1: the shape of the data

The tables are in `db/migrations/0001_core.sql`. That file is the contract. This page says what the tables mean and which rules no code may break.

## The words

| Word on screen | Table | What it is |
|---|---|---|
| Brain | `brain` | A sealed container. Kinds: `own` (exactly one), `company`, `sector` (public facts only) |
| Source | `record` | A page, file or note, kept exactly as it arrived. Never edited |
| Passage | `passage` | The exact span of a record that a claim rests on |
| Thing | `thing` | Something claims are about: an organisation, a role, a project, a system |
| Claim, a dot | `claim` | One statement with a kind, an origin, a grade and a date |
| Line | `claim` with kind `relation` | "A funds B". A line is a claim, so it has a source and can be opened |
| Tie | `claim_tie` | How claims act on each other: closes, scores right, scores wrong, clashes, rests on |
| Run | `task` | One piece of work for one worker. The table is also the queue |
| Step | `run_step` | One thing a worker did, with its cost. The event log |
| Queue item | `queue_item` | Something that waits for a person |

## Claim kinds

`fact`, `quote`, `signal` (from sources). `guess`, `idea`, `gap` (ours). `need`, `ask`, `promise`, `objection`, `decision` (from meetings). `lesson`, `wish` (our own Brain). `relation` (a line).

On the cloud: a fact is a solid dot, a quote or meeting claim a square, a guess a small ring, a gap a hollow ring, a source a hollow square.

## Rules

1. **Sealed.** Every query names a Brain. Code reads and writes knowledge tables only through one data module per service, and every function in it takes a `brain_id`. Reading across Brains is allowed only from the own Brain into `thing.opens_brain`, and only for names and counts.
2. **Nothing is deleted.** To correct a claim, write a new one with `replaces` and set the old one to `superseded`. To close a gap, add a `closes` tie. Merging things sets `merged_into`.
3. **No claim without proof.** A worker's fact, quote, signal or relation must carry `record_id` and `passage_id`. The database refuses it otherwise. Guesses, ideas, gaps and lessons carry `rests_on` ties instead.
4. **Origin is always known.** `worker`, `hand`, `meeting`, `share_link` or `import`. A worker's claim also carries the worker's name and card version.
5. **Us or room.** `seen_by = 'room'` may appear on a shared screen or a share link. Guesses, ideas, objections, prices and every claim in a `us_only` section are `us`.
6. **People.** Roles and public statements only. No private details. A person is never merged on a name alone.
7. **Proposed first.** Anything from a share link, and anything a worker's card marks "a person signs", is written with state `proposed` and a `queue_item`. It turns `live` only on a yes.
8. **Ids only in tasks.** `task.input` holds ids, never content.

## Who writes what

| Table | Record service (Python) | Access service (TypeScript) |
|---|---|---|
| `record`, `passage` | writes (intake, parsing) | reads, and creates `record` rows for typed notes |
| `thing`, `claim`, `claim_tie` | writes when reading files | writes (workers, hand edits) |
| `task`, `run_step`, `worker_beat` | takes `intake` tasks, writes its steps | everything else |
| `queue_item` | creates `sort` items | everything else |
| all other tables | reads | writes |

## Changing this contract

Open a task on `docs/board.md` named "contract change", say what and why in three lines, and wait for the coordinator. A new numbered migration is added, old ones are never edited.
