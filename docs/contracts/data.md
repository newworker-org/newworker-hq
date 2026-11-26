# Contract 1: the shape of the data

The tables are in `db/migrations/`. Those files are the contract. This page says what the tables mean and which rules no code may break.

## The words

| Word on screen | Table | What it is |
|---|---|---|
| Brain | `brain` | A sealed container. Kinds: `own` (exactly one), `company`, `sector` (public facts only) |
| Source | `record` | A page, file or note, kept exactly as it arrived. Never edited |
| Passage | `passage` | The exact span of a record that a claim rests on |
| Thing | `thing` | Something claims are about: an organisation, a role, a project, a system |
| Claim, a dot | `claim` | One statement with a kind, an origin, a grade, a level, and the period it was true |
| Line | `claim` with kind `relation` | "A funds B". A line is a claim, so it has a source and can be opened |
| Tie | `claim_tie` | How claims act on each other: closes, scores right, scores wrong, clashes, rests on |
| Run | `task` | One piece of work for one worker. The table is also the queue |
| Step | `run_step` | One thing a worker did, with its cost. The event log |
| Queue item | `queue_item` | Something that waits for a person |

## Claim kinds

`fact`, `quote`, `signal` (from sources). `guess`, `idea`, `gap` (ours). `need`, `ask`, `promise`, `objection`, `decision` (from meetings). `lesson`, `wish` (our own Brain). `relation` (a line).

On the cloud: a fact is a solid dot, a quote or meeting claim a square, a guess a small ring, a gap a hollow ring, a source a hollow square.

## Rules

1. **Sealed, in the database.** The knowledge tables (`record`, `passage`, `thing`, `claim`, `claim_tie`, `section_summary`) carry row policies that are forced on every role. A transaction first picks its role with `SET LOCAL ROLE` and names its Brain with `set_config('hq.brain', id, true)`. No Brain named means no rows. Code does this in one data module per service, and every function in it takes a `brain_id`. A claim cannot cite a record, a passage or a thing from another Brain: the database refuses it. Names and counts of other Brains come from the `brain` table, never from a knowledge table. The proof is `db/probes/seal.sql`, which runs in `pnpm check`.
2. **Nothing is deleted.** To correct a claim, write a new one with `replaces` and set the old one to `superseded`. To close a gap, add a `closes` tie. Merging things sets `merged_into`.
3. **No claim without proof.** A worker's claim must carry the passage it rests on, and the record that passage is part of. The database refuses it otherwise. The exceptions are the kinds that are our own thinking: guesses, ideas, gaps and lessons carry `rests_on` ties instead. A claim typed by a person (`origin = hand`) needs no document: its proof is who said it and when.
4. **Origin is always known.** `worker`, `hand`, `meeting`, `share_link` or `import`. A worker's claim also carries the worker's name and card version.
5. **Us or room.** `seen_by = 'room'` may appear on a shared screen or a share link. Guesses, ideas, objections, prices and every claim in a `us_only` section are `us`.
6. **People.** Roles and public statements only. No private details. A person is never merged on a name alone.
7. **Proposed first.** Anything from a share link, and anything a worker's card marks "a person signs", is written with state `proposed` and a `queue_item`. It turns `live` only on a yes.
8. **Ids only in tasks.** `task.input` holds ids, never content.
9. **Levels, and no default.** Every record, passage, claim and summary has a sensitivity: 1 public, 2 internal, 3 personal data, 4 secret. A record must state its level. A dropped file is 3 until it is sorted. A passage takes its record's level. A claim takes the highest of its record's level and its section's floor (People is 3), and our own thinking is 2. The database fills these in, so no writer can state less than the source has.
10. **Share links are capped in the database.** A share link reads through the role `hq_share`. Its policies let it see one Brain (the link's own, found from the token), level 2 at most, live claims with `seen_by = 'room'`, in the sections the link lists. Because People is level 3, a share link can never show it. An expired, revoked or made-up token sees nothing.
11. **When it was true.** A claim carries `true_from`, `true_to` and `date_basis`. `created_at` is when the Brain learned it. Five rules set the period: a date stated in the text is used as written (`stated`). A relative date such as "last week" is resolved against the document's date, never against today (`relative`). A present-tense statement with no date starts at the document's date (`assumed`). A document with no date takes the file's own date and a low grade (`file`). A date is never guessed from an unrelated event. A newer claim closes an older one by setting its `true_to`. Nothing is deleted.

## Who writes what

| Table | Record service (Python) | Access service (TypeScript) |
|---|---|---|
| `record`, `passage` | writes (intake, parsing) | reads, and creates `record` rows for typed notes |
| `thing`, `claim`, `claim_tie` | no access: the role `hq_ingest` cannot read or write them | writes (workers, hand edits) |
| `task`, `run_step`, `worker_beat` | takes `intake` tasks, writes its steps | everything else |
| `queue_item` | creates `sort` items | everything else |
| all other tables | reads | writes |

## Database roles

| Role | Used by | May |
|---|---|---|
| `hq_app` | access service | read and write knowledge in the named Brain. Never delete |
| `hq_ingest` | record service | read and write `record` and `passage` in the named Brain. Take intake tasks |
| `hq_share` | access service, for a share link | read what rule 10 allows. Write nothing but `share_open` |
| `hq_maint` | erase and dumps | read every row, delete. Used by named jobs only |

None of them can sign in. A service signs in with its own login role and steps into one of these per transaction. That login role must not be able to skip row policies: on a hosted database, do not use the owner for the services.

## Changing this contract

Open a task on `docs/board.md` named "contract change", say what and why in three lines, and wait for the coordinator. A new numbered migration is added, old ones are never edited.
