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

1. **Sealed, in the database.** The six knowledge tables are `record`, `passage`, `thing`, `claim`, `claim_tie` and `section_summary`. Each has rules in the database that decide, row by row, who may read or write it. The rules hold for every account, also for the account that owns the tables. A piece of work first says which service it is and which Brain it works in. Without a Brain it gets no rows. Code does this in one data module per service, and every function in it takes a `brain_id`. Whatever a claim points at (its record, its passage, the things it names, the claim it replaces) must be in the same Brain: a key in the database says so, for every account. Names and counts of other Brains come from the `brain` table, never from a knowledge table. See "What the seal stops" below.
2. **Nothing is deleted.** To correct a claim, write a new one with `replaces` and set the old one to `superseded`. To close a gap, add a `closes` tie. Merging things sets `merged_into`.
3. **No claim without proof.** A worker's claim must carry the passage it rests on, and the record that passage is part of. The database refuses it otherwise. The exceptions are the kinds that are our own thinking: guesses, ideas, gaps and lessons carry `rests_on` ties instead. A claim typed by a person (`origin = hand`) needs no document: its proof is who said it and when.
4. **Origin is always known.** `worker`, `hand`, `meeting`, `share_link` or `import`. A worker's claim also carries the worker's name and card version.
5. **Us or room.** `seen_by = 'room'` may appear on a shared screen or a share link. Guesses, ideas, objections, prices and every claim in a `us_only` section are `us`.
6. **People.** Roles and public statements only. No private details. A person is never merged on a name alone.
7. **Proposed first.** Anything from a share link, and anything a worker's card marks "a person signs", is written with state `proposed` and a `queue_item`. It turns `live` only on a yes.
8. **Ids only in tasks.** `task.input` holds ids, never content.
9. **Levels, and no default.** Every record, passage, thing, claim and summary has a level (`sensitivity`): 1 public, 2 internal, 3 personal data, 4 secret. The database refuses any other number. See "Levels" below for who sets what.
10. **Share links are capped in the database.** A request that comes through a share link has its own account, which can do nothing but what "What a share link reads" below lists. An expired, revoked or made-up token reads nothing.
11. **When it was true.** A claim carries `true_from`, `true_to` and `date_basis`. `created_at` is when the Brain learned it. Five rules set the period: a date stated in the text is used as written (`stated`). A relative date such as "last week" is resolved against the document's date, never against today (`relative`). A present-tense statement with no date starts at the document's date (`assumed`). A document with no date takes the file's own date and a low grade (`file`). A date is never guessed from an unrelated event. A newer claim closes an older one by setting its `true_to`. Nothing is deleted.

## Levels

Only two levels are written by code. Every other level is worked out by the database, and a value that code writes there is ignored.

| Row | Its level |
|---|---|
| Record | Stated by the writer. There is no default. A file that came from outside (`origin` is `upload`, `share_link` or `import`) is 3 or more until it is sorted, which means until `sorted_by` says who sorted it: `rule`, `model` or `hand` |
| Passage | Its record's level, always |
| Thing | A person (kind `role`) is 3. Anything else is 1. Never below its section's floor. A person may raise it by hand: that goes into `sensitivity_stated` |
| Claim | The highest of: its record's level (2 when it has no record, because then it is our own thinking), its section's floor, the levels of the things it is about and points to, and `sensitivity_stated` |
| Summary | The highest level among the live claims of its section in that Brain, and never below the section's floor. It is worked out when the summary is written and when the floor changes, not each time a claim changes. A summary is never shown on a share link |

- **Floors.** A section has a floor, the lowest level anything in it can have. People (company Brains) and Relationships (our own Brain) are 3. The rest are 1.
- **Stating a level.** Code may only raise: write `sensitivity_stated` on a claim or a thing. Writing `sensitivity` on a passage, thing, claim or summary does nothing. So no writer can state less than the source has, and a claim about a person is level 3 in any section.
- **When a level changes.** Sorting a record, raising a thing or changing a floor moves the passages, things and claims that rest on it, up or down, at once. A level stated higher stays. When two writers meet at the same moment, one waits for the other, so a new claim never keeps an old, lower level.
- **Unknown sections.** A claim, thing or summary in a section that its kind of Brain does not have is refused. Sector Brains have no sections yet, so they cannot hold claims or things until task C3 gives them some.

## What a share link reads

Only this, in the one Brain the link belongs to:

- **Claims** that are level 2 or lower, `live`, marked `seen_by = 'room'`, and in a section the link lists. A section that is `us_only`, or has a floor above 2, is left out whatever the link lists. So People can never be shown.
- **A record, a passage or a thing** only when one of those claims rests on it or names it, and it is itself level 2 or lower. A person is never shown.
- **Its own Brain's name.** Not the names of other Brains.
- **Not everything in a row.** It cannot read who or which worker wrote a claim, where a file is stored, or a Brain's summary.
- **No summaries**, no people, no tasks, no steps, nothing else.

It may write one thing: a line in `share_open` that says its own link was opened.

## What the seal stops, and what it does not

The seal is a second lock, kept in the database, behind the code.

It stops three things. A query that forgot to name its Brain gets no rows, not every Brain's rows. A share link cannot reach outside what its link allows, whatever the request asks for. The record service cannot read or write a claim, a thing or a summary at all.

It does not stop the access service from naming any Brain. That service works for founders who may see every Brain, so it can name each of them, one after the other. The record service can do the same, for records and passages only. If text from outside ever became part of a SQL statement inside the access service, that statement could name any Brain too. That is why SQL takes parameters only and is never built from text, and why this is checked in review. Tasks, steps and Queue items are not sealed yet: Live and the Queue show every Brain to a founder. Closing them further is task C3.

The proof is `db/probes/seal.sql`. It runs in `pnpm check`, and each probe names one thing that must be refused or must come out a certain way.

## Who writes what

| Table | Record service (Python) | Access service (TypeScript) |
|---|---|---|
| `record`, `passage` | reads and writes them in the Brain it named. May change a record's level (sorting) | reads, and creates `record` rows for typed notes and uploads |
| `thing`, `claim`, `claim_tie`, `section_summary` | nothing. It cannot read them | writes (workers, hand edits) |
| `brain` | reads `id`, `kind`, `slug`, `name`, `state` of every Brain | reads and writes. A Brain's kind never changes |
| `section`, `question` | reads | reads |
| `task` | sees only the tasks of its own two workers, `parser` (reads a file into text) and `fetcher` (fetches a page). On those it may write `state`, `wake_at`, `attempts`, `lease_until` and `handover`: enough to take a task, hand it back and say how it ended. It cannot make a task or change a budget | everything |
| `run_step` | adds steps for its own two workers, on their own tasks. Cannot read steps | adds and reads. Nobody changes a step |
| `worker_beat` | writes the beats of its own two workers | everything |
| `queue_item` | adds `sort` items, for the Brain it named or for none | everything |
| people, sessions, share links, budgets, prices, audit, all other tables | nothing | reads and writes |

## Accounts in the database

There are four sets of rights. Nobody can sign in as one of them.

| Rights | For | May |
|---|---|---|
| `hq_app` | the access service | read and write knowledge in the Brain it named. Never delete |
| `hq_ingest` | the record service | what the table above says |
| `hq_share` | a request through a share link | read what "What a share link reads" says |
| `hq_maint` | erasing a Brain, by a named job | read and delete every knowledge row |

A service signs in with an account of its own, made by `pnpm db:logins`. Each account holds no rights by itself. It may take on exactly one of the sets above, for one piece of work at a time, and cannot take on any other.

| Account | Used for | Takes on | Address in |
|---|---|---|---|
| `hq_access` | the access service | `hq_app` | `ACCESS_DATABASE_URL` |
| `hq_guest` | requests through a share link | `hq_share` | `GUEST_DATABASE_URL` |
| `hq_record` | the record service | `hq_ingest` | `RECORD_DATABASE_URL` |

- A share-link request uses `hq_guest` from its first statement to its last. That account cannot become `hq_app`, `hq_maint` or the owner, so nothing a request sends can lift the cap. `pnpm check` signs in as each account and tries.
- No service ever signs in as `hq_maint` or as the owner. The owner's address, `DATABASE_URL`, is for migrations, the seed and tests only.
- Passwords come from `HQ_ACCESS_DB_PASSWORD`, `HQ_GUEST_DB_PASSWORD` and `HQ_RECORD_DB_PASSWORD`. On a developer's own machine a missing password becomes the account's own name. Anywhere else `pnpm db:logins` stops when one is missing.
- No account but the owner can make temporary tables, and every function in the database looks for its tables by their full name. Without both, a temporary table could stand in for a real one.

For the developer, the exact words. One piece of work is one transaction, and it starts like this:

```sql
begin;
set local role hq_app;                                -- or hq_ingest, or hq_share
select set_config('hq.brain', $1, true);              -- the Brain's id. hq_app and hq_ingest
select set_config('hq.share_token_sha256', $1, true); -- the SHA-256 of the link's token, never the token. hq_share
```

## The owner, migrations and dumps

The account that owns the tables is held to the seal too. It reads and changes sealed rows only in a transaction that first says:

```sql
set local hq.all_brains = 'on';
```

No other account gains anything from saying it.

- **Migrations.** A migration that changes rows of a sealed table starts with that line. Without it the change would touch no row and say nothing. `pnpm db:migrate` reads each new file and refuses one that changes a sealed table without the line.
- **Dumps.** The owner makes them, with `pg_dump --enable-row-security` and `hq.all_brains` switched on for that connection. A plain `pg_dump` is refused. With row security enabled and the setting left out, the dump holds no knowledge and does not say so. The dump job itself is phase 7.
- **Restores.** Restore the whole dump into an empty database, as the owner. Loading only the rows into a database that is already migrated is refused by PostgreSQL. Then run `pnpm db:logins`: the line that stops temporary tables is kept with the database, not with its tables, so a restored database comes back without it, and the script says it again.
- **Erasing** a Brain is done with the rights `hq_maint`, by a named job, and written to `audit`.

## Changing this contract

Open a task on `docs/board.md` named "contract change", say what and why in three lines, and wait for the coordinator. A new numbered migration is added, old ones are never edited.
