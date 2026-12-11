# Contract 1: the shape of the data

The tables are in `db/migrations/`. Those files are the contract. This page says what the tables mean and which rules no code may break.

## The words

| Word on screen | Table | What it is |
|---|---|---|
| Brain | `brain` | A sealed container. Kinds: `own` (exactly one), `company`, `sector` (public facts only) |
| Source | `record` | A page, file or note, kept exactly as it arrived. Never edited |
| Passage | `passage` | The exact span of a record that a claim rests on |
| Thing | `thing` | Something claims are about: an organisation, a role, a project, a system |
| Listed thing | `thing` with `listed_from` | A row read by code from a company's public list (an office, a branch, a project). Its source is the list's web page; it has no fact and no quote, and it is counted apart from checked facts. People are never listed (migration 0050) |
| Source, origin | `record` with `address`, `same_text_as` | A web page read from the web is one source per address: `address` is its compared form (`search/address.ts`), one record per address in a Brain, set once. One text under two addresses (one press release on two news sites) is one origin: the later page's `same_text_as` names the first page, set once by the Sorter, which compares the two pages' passages. Only pages of two sites are compared, and most of each page must stand in the other; two pages of one site are one outlet and never confirm each other either. A fact on a page of the same origin never confirms one on the other (`change_kind` is not `confirms`). Pages kept before 0054 have no `address` (their `url` still finds them). Writers of one Brain set an origin in turn; erasing the first page clears the pages that named it (migration 0054) |
| Claim, a dot | `claim` | One statement with a kind, an origin, a grade, a level, and the period it was true |
| Line | `claim` with kind `relation` | "A funds B". A line is a claim, so it has a source and can be opened |
| Tie | `claim_tie` | How claims act on each other: closes, scores right, scores wrong, clashes, rests on |
| Run | `task` | One piece of work for one worker. The table is also the queue |
| Step | `run_step` | One thing a worker did, with its cost. The event log. A model step carries the id of its call (`call_id`) |
| Queue item | `queue_item` | Something that waits for a person |
| Match | `thing_match` | Two things that may be one, with why (a hard key, or a suggestion) and what was decided |
| Answer | `answer` | One answer to a question: what is Known, the Thinking, and whether anything was found |
| Packet | `answer_fact` | The facts an answer saw and used. This table is the proof of an answer, not its text |
| Exam question | `exam_question` | A question with its true answer, written by a person before the engine answers |
| Exam run, mark | `exam_run`, `exam_mark` | One run of the exam, and a person's mark for each question |
| Measure result | `measure_result` | One row for every measure that ran: what it counted, on which code, at what cost (0032) |
| House beat | `house_beat` | One row for the worker loop and one for the file reader, rewritten on every round, with the last time it took a task (0036) |
| Alarm | `alarm` | The log of the six "Şimdi" alarms: when each was seen first and last, and when it was over (0036) |
| Package | `package` | What a customer signed for a Brain: the month's allowance, Ask's reserve, storage, seats, teams, rounds, start and end. One open at a time (0038) |
| Lift | `package_lift` | A founder's lift of a Brain's allowance for one month, with a reason (0038) |
| Conversation | `conversation` | A group of turns one person asked, in order |
| Mark | `mark` | A person's keep or flag on an answer or a fact. Only added |
| Undo | `mark_undo` | A person took a mark back. Only added |
| Choice | `ask_back_choice` | One answer the person can tap when the Brain asks back. Only added |
| Thing type, group | `thing_type` | A kind of thing that every company, or every company of a sector, shares: Proje, Makine, Hat. Not sealed. Seeded from `config/types/` (migration 0016) |
| Company type | `brain_type` | A kind of thing a company has of its own. A worker proposes it, a person approves it (migration 0016) |
| Report | `report` | A written report of a Brain, a group or a thing, in editions. Its level is worked out by the database (migration 0017) |
| Report line | `report_claim` | One fact a report's writer saw, cited or not. The report's level is the highest of them |
| Output | `output`, `output_claim` | A made thing that is not a report: the deck. Its facts are kept as a report's are (migration 0017) |
| Team message | `team_message` | One message in a team's window, from a person or from the team (migration 0018) |
| Job, job note | `task.root_id`, `job_note` | A job is a first task and every task below it; a note is a person's words to a running job (migration 0040) |
| Group hint | `group_hint` | The group a worker guessed for a thing it could not type. One per thing, a later one replaces it (migration 0020) |
| Drop | `batch` | One drop of files, made by the screen. Its hint ("Bu yükleme ne?") is for the Sorter, never an instruction (migration 0022) |
| Dropped file | `upload` | One file of a drop, whatever happens to it: kept, seen, refused, aborted or failed (migration 0022) |
| Part of an upload | `upload_part` | One part R2 has taken of a file sent in parts, with its etag (migration 0022) |
| Page range | `record_part` | One range of at most 50 pages of a long file, read by its own task and joined into the record's one text (migration 0022) |
| Count | `tally` | One count of a Brain or of a batch (`facts:live`, `files`, `spot:right` ...). Kept by the database as work lands (migration 0021) |
| Clash group | `clash_group` | The clashes between one pair of files, decided once (migration 0020) |
| Member | `member` | A customer's person in their one Brain, as Sahip (`owner`) or Üye (`member`). Removed, never deleted (migration 0052) |
| Invitation | `invitation` | An invitation by e-mail to one customer Brain, as Sahip or Üye: 7 days, once (migration 0063) |
| Phase tick, move | `phase_event` | A tick on a phase gate, a tick taken back, or a move of a company Brain's phase. Only added (migration 0019) |

## The engine's words (migration 0006)

On screen and in documents these words are used. The table keeps its old name, because every key, rule, probe and both services name it.

| On screen | In the table | Why the table keeps its name |
|---|---|---|
| Fact | `claim` (any kind) | A rename buys nothing. The 14 kinds stay as its sub-kind |
| Area | `section` | Same reason, and the tree of areas is not built yet |
| Person | `thing.kind = 'role'` | Rule 6 hangs level 3 on it |
| Company | `thing.kind` `org` or `company` | Two kinds already hold companies. Merging the values would touch old rows |
| Source lines | `passage.start_char`, `end_char` | Characters are exact. Lines are a way to show them |
| Retired | `state` `superseded` or `rejected` | Rule 2 ("nothing is deleted") is written on these |
| Draft, Checked, Confirmed | `claim.trust` | New, named plainly |
| In clash | a `clashes` tie whose two claims are both `live`, with periods that overlap, and no `settled` tie between the same two | Worked out, never stored |
| Old | `claim.true_to` in the past | Worked out, never stored |
| Run (a worker's) | `task` | Already so |
| Log line | `run_step` (and `audit`) | One log, no second (`events.md`) |
| Agent | worker, `worker_card` | "Ajan" on screen. The code word stays |

## Claim kinds

`fact`, `quote`, `signal` (from sources). `guess`, `idea`, `gap` (ours). `need`, `ask`, `promise`, `objection`, `decision` (from meetings). `lesson`, `wish` (our own Brain). `relation` (a line).

On the cloud: a fact is a solid dot, a quote or meeting claim a square, a guess a small ring, a gap a hollow ring, a source a hollow square.

## Rules

1. **Sealed, in the database.** The knowledge tables are `record`, `passage`, `thing`, `claim`, `claim_tie` and `section_summary`, and since 0006 `thing_match`, `answer`, `answer_fact`, `exam_question`, `exam_run` and `exam_mark`, since 0011 `passage_word`, and since 0012 `record_seen`, and since 0013 `conversation`, `mark`, `mark_undo` and `ask_back_choice`, since 0016 `brain_type`, since 0017 `report`, `report_claim`, `output` and `output_claim`, and since 0018 `team_message`, and since 0019 `phase_event`, and since 0020 `group_hint` and `clash_group`, and since 0021 `tally` and `tally_delta`, and since 0022 `batch`, `upload`, `upload_part` and `record_part`, and since 0023 `grade`, `gold_case`, `change_set` and `change_set_line`, and since 0032 `measure_result`, and since 0038 `package` and `package_lift`, and since 0040 `job_note`, and since 0055 the rows of `relation_kind` that name a Brain. Each has rules in the database that decide, row by row, who may read or write it. The rules hold for every account but two: the server's own account, and an owner that the host lets skip such rules (see "The owner, migrations and dumps"). On our servers the account that owns the tables is held to them too. A piece of work first says which service it is and which Brain it works in. Without a Brain it gets no rows. Code does this in one data module per service, and every function in it takes a `brain_id`. Whatever a claim points at (its record, its passage, the things it names, the claim it replaces) must be in the same Brain: a key in the database says so, for every account. Names and counts of other Brains come from the `brain` table, never from a knowledge table. See "What the seal stops" below.
2. **Nothing is deleted.** To correct a claim, write a new one with `replaces` and set the old one to `superseded`. To close a gap, add a `closes` tie. Merging things sets `merged_into`.
3. **No claim without proof.** A worker's claim must carry the passage it rests on, and the record that passage is part of. The database refuses it otherwise. The exceptions are the kinds that are our own thinking: guesses, ideas, gaps and lessons carry `rests_on` ties instead. A claim typed by a person (`origin = hand`) needs no document: its proof is who said it and when.
4. **Origin is always known.** `worker`, `hand`, `meeting`, `share_link` or `import`. A worker's claim also carries the worker's name and card version.
5. **Us or room.** `seen_by = 'room'` may appear on a shared screen or a share link. Guesses, ideas, objections, prices and every claim in a `us_only` section are `us`. The database refuses a guess, an idea or an objection marked for the room, and a share link never reads a `us_only` section. Prices are not a kind of claim; the close keeps them out by never marking a fact in a price question or a price area. **Who marks a fact for the room (contract PR 4, the room rule):** `research-close`, at the close of a round; besides it, a fact that replaces a room fact keeps its mark (a fix, a replace, a move of a file's facts), and nothing else marks one. It marks the live facts of the Brain that are `checked` or `confirmed`, level 2 or lower, in an area that is not `us_only` and whose floor is 2 or lower, not of kind `guess`, `idea` or `objection`, and resting on a record the fetcher kept from a public page (origin `crawl` or `lookup`). A fact from a file a person dropped is never marked by code: it is level 3 until sorted, and a person may lower a file's level (`POST files/:id/level`). A person's approval of the room edition in Bekleyen is the check, and it covers the Map too: a link serves only the facts of the frozen room edition it was made for (the facts that edition cites, and the Map built from them), never a fact marked for the room after that edition was frozen (C13b, migration 0031, `share_claims()`).
6. **People.** Roles and public statements only. No private details. A person is never merged on a name alone.
7. **Proposed first.** Anything a worker's card marks "a person signs" is written with state `proposed` and a `queue_item`. It turns `live` only on a yes. A worker's fact that no person confirmed (`trust` is not `confirmed`) may go from `live` to `proposed` when the Sorter holds it for a person. Its `retired_at` is set then, and cleared when it is live again (0013). The same will hold for anything a guest sends through a share link. That is not built yet: see "What a share link reads".
8. **Ids only in tasks.** `task.input` holds ids, never content.
9. **Levels, and no default.** Every record, passage, thing, claim and summary has a level (`sensitivity`): 1 public, 2 internal, 3 personal data, 4 secret. The database refuses any other number. See "Levels" below for who sets what.
10. **Share links are capped in the database.** A request that comes through a share link has its own account. Of our data it can reach only what "What a share link reads" below lists. An expired, revoked or made-up token reads nothing, and so does a link to an archived Brain. What that account can still do to the server itself is listed there too.
11. **When it was true.** A claim carries `true_from`, `true_to` and `date_basis`. `created_at` is when the Brain learned it. Five rules set the period: a date stated in the text is used as written (`stated`). A relative date such as "last week" is resolved against the document's date, never against today (`relative`). A present-tense statement with no date starts at the document's date (`assumed`). A document with no date takes the file's own date and a low grade (`file`): that is `record.file_date`, the file's original modification time, given at the Keep step (see `intake.md`). Never the day the copy was made. A date is never guessed from an unrelated event. A newer claim closes an older one by setting its `true_to`. Nothing is deleted. A newer fact's `replaces` may point at a fact that stays `live` with `true_to` set.
12. **One person per address.** `person.email` is kept with A to Z in small letters and no space, tab or line break anywhere. The database refuses any other form, and the address is unique. Code writes it in that form and looks it up the same way.

## A fact's trust, and who checks it (migration 0006)

A claim has two things that say where it stands. `state` says whether it is current (rule 2 and the share rule hang on it). `trust` says how far it is believed:

| `trust` | Means | Needs |
|---|---|---|
| `draft` | Written, not yet checked. Every claim from before 0006 is a draft | nothing |
| `checked` | Another worker tried to break it, and it held | `check_verdict = 'holds'`, a checker and a time |
| `confirmed` | A person said it is right | `confirmed_by` and `confirmed_at` |

**The writer is never the approver.** The database holds this for every writer, with checks in the row:

- `checked_by_worker` is never the claim's own `worker`. A Reader cannot check its own facts.
- `confirmed_by` is never the claim's own `created_by`. A person cannot confirm what they told.
- A verdict (`check_verdict`: `holds`, `broken`, `not_sure`) always names its checker (`checked_by_worker`, `checked_by_version`) and its time (`checked_at`). `checked_task_id` is the Checker's task, in the same Brain.
- A claim that is `rejected` after the verdict `broken` says why in `retired_reason`. Code also fills it for a person's "Wrong" and when a claim is `superseded`.

**The exact quote.** `claim.quote` holds the source's own words, copied. A worker's claim with a passage must have one that is not empty: the database refuses it otherwise. Code checks that the quote is found in the passage, word for word. Claims from before 0006 took their passage's whole text as their quote.

**Hard keys.** A key is a fact with its source and its level: `key_kind` (`email`, `tax_no`, `registry_no`, `contract_no`) and `key_value`, both or neither. The value is kept in one written form, like `person.email`: no A to Z in capitals, no space, tab or line break. An e-mail key is personal data: its writer states level 3 or more (`sensitivity_stated`). A name alone is never a key.

**In clash and Old** are worked out when they are shown, never stored: in clash is a `clashes` tie whose two claims are both `live` with periods that overlap, unless a `settled` tie joins the same two claims, in either direction (a person decided that both are true, contract PR 2, migration 0020); old is a `true_to` in the past.

**When a fact left `live` (`claim.retired_at`, migration 0013).**
- The database sets it in the statement that changes the state from `live` to anything else, whoever runs it.
- It keeps it on every other write, and clears it when the fact comes back to `live`.
- It ignores a value from code, on insert and on update.
- A fact that left `live` before 0013 has none. That is safe: the HQ shows only turns, and every turn is newer than 0013.
- A fact's words and dates are never changed in place: a fix is a new fact, and the old one is set to `superseded`.

## The stored word lists (migration 0008)

| Column | Holds |
|---|---|
| `claim.words`, `claim.words_plain` | The words of `body` and `quote`, as the search reads them: case folded the Turkish way, quote marks as spaces. The second has the Turkish letters as plain Latin ones. The database works them out and keeps them; a writer never sets them |
| `passage.words`, `passage.words_plain` | The same for `body` |

They live on the row, so the Brain's rules cover them and no text crosses Brains. Since 0011 the table `passage_word` holds the same words, one row per word of a passage: weight 1 for a word of `words`, 0.5 for a word of `words_plain`. The database adds, replaces and removes those rows when a passage is added, its text changes or it is deleted. No service writes it, and the passage search reads it. The expression is in `0008_stored_words.sql` and is kept equal to `work/fold.ts` by a test. If the fold changes, add a migration that replaces the columns.

## The meaning of a fact and a passage (migration 0009)

| Column | Holds |
|---|---|
| `claim.meaning`, `passage.meaning` | 1,024 numbers (pgvector `vector(1024)`) from the model BGE-M3 run on our own machine, made from the text the word list reads (a fact: `body` and `quote`; a passage: `body`). Null: no meaning yet, and the row is found by its words alone |

The meaning lives on the row, so the Brain's rules cover it and no meaning crosses Brains. A share link reads claims and passages by column lists that do not include it. The record service holds a whole-table grant on `passage`, so it may write a passage's meaning in its own Brain, as it may already change the passage's text. When `body` or `quote` changes and the same statement brings no new meaning, the database clears the meaning, so a meaning never belongs to old text. There is no index: the search orders by distance inside the asker's view, because an approximate index would pick its nearest rows from every Brain first and could leave the asker with too few. The extension `vector` is made by the server's own account, once per database and in `template1` (the plain owner cannot).

Since 0014, `passage.meaning_line` says which build of the line of context made the passage's meaning (such as `line-1`). Null means made without the line, or no meaning. The meaning writers set it with the meaning: `meaning:fill --line` and `meaning:shares import --line` write the build name (`line-1`, or `line-1-nocompany` with `--no-company`); plain `meaning:fill` and a plain import write null, and the database clears it whenever the meaning is cleared. Search does not read it yet.

## Who may see a passage, stored once (migrations 0012 and 0045)

A passage is shown to an asker only when its own level is at most the asker's, and one of two things holds. Its record has at least one fact, and every fact of that record (any state, any trust) and every thing those facts are about or point to is at the asker's level or below and in one of the asker's areas. Or, since 0045, its record has no fact at all, its text is read (state `parsed`, `sorted`, `read` or `needs_you`), the record's own level is at most the asker's, and the asker may see every area of the Brain. The database keeps what that needs, once per record, in `record_seen`:

| Column | Holds |
|---|---|
| `brain_id`, `record_id` | The record. One row per record that has at least one fact, or that has none and is read into text |
| `level` | The highest level among the record's facts and the things they name |
| `areas` | Every area of those facts and things. Never empty |
| `early` | 0045. True for a record with no fact yet. Then `level` is the record's own level and `areas` is every area of the Brain's kind |

- **No row means hidden.** A record that has a fact or a thing with no level or area has no row. Neither has a record with no fact whose text is not read (`received`, `needs_ocr`, `skipped`, `failed`).
- **Seen before the first fact (0045).** A new file is found by search as soon as its text is read, not minutes later when its first fact is written. A fact says which area a file belongs to. Before the first fact the area is not known, so the file counts as belonging to every area: only an asker who may see every area, at the file's own level or above (an upload starts at level 3), sees its passages. The first fact replaces the early row by the row worked out from the facts, in the same statement. A record whose last fact is erased gets its early row back. An area added to a Brain's kind later is not added to early rows already written. The drift check shows such a row, and the repair below mends it.
- **Only the database writes it.** Triggers on `claim` (a fact added, changed, erased, or all facts emptied by a truncate), on `thing` (a level or area that changes) and, since 0045, on `record` (a new record, a state or a level that changes) keep it in the same statement, so a fact raised in a piece of work hides its passages from the next statement of that same work. A record's level and a section's floor reach it through the facts. No account may insert or change a row: the access service reads the rows of the Brain it named, the erase rights read and delete, the record service and a share link get nothing.
- **Two writers at once.** A change that touches a record's facts takes a lock for that record (one of 256) until its piece of work ends. A second change to the same record's facts waits for it.
- **The drift check.** `pnpm db:seen-drift` compares, in every Brain, each row with the rule worked out again from the facts and things, record by record and, for a grid of askers, passage by passage. It runs in `pnpm check` and in the deploy after the migrations. Any difference stops the deploy. Run it after every restore too: a restore without triggers, or a trigger switched off, leaves the rows behind. The owner repairs a drift in one transaction, with no new migration: `set local hq.all_brains = 'on'; select public.record_seen_rebuild(r.brain_id, array_agg(r.id)) from public.record r group by r.brain_id;` (about 2 s at 109,000 records). Then run the check again.

## Matches, answers and the exam (migration 0006)

Six new knowledge tables. Each has a `brain_id` and is sealed exactly like the six of rule 1. Everything one of them points at is in the same Brain, by a key. The access service reads, adds and changes them in the Brain it named, and never deletes. The erase rights read and delete them. The record service and a share link get nothing on them.

- **`thing_match`**: two things that may be one (`a_id`, `b_id`), its `basis` (`hard_key` or `suggested`), the claim ids behind it (`evidence`), its `state` (`suggested`, `merged`, `refused`), the worker that found it, and the person who decided. One row per pair, in either order, so a refused pair is never suggested again. A match by a hard key may be merged by the Matcher alone. A suggestion is merged or refused only by a person, with a time. `evidence` is a list with no key behind it: code never trusts it alone. A merge sets `thing.merged_into` and never rewrites `claim.about_id`, so each fact keeps its first thing and undo is exact. The Queue card for a match is a `queue_item` of kind `match`, with ids only in `payload`.
- **`answer`**: the `task` it was made in (time, cost and model are that task's steps, never copied), the `question`, who asked, `known` (a list of sentences), `thinking`, `found` (false: "not in this Brain yet", with a `gap` claim), `ms_total`, `oldest_fact`, `from_kept`. Its level is worked out, never written: the highest level of the facts in its packet, never below 2. When the level of one of those facts changes, the answer follows. Each Known sentence may also hold `passages` (the passage id and the exact quote cut from it), and then `facts` may be empty; every fact of the passage's record is in the packet as `seen`, so the answer's level covers the passage.
- **`answer_fact`**: one fact in an answer's packet. `use` is `seen` or `used`. `sentence` is the Known sentence that names it, counted from 0. Adding a fact raises its answer's level at once. This table is the proof of an answer. The ids inside `known` are not.
- **`exam_question`**: which `exam` (`brain`, `team`, `system`), its `kind` (`lookup`, `count`, `across`, `over_time`, `refuse`), the question, its `true_answer` and who wrote it when, what its asker may see (`asked_as_level`, `asked_as_sections`, standing in for role and area until wave 5), `frozen`, and its level (`sensitivity_stated`, no default). Once a question is frozen, the database refuses a change to its words, true answer, kind, exam, what its asker may see, or the freeze itself. Only its level may still rise. No worker tool reads this table. That is held in code, with a test.
- **`exam_run`**: who started it and when, a `snapshot` of the card versions and routes it used, its `score`.
- **`measure_result`** (0032): one row when a measure ends. `kind` says what was measured (answers, exam, facts, files, reading, search, freshness, safety, research, team, maker); how often it runs is the set's name, not a kind. `set_name` (which set, such as `quick-20` or `sunday`), `code_version` (the commit) and `config_version` (a hash of `config/`), both never empty, `brain_state` (the state of the Brain's files it ran on, for reusing an answer), `change_ref` (the change behind an on-change run), `exam_run_id` (the exam run of the same Brain whose marks it counts), `counts` (an object: each measure keeps its own keys, such as right, wrong, made_up, leaks), `cost_usd`, `seconds`, `started_how` (hand, change, schedule) and `started_by` (the person, needed for a hand run), `started_at`, `ended_at`, `compared_to` (an earlier result of the same Brain it was weighed against, never itself) and `verdict` (keep, drop, needs_yes: what the keep rule of the measuring page said; only with `compared_to`). A needs_yes row takes a person's `decision` (yes, no) with `decided_by` and `decided_at`, once. The access service adds rows and gives that decision; it changes nothing else and deletes nothing. The erase deletes a Brain's rows in one statement, because a row can point at an earlier one. Probes p490 to p502.
- **`house_beat`** (0036): one row a part of the house, `loop` (the access service's worker loop) or `reader` (the record service's file reader), rewritten on every round of its loop, also when idle: `at` the last round, `took_at` the last time it took a task. Each service writes only its own row; the access service reads both. Not sealed: it names no Brain. Probes p503 to p506 and p512.
- **`alarm`** (0036): the log of the six "Şimdi" alarms of page 7 (step 4d). `code` (loop_silent, work_untaken, reader_silent for alarm 1; copy_failed, night_missed, restore_failed, money_cap, seal_failed for 3 to 6, not written yet), `opened_at`, `last_seen_at` and `seen` (only go forward), `closed_at`. At most one open row a code; a closed row never changes; nothing deletes one. Holds no Brain and no text. Only the access service reads and writes it. Probes p507 to p512.
- **`exam_mark`**: one question in one run, its answer, what code checked (`code_check`), the `mark` (`right`, `partly`, `wrong`, `missed`), `made_up`, `leak`, `why` (`fact_missing`, `fact_wrong`, `wording`). A mark is empty until a person gives it, and then names who and when.

New values with 0006: `thing.kind` adds `product` and `brand`. `task.kind` adds `check`, `match` and `exam`. `queue_item.kind` adds `match`.

## Conversations, keeps and flags (migration 0013)

- **`conversation`**: who started it, and when. Its day is `created_at` in Europe/Istanbul. Its title is the question of turn 1. Both are worked out, never stored. It is written in the same piece of work as its first answer.
- **`answer.conversation_id` and `turn`**: both or neither, and one answer per turn number. The exam and the command line write neither.
- **Only turns are shown.** The HQ reads, lists, searches, keeps and flags only answers with a conversation. An answer without one is the exam's or the command line's, and never shows on screen.
- **`answer.question_plain`**: the question folded the Turkish way, with the Turkish letters as Latin ones. The database keeps it. Only the Turkish capitals, A to Z and the Latin-1 capitals (À to Þ) are made small, by a fixed letter swap and never by `lower()`. So it comes out the same on every server. Other capitals, such as `Œ` or `Ł`, are kept as they are. Its twin in code is `plainQuestion()` in the access service's data module; a test holds the two equal. No text-match index serves a search under the seal. The search reads the Brain's turns row by row, newest first, through an index that holds turns only.
- **`answer.asked_as_level` and `asked_as_sections`**: what the asker could see. Until wave 5, every signed-in person is "us". The exam leaves them empty.
- **`answer.unchecked`**: the sentences that failed their check, as `{ sentence, why }`. Shown only under Yorum.
- **`answer.searched`**: how many items the search looked over. Null means not counted.
- **Changed**: an answer is changed when a fact in its packet, used or seen, has a `retired_at` later than the answer's `created_at`. It is worked out when read, never stored. A kept answer is reused only while it is kept now and not changed.
- **`mark`**: kinds `keep` and `flag`; reasons `wrong`, `missing` and `badly_told`; who and when. A keep names an answer. A flag names an answer, a fact, or both, and has a reason. A question back can be flagged, never kept.
- **`mark_undo`**: at most one row per mark. A mark stands while no undo names it. An undo is never undone: to keep again, keep again.
- A keep is added under a lock on its answer row, so one answer has at most one keep that stands.

## The Brain asks back (migration 0013)

- A turn can be a question back: `answer.ask_back` holds its text, and the turn has no Bilinen. Only a turn in a conversation can be one.
- **`ask_back_choice`**: up to five choices, `n` 1 to 5, each a short label and the thing it means (a `thing` of the same Brain). Choice 0 is "hepsi" and names no thing.
- **`answer.ask_back_pick` and `ask_back_picked_at`**: the choice the person tapped, and when. Both or neither. The pick must be a choice of that same turn. It is written once.
- The choice holds for the rest of the conversation. The engine reads it from the conversation's latest tapped turn. `conversation` has no copy of it.
- One question back per conversation is the engine's rule. The database does not hold it.
- Erasing an answer erases its choices.

## A Brain's life (migration 0037)

- **`brain.life`** says whether a Brain works: `active`, `paused` (its work waits: the loop takes none of its tasks), `archived` (read only, its queued work stopped, its links read nothing) or `to_be_deleted` (archived, waiting for the hand erase from `delete_after` on). `brain.state` keeps only what the Brain is: ours, target, prospect, customer, sector. 0037 moved every archived Brain to `life = archived` and gave it the state its phase gives (P1 prospect, P2 to P5 customer, a sector Brain sector, otherwise target).
- A trigger (`brain_life_move`) allows only these moves: active and paused both ways, active or paused to archived, archived to active, archived and to_be_deleted both ways. A new Brain starts active or paused. Our own Brain is only ever active or paused. `delete_after` is set exactly while the Brain is to_be_deleted.
- `copy_of` and `copy_ends_on` are for a copy (Çoğalt, a later task): the Brain it came from and the day it ends.
- The access service may change `life` and `delete_after`; the record service may read `life`. A share link reads an active or a paused Brain only.

## A company's phase and card (migration 0015)

- **`brain.phase`**: where a company stands with us, `P0` to `P5` (screen: Bulundu, Görüşüldü, Açıldı, Yükleniyor, Sınanıyor, Çalışıyor). A public Brain is P0 or P1, a customer's Brain P2 to P5. Our own Brain has none: a check refuses one. 0015 filled it once from `state`: target P0, prospect P1, customer P3, sector P0, ours and archived none (an archived Brain's earlier state is not kept). A new Brain starts with the phase its state gives (`PHASE_OF_STATE` in `packages/contracts`). `state` stays; nothing reads phase in its place yet.
- **`brain.card`**: the company card of research standard section 7, one JSON object or null. Its shape is `CompanyCard` in `packages/contracts/src/api.ts`. The database checks only that it is an object; the access service checks the shape when it reads it.
- Neither is knowledge, and `brain` is not sealed. The access service reads and changes both. The record service and a share link read neither.

## Areas, groups and things (migration 0016, v1 contract C1)

Three layers, each with one owner:

| Layer | What it is | Same for every company? | Decided by |
|---|---|---|---|
| Area | The Map's colour and who may see it | Yes, a fixed set per kind of Brain | `config/sections.yaml`, this page |
| Group | A kind of thing: Projeler, Makineler, Hatlar | No | Types: core, a sector pack, the company's own |
| Thing | One project, one machine, one line | No | The Brain, as it finds them |

**The areas of a company Brain** (names approved 5 Dec 2026). No row moves: every area keeps its letter, because the letter is stored in questions, share links, answers and frozen exam questions. Two areas are added, three are renamed, and the two sales areas become ours only. Six colours (the six data tones of `design/README.md`) and two grey areas only we see. Our own Brain keeps its seven areas.

| Code | Area on screen | Holds | Floor | Us only | Change |
|---|---|---|---|---|---|
| I | Kimlik | legal entity, owners, history, offices, size | 1 | no | renamed |
| B | Pazar | products, services, customers, markets, competitors | 1 | no | renamed |
| D | Operasyon | projects, sites, machines, lines, systems, data | 1 | no | renamed |
| N | Ağ | partners, suppliers, funders, authorities | 1 | no | new |
| P | İnsanlar | people and roles | 3, never shared | no | none |
| Y | Para ve kurallar | money, contracts, approvals, licences, policies | 1 | no | new |
| H | Sorunlar | their pain as we read it | 1 | yes | now ours only |
| F | Uygunluk | fit, our notes | 1 | yes | now ours only |

The screen order is I, B, D, N, P, Y, H, F (`section.pos`). Making H and F ours-only only tightens what a share link reads. The seed makes N and Y and changes names, order, colours and `us_only` of rows that are already there, and it deletes nothing: a section or type the files no longer have stops the seed. A claim or thing in an area that its kind of Brain does not have is refused (`HQ001`), so nothing can use N or Y before the seed has made them. New research questions for N and Y have codes N1 to N4 and Y1 to Y3, because a question's area is its first letter.

**Groups are types, kept in two tables.**
- **`thing_type`** (not sealed, seeded from `config/types/core.yaml` and `config/types/packs/<pack>.yaml`; the services read it, a share link reads nothing of it): `pack` (`core`, or a sector's name, which is its file's name), `key`, `label`, `plural`, `area` (a letter of a company Brain) and `base` (one of the thing kinds). Example: the pack `ulasim` adds `hat` (Hat, area D, base `project`), `arac` (Araç, D, `system`) and `onay` (Onay, Y, `topic`). A pack's key is never a core key.
- **`brain_type`** (sealed like the other knowledge tables): a company's own types. Its key is `(brain_id, key)`. Columns: `label`, `plural`, `area`, `base`, `state` (`proposed`, `approved`, `retired`), `proposed_by` (the worker that proposed it), `approved_by` (a person: an approved type names one), `examples` (things of the same Brain that show what the type means: a trigger checks every one is a thing of this Brain, because an array cannot carry a key), `created_at`. A proposal is a `queue_item` of kind `proposal`; a person approves it. Nothing is deleted: an unwanted type is `retired`, and the things that carry it keep it. When a second company needs the same type, a person moves it into the pack file by a pull request.
- **`brain.pack`**: the sector pack of a company, set by research from the card. Null for our own Brain (a check says so). It must name a pack that has at least one type in `thing_type`; `core` is not a sector pack. Anything else is refused with `HQ003`. The access service may change it.
- **`thing.type_key`**: the thing's type. A trigger finds the type (the Brain's own `approved` type first, then the Brain's pack, then core), refuses a key it cannot find (`HQ003`), and **sets** `thing.section_code` to the type's area and `thing.kind` to the type's base, whatever the writer said. It runs on insert and when `type_key`, `kind` or `section_code` is written, before the level rules of 0002 and 0007, so a type with base `role` makes the thing level 3 and an area can never disagree with its type. When `kind` or `section_code` is written on a thing that already has its type, the type sets them again, and a retired type still counts then (a type that is only proposed never does). A Brain's own type may not take a key of core or of its pack (`HQ003`). A pack changes only if no thing is left with a type that only the old pack gave it, and no own type of the Brain, in any state, has a key of the new pack (`HQ003`). A thing without a type is as before. A type is for company Brains only (`HQ003` for another kind of Brain).
- **A type never changes under its things.** A type's `key`, `area` and `base` cannot change once a thing uses it (`HQ003`). A type's label and plural may.

Screen limits (not contract): at most 8 groups per Brain, most bilgi first, the rest under "Diğer"; a group shows once it has 3 things.

## Reports and outputs (migration 0017, v1 contract C4 and C9)

**`report`** is a written report of the whole Brain, of a group, of one thing or, since 0022, of one drop. Its columns: `scope` (`brain`, `group`, `thing`, `batch`), `scope_key` (empty for `brain`; a type's key for `group`; a thing's id for `thing`; the batch's id, a uuid, for `batch`: a batch report is never a room edition), `edition` (from 1, one number per scope, key and room), `room`, `body`, `sensitivity` (worked out), `frozen`, `written_by`, `written_at`, and since 0062 `number` and `kind` (below). Every rewrite is a new edition and old ones stay. `section_summary` stays unused.

**A report's number and kind (0062, plan 4 task P.1).** Only a whole-Brain report (scope `brain`) has them; any other has neither (a check). `number` is 1, 2, 3 … per Brain, shown R-0001: the database gives it in the statement that inserts the report, in the order reports are written, under a lock per Brain held to the end of the transaction, and ignores a number code sends. It is unique per Brain (`report_number_per_brain`) and never reused: a report is deleted only with its Brain. `kind` (`REPORT_KINDS`) is `guest` (the room edition, and only it: a check), `first` (the Brain's first report of its own, at most one per Brain: `report_one_first`) or `our_view` (every later one, never shown to a customer). When code sends no kind, the database works it out: a room edition is `guest`, the first other one `first`, the rest `our_view`. Number and kind never change (`report_guard`). The rows written before 0062 were filled by when they were written. Probes p675 to p678.

**When its PDF was printed (0065, plan 4 task P.3).** `report.printed_at` is null until the worker loop has printed and kept every file of a frozen whole-Brain report; the loop then sets it once (`now()`). `report_guard` refuses a report inserted with it, any change that is not from null on a frozen whole-Brain report, and clearing it (`23514`). The screen shows "PDF hazırlanıyor" while it is null. Probes p693 to p695.

`body` is one form, `{ lead, notable[], people[], changed[], gaps[], next[] }`, each line `{ text, claims: uuid[] }` (`reportBody` in `packages/contracts/src/tables.ts`). Code drops a line with no claim before writing.

**`report_claim`** has `report_id`, `brain_id`, `claim_id` and `used`. **Every fact the writer saw is a row, not only those it cited.** Both keys are same-Brain keys. The ids inside `body` have no key of their own, so a check that runs at the end of the transaction holds that every claim id named anywhere in a body is one of the report's rows (`23514`). A link is never moved to another report or claim.

**`output`** and **`output_claim`** are built the same way for what a worker makes that is not a report: the deck (`kind = 'deck'`), with `title`, `version`, the `task` that made it (same Brain, by key), `storage_key` (`brains/<brain id>/out/<output id>.pdf`) and a `state` of `draft`, `approved` or `sent`. An approved or sent output names its approver, a person. The deck is drawn in the access service from HTML the `deck` worker wrote; the record service never reads facts.

**Their level is the database's work**, like an answer's (0006, 0010): the highest of every linked fact and the floor of its area, and it is worked out again when links are added and when a linked fact changes its level or its state. A write of `sensitivity` from code is ignored. A report with no link yet is level 1 until its links arrive (the same statement, or the same piece of work, adds them).

**Frozen.** A report is written first and frozen after: inserting one already frozen is refused. Once `frozen`, the database refuses any change to its body, its words, its freeze and its links. Only its level may still rise. A report's Brain, scope, key, edition and `room` never change. The erase right may still delete a frozen report's rows when a whole Brain is erased.

**The room edition** (`room = true`) is the prospect's edition: scope `brain`, written by `reporter` at `research-close`'s ask (contract PR 4), only from facts a share link may already read, and approved by a person in the Queue before it is frozen. The database holds:
- every fact it links is level 2 or lower, `live`, `checked` or `confirmed`, `seen_by = 'room'`, and in an area that is not `us_only` and whose floor is 2 or lower: refused at insert of the link (`23514`), and again when the report is frozen, because facts change;
- its `body -> 'people'` is an empty array (`23514`, at insert, and so before it is frozen).

## Team messages (migration 0018, v1 contract C6)

**`team_message`** is one message in a team's window (the Sohbet tab): `brain_id` (required: our house teams use our own Brain's id, so the seal holds as for every other table), `team` (a key of `config/teams.yaml`), `person_id` (empty when the team speaks), `body`, `task_id` (same Brain, by key) and `created_at`. It is only added. There is no table for teams: a team is a file, `config/teams.yaml`, that changes by pull request.

**Per-team caps.** A `budget` row may now have the scope `team:<key>`: dollars a month for one team. The money wrapper checks it as a fourth cap, beside the worker's, the run's and the month's (`events.md`, Money rule 3). The table has no check on its scope, so no migration widened it. No team cap exists until esad sets one.

## Phases, steps and the reads of contract PR 2 (migration 0019)

- **`run_step.reason`** is one code of `REASON_CODES` (`values.ts`) for a step that failed, was skipped or was blocked, and null for any other. The same list is used for a record's `meta.reason`, an upload and a page range. `error` stays text for a person and holds no Brain words (`events.md`).
- **`phase_event`**: `brain_id`, `at`, `kind` (`tick`, `untick`, `move`), `item` (an id of `PHASE_GATES`, required for a tick and an untick, empty for a move), `from_phase` and `to_phase` (both required and different for a move, empty otherwise), `missing` (the item ids a move left open; empty for a tick), `person_id` (empty: the system ticked it), `source` (`{ code, id }` of a system tick), `note` (500 characters at most). A tick or an untick names its item and no phases; a move names two phases and no item (a check). Only added: the access service reads and adds, the erase right reads and deletes, the record service and a share link get nothing. A trigger refuses a row for our own Brain (`23514`), which has no phase.
- **A research round and its address** (W4). A round's tasks are read by `parent_id` through the index `task_parent`, and the newest rounds of a Brain through `task_round (brain_id, created_at desc) where worker = 'research-plan' and parent_id is null` (without it the read would walk every fetcher, reader and sorter task). The placeholder record of an address already kept is found by `(brain_id, url)` through the index `record_url`.
- **The queue and Sırada.** `queue_open_brain (brain_id, created_at desc, id desc) where state = 'open'` serves one Brain's open items; `task_waiting (wake_at, id) where state = 'waiting'` serves Sırada's waiting tasks (`task_due` serves the queued ones).
- **The Sorter** (B3). `queue_open_claim (claim_id) where state = 'open'` finds the open item of a fact, `queue_open_record (record_id) where state = 'open'` finds the open items that wait on a file (`needs_you`), `claim_sorter (brain_id, about_id, section_code, created_at desc)` finds the live facts of the same thing in the same area that a new fact is compared with, `queue_score_batch ((payload->>'batch_id')) where kind = 'score'` finds the spot checks of a batch.

## Groups, hints, the kind of change and clash groups (contract PR 2, migration 0020)

- **A group read** is `GET groups` and `GET groups/:key/things` (`api.md`). The things of one group are read by `thing_type_name`.
- **`group_hint`**: `brain_id`, `thing_id` (same Brain, by key), `label` (1 to 60 characters), `label_key` (the folded key the type would take: small letters and digits, single dashes between them; it is what `keyOfLabel` makes with each `_` written as `-` (`hintKeyOf`); the type key it stands for has `_` again (`typeKeyOfHint`)), `plural` (60 at most, or empty), `task_id` (the task that wrote it, same Brain), `created_at`. The key is the Brain and the thing: one hint per thing, and a later hint replaces it (an update). The Reader writes it, the Matcher reads it to propose a group, the index `group_hint_key (brain_id, label_key)` finds the things that share one. A hint is never written to `run_step` or `queue_item`; its verb `group_hint` stays out of `RUN_STEP_VERBS`.
- **A dismissed proposal.** `brain_type.state` gains `dismissed`: a proposal a person said no to. A dismissed type never types a thing (the type trigger of 0016 counts only `approved`, and `retired` for a thing typed before), and its key stays taken, so it is never proposed again (`(brain_id, key)` is the key of the table).
- **A reason on a rejection.** `queue_item.reason` is one code of `REJECT_REASONS`. `queue_decided (decided_at) where decided_at is not null` serves the weekly count. `queue_item.decision` is any text: rows written before 0020 may hold other words, so no check holds it. The lists are `DECISIONS_OF` in `values.ts`.
- **A settled tie.** `claim_tie.tie` gains `settled`: a person said both facts are true. The pair is no longer "in clash" (above).
- **The kind of change** (`claim.change_kind`) says what the batch did to a fact. It is written once, by the Sorter, in the piece of work that sorts the fact (a fact that goes live takes it in a second statement of that work), and a trigger keeps it: a later write may only repeat the same value (`23514` otherwise), so a run that happens twice writes nothing new. A fact written before contract PR 2 keeps null and is counted under no kind. It is what the batch did, not where the fact stands now: a clash decided later keeps `clash`.

| Kind | Screen word | Written by | Meaning |
|---|---|---|---|
| `clash` | Çelişki | the Sorter, on a fact | it clashes with an older fact |
| `touches_confirmed` | Onaylı bilgiye dokunuyor | the Sorter, on a fact | it touches a fact a person confirmed |
| `risky_area` | Riskli alan | the Sorter, on a fact | it is in the area of money and rules, or of people |
| `low_confidence` | Düşük güven | the Sorter, on a fact | the Checker or the Reader was not sure |
| `updated` | Güncellenen | the Sorter, on a fact | it replaces an older fact |
| `confirms` | Doğrulayan | the Sorter, on a fact | it says what a live fact already says, and the two pages are not one origin (0054: a page and the page whose text it repeats never confirm each other) |
| `closes_gap` | Kapanan boşluk | the Sorter, on a fact | it answers a hole or a `gap` fact |
| `new_thing` | Yeni şey | the Sorter, on a fact | it is about a thing the Brain did not have |
| `new_fact` | Yeni bilgi | the Sorter, on a fact | none of the above |
| `repeat` | Tekrar | counted in `tally` only | a file already in the Brain (`upload:seen`) |
| `unread` | Okunamayan | counted in `tally` only | a file that could not be read, was refused or held personal data |

- **A clash group** (`clash_group`): `brain_id`, `record_a` and `record_b` (same Brain, by key; `record_a` is the smaller id, so a pair is one pair), `state` (`open`, `decided`), `decision` (`keep_old`, `take_new`, `both_true`), `decided_by` (a person), `decided_at`, `note` (2,000 at most), `created_at`. It is `decided` if and only if the decision, the person and the time are all set. One group is open for a pair (`clash_group_open`); `clash_group_brain (brain_id, created_at desc)` lists a Brain's groups. `queue_item.group_id` names the group of a `clash` item (by key, and held to the item's own Brain; `queue_open_group` finds the open items of a group). The Sorter finds or makes the open group in the same write (`insert … on conflict do nothing`, then a read).

## The Sorter's queue items (contract PR 2, task B3)

**`allowance` items (0060, contract list 7, line 14).** `queue_item.kind` gains `allowance`: payload `{ level, month }` (80 or 100, the month's first day), no claim, no record, no task. The unique index `queue_allowance_once ((payload->>'month'), (payload->>'level'), brain_id) where kind = 'allowance'` keeps one per Brain, month and level. Written only by the access service, after a step's cost (`api.md`, "A Brain's allowance passed").

After the Checker, the Sorter sorts each new fact of one source (`worker.md`). A fact goes live as onaysız (not yet confirmed by a person), or waits as `proposed` with one open `queue_item` for one of these reasons, held in `SORT_REASONS` (`values.ts`): `clash`, `touches_confirmed`, `area_money`, `area_people`, `low_confidence`, `not_compared`. A few live facts become spot checks. The index `queue_open_claim` serves "one open item per fact"; `queue_open_record` serves `needs_you` of a file; `queue_score_batch` serves the spot checks of a batch.

- **`title`** is one fixed text, chosen by the first reason of the fact in the order above: Çelişki, Onaylı bilgiye dokunuyor, Riskli alan: Para ve kurallar, Riskli alan: İnsanlar, Düşük güven. A spot check is titled Kontrol örneği. A fact's words are never in a title.
- **`payload`** holds ids and fixed codes only. A waiting fact's item (kind `clash` when `clash` is among its reasons, else `approve`): `{ claim_id, record_id, task_id, reasons: SORT_REASONS[], other_claim_ids: uuid[] (at most 5), area }`. A spot check (kind `score`): `{ claim_id, record_id, batch_id, task_id, area }`. The shapes are `sortItemPayload` and `spotCheckPayload` in `api.ts`.
- **One open item per fact.** The item's `claim_id` is the fact, its `record_id` the source.

## Counts kept as work lands (contract PR 2, migration 0021)

The summary of a Brain or of a batch must be read in a fixed number of rows, however large a drop is. So the database keeps the counts **as work lands**, and code cannot forget one. It is a sharded counter, the standard way to count under many writers: no row is shared between them. Each change inserts one small delta row, and a read adds the deltas to a compacted row (the PostgreSQL wiki, "Slow Counting"; Google Cloud, "Distributed counters" in the Firestore guide, https://cloud.google.com/firestore/docs/solutions/counters).

- **Three parts.** `tally_delta`: `brain_id`, `batch_id` (empty: the Brain's), `key`, `n` (a change, never zero, may be negative), `at`. Insert only: no row of it is ever updated, and no two writers touch the same row. `tally`: `brain_id`, `batch_id`, `key`, `n` (never below zero), `updated_at`, unique on `(brain_id, batch_id, key)` with the empty batch counted as one place (`tally_key`): the compacted counts. `tally_sum`, a view run with the reader's own rights: the count of a key is its `tally` row plus the sum of its `tally_delta` rows. **Read `tally_sum`, never `tally` alone.** A key is small letters and underscores, then parts joined by colons (`TALLY_KEY` in `values.ts`). **A missing row is zero**, and a key that adds up to zero is not shown. A summary is the rows of one Brain or of one batch, read by that key in one statement (`tally_delta_read` on `(brain_id, batch_id, key)` and the key of `tally`): about 60 rows for a batch and a few hundred for a Brain (see `TALLY_ROWS_MAX`), whatever the drop's size. Never count a Brain's or a batch's rows on load.
- **Compaction.** The access service calls `tally_compact()` with no argument. It always folds the Brain that `hq.brain` names, never reads `hq.all_brains` (any caller can set that for itself), and answers `42501` when no Brain is named. `tally_compact(brain_id)`, which takes a Brain, is for the owner and the erase and maintenance right only: it is revoked from every other role, so the access service gets `42501` from it. Both fold the deltas of one Brain into `tally` in one statement. They take the delta rows with `for update skip locked` and a try-lock on the Brain, so they never make a writer wait (writers only insert) and two compactions never wait for each other (the second returns 0). They return how many delta rows they folded. `tally_rebuild` takes the same lock and waits for it, so a rebuild never runs beside a compaction. **Who runs it:** the existing worker loop's upkeep; job F1 wires it. No handler calls it yet, so until F1 reads stay right, only slower as deltas pile up.
- **The keys** (`TALLY_KEYS`). Brain: `facts:live`, `facts:checked` (live, trust `checked` or `confirmed`), `facts:confirmed`, `facts:proposed`, `gaps:live` (live facts of kind `gap`), `area:<code>` (live facts of an area), `group:<type key>:things` (things of a type that are not merged), `group:<type key>:facts` (live facts about things of that type, merged things included), `queue:open` and `queue:open:<kind>` (open queue items of the Brain), `spot:right` and `spot:wrong` (spot checks decided, the Reader's accuracy per Brain) and, since contract PR 3, `storage:bytes` (the bytes of every record of the Brain that has a stored copy, `storage_key` set, removed files included). Batch (the batch of a fact is its record's `batch_id`): `files`, `file:<record state>`, `bytes`, `pages` (the batch's records), `facts`, `facts:live`, `facts:proposed` (facts written from the batch's records), `change:<kind>` (by `change_kind`), `area:<code>` (live facts), `spot`, `spot:area:<code>`, `spot:right`, `spot:wrong` (spot checks with that `payload.batch_id`). Since 0022 the batch also has `upload:sent` (every file started, in any state), `upload:sending`, `upload:kept`, `upload:seen` (the kind `repeat`), `upload:refused:<reason>` (by `REASON_CODES` code), `upload:aborted`, `upload:failed`, and `pii` (passages of its files that hold personal data). The kind `unread` of a review is the sum of the batch's refused uploads and its records `skipped`, `failed` and `needs_ocr`. A key that does not fit `TALLY_KEY` is dropped, never written.
- **Who writes.** Only the database's functions. No account inserts or updates `tally` or `tally_delta`: the access service reads the Brain it named, the erase right reads and deletes, the record service and a share link get nothing, and the owner passes only with `hq.all_brains` on. The functions that read and write counts across Brains (`tally_apply`, `tally_counts`, `tally_rebuild`) can be called by no account but the owner; `tally_compact()` is the access service's for the Brain it named; `tally_compact(brain_id)` is the owner's.
- **How it is kept.** One statement-level trigger for each event (insert, update, delete) on `claim`, `record`, `thing` and `queue_item`. Each statement works out its changes grouped by `(brain, batch, key)`, drops the zeros and inserts the deltas in **one** insert. It runs once for a statement, never once for a row: 10,000 facts inserted in pages of 500 take about 1.4 s with the triggers on (`tally.test.ts`). A thing whose `type_key` or `merged_into` changes moves its `group:*` counts, the facts too. A file that moves to another batch takes its facts' batch counts with it. A queue item with no Brain counts nowhere. A count never goes below zero when the rows are right: a count that does would show as drift (the sum shows it, nothing hides it).
- **Compaction schedule.** Compaction runs from the existing worker loop's upkeep (`worker.md`, the loop), not from a handler of its own: after a task that wrote facts, files, things or queue items ends, and on the loop's regular upkeep pass for each Brain that holds more than 1,000 delta rows (a keyed `count` with a `limit`), the loop calls `tally_compact()` for that Brain. The job that wires it is F1. G5 writes no handler. Until F1 lands, nothing compacts.
- **Not kept (contract PR 4, SW5b).** There is no kept bilgi sum per thing: a key per thing would put a Brain past `TALLY_ROWS_MAX`, so a thing's bilgi is the Map's `things[].claims`, counted on the bounded Map read. A drop has no boşluk count: the open questions are the Brain's holes, not a drop's, so a drop's review shows no boşluk. Either needs a design before it is kept.
- **Erasing a Brain.** The erase right (`hq_maint`) deletes the Brain's facts, files, things and queue items first, because their triggers write counts, and deletes the Brain's `tally_delta` and `tally` rows **last**. In that order no count is left behind: a delta row would point at the `brain` row and block its deletion, and a negative delta would fail the shape `tallyRow`. Probe p456 runs this order as `hq_maint`. The triggers do not know a Brain is being erased, so the order is the rule, and the erase job (C7) follows it.
- **Drift and repair.** A truncate, a restore without triggers, or a trigger switched off leaves the rows behind. `tally_counts(brain_id)` works every row of a Brain out again from the facts, files, things and queue items; the seal probes and `tally.test.ts` compare it with `tally_sum`. The owner repairs a Brain in one transaction, with no new migration: `set local hq.all_brains = 'on'; select public.tally_rebuild(b.id) from public.brain b;` (it replaces the Brain's `tally` and `tally_delta` rows with the recount). The migration filled every Brain this way.
- **Two writers at once.** Counts add no wait and no deadlock between writers: a writer only inserts delta rows. (The level rules in "When a level changes" are older and unchanged.) `tally.test.ts` runs two real multi-statement transactions at once in opposite orders, facts then queue items and queue items then facts, with no retry, and checks that nothing deadlocks and the counts stay exact.

## Big files, page ranges, where a passage stands, personal data (contract PR 2, migration 0022)

- **`batch`**: `id` (made by the screen, the `batch_id` of the files; `record.batch_id` keeps no key, because old rows have no batch row), `brain_id`, `hint` (200 characters at most; a hint for the Sorter, never an instruction; the one column that changes after the row is made), `files`, `bytes`, `pages` (the preflight's estimate), `made_by`, `made_at`. The index `batch_brain (brain_id, made_at desc)` serves the list of drops.
- **`upload`**: one line for each file of a drop. `batch_id` and `record_id` are in the same Brain, by key. `name` (1 to 255 characters, no control character, no `/`; contract PR 3), `path` (1,000 at most), `bytes` (0 to 2 GiB), `last_modified`, `sha256` (64 small hex letters), `doc_kind` (`transcript`), `how` (`one_call` or `parts`), `storage_key`, `r2_upload_id`, `part_bytes` and `parts` (a parts upload names its stored file, its R2 upload, the one part size of 8 MiB and a count of parts that is the file's size over the part size, rounded up; a one-call upload has none of the three), `state` (`sending`, `kept`, `seen`, `refused`, `aborted`, `failed`), `reason` (a `REASON_CODES` code), `record_id`, `replaces` (contract PR 3, migration 0024: the record a new file stands in for, same Brain by key, kept from `POST uploads` or the one-call `POST files` to the end; after the new file is read, the access service proposes a `replace_file` set from it), `made_by`, `made_at`, `ended_at`. A `kept` or `seen` file has its record (the new one, or the one the Brain already had); a `refused` or `failed` one has its reason; any state but `sending` has `ended_at`. Indexes: `upload_batch (brain_id, batch_id, made_at, id)` serves the lines of a drop, `upload_open (made_at) where state = 'sending'` the sweep of the 7th day.
- **`upload_part`**: `upload_id` (same Brain), `n` (1 to 10,000), `bytes`, `etag`, `at`. Key `(upload_id, n)`: a part sent again replaces its row. R2's Worker binding cannot list the parts of an upload, so the etags are kept here for the call that completes it.
- **`record_part`**: one range of a long file. `record_id` and `task_id` are in the same Brain. `n` from 0, `page_from` from 1 and `page_to` (at most 49 pages after `page_from`, so a range is at most 50 pages: `PAGE_RANGE_PAGES`), `state` (`queued`, `parsed`, `needs_ocr`, `failed`), `text_key`, `chars`, `reason`, `updated_at`. Key `(record_id, n)`. The record service reads and writes it in its Brain; the access service reads it.
- **Where a passage stands.** `passage.page` is the page of the original file, from 1: a PDF's page, a slide's number, a sheet's place; empty for a file with no pages, such as a web page or a text file. `page_last` (not before `page`) is set when the passage runs onto later pages. `page_char` (from 0) is where the passage starts in its page's text. A citation opens the file on `page` and finds the quote there. `part` (key `(record_id, part)` to `record_part`) says which page range a passage came from until the ranges are joined; after the join it is left empty and every offset points into the record's one text. A share link reads none of `page_last`, `page_char`, `part` and `pii`.
- **Personal data.** `passage.pii` is a list `[{ kind, start, end }]` with offsets into the passage's `body` (`PII_KINDS`: `tc_kimlik`, `iban`, `phone`, `email`, `plate` and, since contract PR 3, `card`: a payment card number of 13 to 19 digits, whole or in groups split by one space or dash, that passes the Luhn check; the record service's finder is the F3 follow-up's), written by the record service when it cuts passages. A passage with at least one span is level 3 or more; otherwise its record's level, as before (`passage_inherit`). A fact is never below its passage's level (`claim_level`), and when a passage's level changes (its spans written or cleared, or its record's level moved) the trigger `passage_level_changed` moves the facts that rest on it, once for a statement. One phone number therefore makes one passage level 3, not a whole file of 300 pages. **A Brain may hold level 3 back whole (contract PR 3, `brain.hold_level3`; `events.md`, "Personal data and the model").** **Who sees it (contract PR 3):** A passage with a span is level 3 or more, so a person below level 3 never gets it, and a share link and a room edition never do. A person at level 3 or more sees it whole, with its spans marked: the sheets send `pii` with the text (contract PR 3). A screen line about personal data says who may see it ("yalnızca 3. düzey ve üstü görür"), never that it is hidden. The index `claim_passage` finds the facts of a passage.
- **`record.summary`**: one line (240 characters at most) on what the file holds, written by the access service after the file is read. The record service has no grant on it, and a share link does not read it. Its level is the record's. The record service reads the other columns of `record` by a list of columns (migration 0022).
- **The batch report.** `report.scope` has a fourth value, `batch`. Its `scope_key` is the batch's id (a check holds the form); it is never a room edition. See `api.md`, "Drops and uploads".

## Grades, gold cases, change sets (contract PR 2, migration 0023)

- **`grade`**: one grade of one final output. `task_id` (the work; the task that owns the output: for a round's close, the `research-close` task that asked for the edition, contract PR 4), `report_id` or `output_id` (what was graded), or neither when the graded task made no report or output (a meeting's debrief: its facts are what is graded; contract PR 3), `worker`, `card_n` (the card version), `grader_task_id` (unique: one grader task gives one grade), `scores` (a list `[{ key, score 0 to 2, why }]`), `total` (0 to 1, the weighted share) and `passed` (the total against the card's `rubric.pass`). Added once, never changed or deleted by the access service.
- **`gold_case`**: a rejection kept as a test. `worker`, `card_n`, `queue_item_id`, `claim_id` (unique: kept once), `record_id`, `passage_id`, `reason` (one of the five reject reasons), `fix` (what it should have written; empty means nothing), `made_by`, `state` (`active` or `retired`). Only `state` changes.
- **`change_set`** and **`change_set_line`**: a correction of many facts, or an action on a file. `kind` is `fix`, `remove_file`, `replace_file` or `resort_file`. A fix has the person's words (`instruction_record_id`) and at most 2,000 lines; a file kind names its `record_id`; a replacement names `new_record_id`. `state` is `proposed`, `approved`, `applying`, `applied`, `undoing`, `undone`, `dismissed` or `failed`. A set is approved once and undone once, within 30 days of `applied_at` (`undo_until`). A line is `retire` or `replace` (a `replace` names its `new_claim_id`), keeps the fact's `before_state` so an undo restores it, and has its own `state` (`waiting`, `applied`, `undone`). One fact is in a set once.
- **Change sets: the rules** (B10 builds to them).
  - **A proposal.** A worker never changes a fact in place. It writes its new facts `proposed`, with the set (rule 7), and one line for each fact it would retire or replace. Nothing in the set is live until a person approves it.
  - **Approve.** `POST changes/:id/approve` (or `approve` on its Bekleyen item) applies every line: `retire` puts the fact `rejected`, or `superseded` when a `replace` line names it; `replace` makes the line's new fact `live`. Each line keeps the fact's `before_state` first.
  - **Undo.** Within 30 days of `applied_at` (`undo_until`; after that `409 too_late`), `POST changes/:id/undo` puts every line back: the old fact gets its `before_state` again and the new facts become `rejected`. A set is approved once and undone once.
  - **A stale line** (contract PR 3, as `applyPage` does it). When a page is applied, each line reads its fact as it is now. A line whose fact is no longer `live` or `proposed` does nothing, and the new fact of its `replace` line becomes `rejected` with `retired_reason` `stale`. A `replace` line whose new fact is no longer `proposed` does nothing too, and its old fact stays. The line still records the state it found in `before_state`, and the page's step counts what it applied and what it skipped.
  - **What an undo leaves** (contract PR 3, as `undoPage` does it). An undo puts back only what the set did. A line whose `before_state` was not `live` or `proposed` did nothing and undoes nothing. A fact that someone changed after the apply is left as it is, and counted as left. A fact whose file was removed since is left as it is (except the lines of a `remove_file` itself). The items the set closed (`decision` `superseded`, `payload.closed_by_set`) open again when their fact is live or proposed again. A new fact the undo rejects gets `retired_reason` `undone`, and the open items on it are closed. The page's step counts what it restored and what it left.
  - **The retired reasons a set writes** are `change_set` (a fact it retired or replaced), `stale` (a new fact whose line found its old fact gone) and `undone` (a new fact an undo rejected).
  - **Nothing is deleted.** Facts, lines and sets are kept, so the history can be read and an undo is exact.
  - **Pages.** A set is applied and undone in pages of at most 500 lines, each page one piece of work, the set `applying` or `undoing` until its last page. A task taken again after a lapse goes on from the lines' states (`waiting`, `applied`, `undone`), never from the start. `lines` on the set holds the number of its line rows (at most 2,000 for a `fix`); the writer keeps the two equal, and the database does not count them.
  - **Approval in Bekleyen.** A `fix` proposal is a `queue_item` of kind `approve` with `payload { change_set_id }` and `points_at.type = 'change_set'`. One open item for a set.
  - **A removed file** (`remove_file`). It is applied at once by the person's own action, with no proposal: `record.removed_at` and `removed_by` are set, and its facts are retired by the set's lines (state kept in `before_state`). A removed record is read by **no worker and no search**: the Ask search, the passage words and the meaning search, the workers' reads and the file list's default view all filter `removed_at is null`. Its passages stay in the table. Undo clears `removed_at` and `removed_by` and puts the facts back. The same file is not removed twice (`409`).
- **`record.removed_at`, `removed_by`**: a removed file. Both or neither (`record_removed_both`): a file with the time has the change set that removed it, and the other way round, so a file is never removed without a set, its lines, its `before_state` and its undo. `removed_by` is that set. The key to the set (`record_removed_by_same_brain`) is deferred to the end of the piece of work and has no delete action: the set and the file point at each other (`change_set.record_id`), and the erase right deletes the set, its lines and the file in one piece of work, which commits clean. Deleting the set alone is refused at the end of the work. The record service and a share link read neither.
- All four tables are sealed. The record service and a share link read none of them. The erase right reads and deletes them.

## Deploying migrations 0019 to 0023

- **Old code keeps working while the migrations are applied.** No index or function that code on `main` uses is changed in a way it cannot find: `task_one_follow_up` (0004) stays exactly as it is, which is why page-range tasks and a round's fetcher tasks use trigger `ask`. No later migration has to drop anything.
- **Indexes are built without `concurrently`** (the runner works in one transaction), on `claim`, `task`, `record` and `queue_item`. With today's data that holds a short write lock on each. Plan the deploy for a quiet moment. If a table has grown large by the deploy, the lead decides how to build its indexes.
- **The counts fill themselves.** 0021 ends with `tally_rebuild` for every Brain. After it, nothing compacts the deltas until job F1 wires `tally_compact()` into the loop's upkeep (reads stay right, only slower as deltas pile up). See "Compaction schedule" and "Erasing a Brain" under Counts.

## Contract PR 3 (migrations 0024 to 0027)

Written by task G6. The owner's yes: esad, 6 Dec 2026, 3:57 PM Istanbul, "ok for storage, personal data and wordings". The calls are in `api.md`, "Phase 6".

- **`upload.replaces` and the erase right (change 2, migration 0024).** The key `upload_replaces_same_brain` is `on delete set null (replaces)` and has the index `upload_replaces (brain_id, replaces) where replaces is not null`. So the erase right can delete a removed record that a newer upload names: the upload stays and loses its `replaces`, and no delete of a record scans all of `upload`. Probes 475 and 476.
- **Locks while the migrations run (contract PR 3).** The runner applies each file in one transaction and holds every lock until it commits, and the indexes are built without `concurrently`. So writes to `claim`, `passage` and `queue_item` (0025), to `run_step`, `upload` and `record_part` (0026, whose checks are made again and scan the table) and to the counts (0027, which ends with a recount of every Brain) wait until the migration ends. On a large Brain, run them at a quiet hour.
- **Bounded reads for the sheets and the queue (change 6, migration 0025).** Five indexes, no new column: `claim_to (brain_id, to_id) where kind = 'relation'` (a thing's ties, read from the far end), `claim_replaced_by (brain_id, replaces) where replaces is not null` (the newest fact that replaces a given fact), `claim_about_live (brain_id, about_id, kind, created_at desc, id desc) where state = 'live'` (a thing's facts, paged), `passage_record_order (record_id, page, start_char, id)` (a source's text, paged in the order the sheet reads it) and `queue_open_unbrained (created_at) where state = 'open' and brain_id is null` (the queue total's items that have no Brain).
- **Storage (change 20, migration 0027).** Storage: 50 GB a Brain (`STORAGE_ALLOWANCE_BYTES`), a warning from 80%, new files refused when full (`409 storage_full`). What counts is the bytes of every record of the Brain that has a stored copy (`storage_key` set), removed files included (their copy stays until the Brain is erased), counted as work lands in the Brain-scope key `storage:bytes`, never summed on load. The function `tally_record_brain_keys(storage_key, bytes)` gives the row; the three record triggers and `tally_counts` carry the branch; the migration ends with a recount of every Brain. `STORAGE_ALLOWANCE_BYTES` is 50,000,000,000 (50 GB as esad said it, in decimal bytes) and `STORAGE_WARN_SHARE` is 0.8.
- **A switch that holds back level 3 (change 17, migration 0026).** `brain.hold_level3` (boolean, not null, default false). `hq_app` may update it (a column grant, no other); the record service and a share link read the table `brain` by a list of columns and get nothing new. It is set through `POST privacy` (`api.md`), which writes one `audit` line `brain.hold_level3` with `{ on }` only. The reason code `held_back` joins `REASON_CODES`, so `run_step.reason`, `upload.reason` and `record_part.reason` take it (their checks were made again with the new list). The batch summary has one more possible key, `upload:refused:held_back`, and stays under `TALLY_ROWS_MAX`.

## Contract PR 4 (migrations 0028 to 0031)

Written by task C13. The owner's yes: esad, 8 Dec 2026, "yes on the contracts"; 0031 from the lead's rulings on the review, 8 Dec 2026. No table and no row changes.

- **The triggers on `claim` cost less (migration 0028).** `claim_level` runs only when a column it reads is written (`brain_id`, `record_id`, `passage_id`, `about_id`, `to_id`, `section_code`, `sensitivity_stated`, `sensitivity`). Every path that moves a fact's level writes `set sensitivity = sensitivity`, so a level is still worked out on every write that can change it, and a level written by code is still ignored. `tally_claim_keys` has no `search_path` of its own, so PostgreSQL inlines it: it is plain SQL, immutable, reads no table, and no role but the owner may call it (probe p477; p75 names it as the one exception). `tally_claims_changed` counts only the rows whose `brain_id`, `state`, `trust`, `kind`, `section_code`, `change_kind`, `record_id` or `about_id` changed; the sums are the same as before. Its one statement runs through `execute` (fixed text, no value joined in), so it is planned at each call with the true sizes of the changed rows: a plan kept from a small update made a level write of 5,000 facts take 5,000 x 5,000 steps. A decide of 3,000 items is held under 3 s again (`queue-scale.test.ts`), and a file's level write of 5,000 facts under 10 s (`file-level.test.ts`). Probes p477 to p481 and p486.
- **The end of a page read wakes its round (migration 0029).** When a `fetcher` task leaves `running` for `done`, `failed` or `stopped`, the database sets `wake_at = now()` on the queued `research-plan` roots of its Brain (`parent_id` empty) whose `wake_at` is still ahead. The trigger runs as the owner: the record service gains no right on another task and cannot choose which task wakes. So a round no longer waits up to 90 s after its last read failed. Probes p482 to p484.
- **A lock leaves a trail (migration 0030).** `share_unlock()` writes one `audit` line `share_link.locked` with `{ tries }` only, in the statement that locks the link. No other answer writes a line, and the line holds no hash, code or token. Probe p485.
- **A guest reads only what a person approved (migration 0031).** A link reads only the facts that its own frozen room edition cites (`report_claim` rows with `used`, through `share_claims()`, which runs as its owner), besides every rule below. A fact marked for the room after that edition was frozen is not on the guest's Map until a person approves a new edition and the link shows it. A link with no report reads no fact. `share_expires_at()` gives the guest the end of its own open link, and null when the link is not open. Probes p487 to p489.

## A Brain's own sections (migration 0039)

Contract yes line 15 (sitting 3, Alanlar). The letters belong to the kind of Brain. They are stored in facts, things, questions and share links, so they never change.

- **`brain_section`**: a Brain's own `name`, `color` and `definition` for one section of its kind, keyed by `(brain_id, code)`. An empty field means "as the kind says". Going back to the kind is deleting the row. A letter the Brain's kind does not have is refused with `HQ001` (by `section_floor`, as for facts). A name is 1 to 60 characters, a definition 1 to 2000. `updated_by` and `updated_at` say who changed it last. Sealed like the knowledge tables.
- **Colours are token names.** `brain_section.color` is `data-1` to `data-6`. `section.color` is a token name too, and the migration turned the old hex values into them. A section that is ours only may keep `grey-4` or `grey-5`; no other section may. Our own Brain has seven sections and six data colours, so Dersler (L) shares `data-1` with Teslim (D).
- **`section.definition`**: the kind's default definition, for the Reader. Empty until written in `config/sections.yaml` (`definition`) or Kurallar.
- **`brain.sections_version`** starts at 1 and goes up by one each time a definition of that Brain changes (a write or a reset that changes what the Reader reads). A new name or colour moves nothing and leaves it. **`exam_run.sections_version`** is the number an exam run ran on, empty for runs before 0039.
- **Who reads it.** The access service reads, adds, changes and deletes the rows of the Brain it named (a reset deletes). The erase right reads and deletes. A share link reads `name`, `color` and `definition` of its own Brain's sections that the link shows and that are not ours only. The record service reads none. Probes p533 to p542.

## A Brain's package (migration 0038; sitting 3, task S3-10)

The owner's yes: contract lines 16 and 21 of 10 Dec 2026. The calls are in `api.md`, "A Brain's package". A Brain's spend this month (contract list 7, line 13) is one function, `brainMonthSpend` in `data/money.ts`: the money wrapper weighs a call against it and `GET package` shows it, so the two never differ.

- **`package`**: what a customer signed. `month_usd` (the work allowance of a UTC calendar month), `per_team_usd` (or empty), `ask_reserve_usd` (Ask's own reserve, never more than the month), `storage_bytes` (above zero), `seats`, `teams`, `rounds` (each empty or 0 and up), `starts_on`, `ends_on` (empty while open; after the start), `paper` (the contract file it comes from, 1 to 500 letters, or empty), `created_by` (empty only for the seed), `created_at`. Money never below zero.
- **One open package a Brain.** A unique index on `brain_id` where `ends_on` is empty. A new package closes the open one on its start, in the same transaction. A closed package is never opened again or given another end: a trigger refuses it. So the rows of a Brain are its history.
- **`package_lift`**: `month` (the first day of a UTC calendar month), `amount_usd` (above zero), `reason` (1 to 500 letters, not only spaces), `created_by` (a person), `created_at`.
- **Sealed** like the knowledge tables: the access service reads and adds rows of the Brain it named and changes only `package.ends_on`. The erase right reads and deletes. The record service and a share link get nothing. The owner passes with `hq.all_brains` on.
- **Starting numbers** are in `config/packages.yaml`. They are placeholders until the owner sets them. `pnpm db:seed` gives our own Brain the package the file names under `own`, once: a package it already has is kept. A Brain with no package keeps 50 GB of storage (`STORAGE_ALLOWANCE_BYTES`, equal to `default_storage_bytes` in the file).
- Probes p523 to p532.

## Jobs and the wait for a person (migration 0040)

Contract yes of 10 Dec 2026, lines 22 and 23 (Muhammed, "Yes to all 48", ledger W26); page `plan-thursday/designs/4-agent-area.md`, step 4b.

- **A job.** A job (iş) is one run of a team on one thing a person could accept or reject as a whole: the first task (`parent_id` empty) and every task below it, each one step (adım). `task.root_id` is the id of the job's first task; a first task's is its own id. The database writes it on insert from the parent's and keeps it on update; a value a login sends is ignored. It runs as the owner, so the record service's follow-ups get theirs from a round they cannot read, and the record service gains no right. A step with no steps below it that is moved to another parent (no code does this) takes the new parent's job; a task with steps below it keeps its parent, a first task stays a first task, and no task is its own parent. The migration rewrites every task row under one lock and gives up after 10 s of waiting for it (`lock_timeout`): deploy it at a quiet moment. Tasks from before 0040 got theirs from their parents. A job's tasks are read through the index `task_root (root_id, created_at)`. The first tasks of jobs by worker, newest first, through `task_worker_root (worker, created_at desc) where parent_id is null` (0059, contract list 7, line 10): one team's jobs in one Brain, a team's last job, and one team's jobs across Brains. Probes p543 to p547.
- **Waiting for a person.** `task.state` has a seventh value, `person` ("Sizi bekliyor"). A task is `person` exactly when it has `wait_reason` (`approve` an approval at a gate, `question` a question the agent asks, `cap` a cap was reached: `TASK_WAIT_REASONS`), `wait_since` and `wait_until` (after `wait_since`; the code sets it, `PERSON_WAIT_DAYS` = 7 by default). `wait_item` may name the Bekleyen item that carries the question, the approval or the cap card; only a waiting task names one. A waiting task holds no lease, so the loop never takes it, and it costs nothing. After the answer the access service puts it back to `queued` with the four fields cleared; the step reads the Brain again and repeats nothing it already wrote. The record service cannot make a task wait (it may not write `wait_reason`). Tasks that wait for a person are read through `task_person (wait_until, id) where state = 'person'`. `waiting` keeps its old meaning: a record-service follow-up waiting for its money, never a person. Probes p548 to p550 and p557. 0049: how long a step of a Brain waits is `brain.person_wait_days` (1 to 90, default 7); a step's question is a `queue_item` of kind `question` (payload `questionPayload`: the question, its choices, the agent's pick and reason, and the person's `chosen` once answered).
- **Why a task stopped.** `task.stop_reason`, only on a `stopped` task: `ended` (a person pressed "İşi bitir"; `ended_by` names the person, and only `ended` names one), `cap` (a cap was reached and not raised), `wait_expired` (nobody answered by `wait_until`), `brain` (the Brain was paused, archived or erased): `TASK_STOP_REASONS`. Stops from before 0040 and stops the code does not name yet have none; their handover says why. Probes p551 and p552.
- **`job_note`**: a person's note to a running job: `brain_id`, `job_id` (the job's first task, same Brain by key; a task below it is refused), `person_id`, `body` (1 to 2,000 characters), `created_at`. Sealed. The access service reads and adds in the Brain it named, never changes or deletes; the erase right reads and deletes; the record service and a share link read none. The next step of the job starts with its notes on top. Probes p553 to p556.

## An upload job and a job's result (migration 0042)

Contract line C6, his yes of 10 Dec 2026, 9:51 PM ("Yes to all six", ledger W30); the work-area page (W1.3, W3.2).

- **An upload job.** A drop had no task above its files: each file's parser task is a first task of its own. The parser tasks cannot go under one parent (`task_one_follow_up` allows one `event` task per parent and worker, and the record service takes a parser task's parent for the file's first parser task). So when the access service makes a new `batch` row (`POST batches`, or the first file of a drop that has none), it writes in the same piece of work one first task: `worker = 'upload'`, `kind = 'upload'` (a new value of `task.kind`), `trigger = 'hand'`, `asked_by` the person, `state = 'done'`, `input = { batch_id }`, `dedupe = 'upload:<batch id>'`. A check holds that an upload task has no parent, no money, is `done` or `stopped` (so the loop never takes it) and names its drop once. Where it stands is read from the drop's counts (`api.md`, "Jobs"). Drops made before 0042 have none. A person's upload jobs are read through `task_upload (asked_by, created_at desc) where kind = 'upload'`. Probes p588, p589. Its tile also counts the drop's facts (contract list 7, line 6): `facts_added` is the batch key `facts:live`, `facts_waiting` is `facts:proposed`.
- **A job's result.** `task.result_kind` (`batch`, `report`, `output`: `JOB_RESULT_KINDS`) and `task.result_id`, both or neither, only on a first task. The id has no key of its own. Only the access service writes them; the record service's column rights leave them out. An upload task's result is its drop from its first write. A research round's first task, and its close's own task, get `report` and the whole-Brain edition's id when the close queues that edition's grade (`queueCloseGrade`). Other jobs get theirs when their builder writes it; until then null. Probes p590, p591.


## A team paused in one Brain (migration 0053, A1.3)

- **`brain.team_pauses`** (jsonb, not null, default `{}`, checked to be an object) holds the teams paused in that Brain ("Duraklat"), by team key (`TEAM_KEY`, as `config/teams.yaml` writes it): `{ "<team>": { first, reason, by, at } }`. `first` is the team's first step when it was paused (pausing again refreshes it), `reason` the one line the person gave (1 to 200 characters), `by` the person's id, `at` when. Resuming takes the key away. It lives on the Brain's own row, like `hold_level3` and `life`, so no new table carries a `brain_id` (p72 and p583 stay as they were) and the same walls hold it as the rest of the row. `hq_app` may update this column only (a column grant). The record service reads `brain` by a list of columns and gets nothing new.
- **What it holds.** A task is held while a team is paused in the task's Brain whose first step is the worker of the job's first task (`root_id`): research-plan for Araştırma, parser for the Beyin team. Only the first step: a worker that is a later step of several teams (checker, grader) also starts jobs of its own, and those are no one team's. The function `team_held(brain, root)` answers it for the record service (security definer, so it needs no right on a research job's first task); `team_paused(brain, root)` answers the same for the access service with its own rights (security invoker, so the walls of a session hold). A task of another Brain answers no. To the planner each is one filter, so a take's plan stays as it was. The loop's take, the funding of follow-ups, the house check (a paused team's queued steps keep nothing up; one already running does) and the record service's take all read it beside `worker_switch`. A step already running finishes; its follow-ups are made and wait. Other Brains go on. The old one-agent switch (`worker_switch`) stays for engineers, with no screen; either holds a task.
- **What it says.** The loop's paused note (`run_step` note, reason `paused`) is written on the oldest due task of each paused team in its Brain, so a job's `why` reads `paused`. Each change writes one audit line, `team.pause` (with the team and the reason) or `team.resume` (with the team), object `brain:<id>`.
## Links and who made a thing (migration 0055)

Page 8 of the plan (`plan-thursday/designs/8-things-and-links.md`), task T8-2. The owner's yes: his card tap of 11 Dec 2026, 12:31 PM, "Yes to all three". No row changes.

- **`thing.made_by`**: the person who made a thing by hand ("Alt grup yap", a typed name). Empty: the engine made it. Set when the thing is written and never changed or cleared after (`thing_made_by_rule`, `23514`), as `listed_from` (0050). The access service writes it; a share link never reads it (its column grant of 0002 does not name it); the record service writes no thing. Probe p648.
- **`relation_kind`**: the link words. A shared word has no Brain and a `pack` (`core`, or a sector's name); every Brain starts with core's, seeded by `pnpm db:seed` from `config/relations.yaml`: the 14 of page 8 (yönetir `manages`, çalışır `works_in`, sunar `offers`, üretilir `made_at`, müşterisi `customer_of`, tedarikçisi `supplies`, parçası `part_of`, sahibi `owns`, kullanır `uses`, kurar `builds`, yerine geçer `replaces`, rakibi `rival_of`, uyar `follows`, ortağı `partner_of`) and one code-only word, `replaced_by` (yerini aldı: a paper replaced by a newer paper, task P9). A Brain's own word has its Brain and no pack. Columns: `key` (what a link stores), `label` (Turkish, on screen), `words` (the plain English words the link step writes that mean it), `code_only`, and for a Brain's own word `proposed_by` (the worker that heard it) and `approved_by` (the person who kept it). A key, its owner and `code_only` never change; a new word of a Brain never takes a key of core or of its pack (`23514`), the seed stops rather than add a shared word whose key a Brain owns, and a Brain's pack changes only if no word it owns takes a key of the new pack and no live link of it names a word only the old pack gave (`brain_pack_keeps_links`, `HQ003`).
- **A taught word.** A plain word the link step writes that maps to no key is kept as said: code adds it as the Brain's own word (`proposed_by` the worker, `approved_by` empty) and writes the link with it. A Brain's own word with no `approved_by` is one Teach card in Bekleyen (T8-4's screen, not built here). No new item kind.
- **The check.** A claim of kind `relation` names a key of its Brain's list: its own words, its pack's, core's. Any other word is refused (`claim_relation_listed`, `23514`), on insert and when the word, the kind or the Brain is written; a link stored before 0055 is never refused for a change of anything else (its state, its trust). A code-only word is refused from the link step (`worker = 'linker'`) and a Brain never owns one.
- **Who reads it.** Rows with a Brain are sealed like every knowledge table. The access service reads the shared words and its own Brain's, adds and changes only its own Brain's, never deletes. The erase right reads all and deletes a Brain's own. A customer's session (0052's wall) sees the shared words and its own Brain's, and writes only its own (p633). The record service and a share link read nothing (a share link reads a link's key on the claim, never this table). The seed writes the shared words as the owner.
- **The link step's reply** (`linkerReply` in `packages/contracts/src/api.ts`): `{ "things": [{ "name", "kind" }], "links": [{ "a", "rel", "b", "quote" }] }`, each thing with one of the Reader's nine kinds. Names as the text writes them; `rel` in a few plain English words; `quote` the text's own words, at most 40. Code keeps a link only when its quote is in the piece and names its ends as `worker.md` says ("The link step").
- **Before deploy**, a person counts links that name a word not on the list (made before 0055; none is known): `select relation, count(*) from claim where kind = 'relation' and relation not in (select key from relation_kind where brain_id is null) group by 1`, with `hq.all_brains` on. Such a link is never refused for a change of its state, but a copy of it (a fix, a move, a re-sort) is.
- Probes p648 to p654.

## The danger zone and the erase (migration 0041; sitting 3, task S3-16)

The owner's yes: contract lines 19 and 20 of 10 Dec 2026. Ruling P43 sets the waits.

- **Read on the Brain's card (contract list 7, line 16).** For a Brain marked for deletion, `BrainCard.delete_after` is `brain.delete_after` and `delete_asked` is the asker and time of its newest `erase` request that was not cancelled, read in that Brain.
- **`danger_request`**: one Yok et action a founder asked for on one Brain. `action` is `flush` (Boşalt), `rebuild` (Yeniden kur), `restore` (Geri yükle) or `erase` (Kalıcı sil). `asked_by` (a founder), `confirmed_by` and `confirmed_at` (a second founder, both or neither), `cancelled_by` and `cancelled_at` (any founder, both or neither), `counts` (what the screen showed, such as `{"records": 12, "facts": 340}`: numbers only, never below zero), `snapshot_key` (where the copy made first is kept; empty until it is made, 1 to 500 letters), `created_at`.
- **What the database refuses** (`23514`): a confirm by the asker; an asker, a confirmer or a canceller who is not a founder or whose sign-in is off; a request both confirmed and cancelled; a second confirm, a second cancel or a second copy; any change of the Brain, the action, the asker, the numbers or the time; Boşalt or Kalıcı sil on our own Brain.
- **Who reaches it.** Sealed like the knowledge tables. The access service reads and adds the requests of the Brain it named, and changes only the confirm, cancel and copy columns. It deletes none. The erase right reads and deletes. The record service and a share link get nothing.
- **`danger_act`**: the log of every danger act, with no content. `brain_id` (a bare id with **no key** to `brain`, so the line outlives the Brain), `action` (the four above, `archive`, `unarchive`, `pause`, `resume`, `to_be_deleted`, `cancel_delete`, `export`, `copy`, and `erased`), `done_by` (a person), `confirmed_by` (another person, or empty), `at`, `counts` (numbers only), `keep_until` (three years from the day it was written). It has no name, no reason and no other text. The database writes `at` and `keep_until`; no account may.
- **Who reaches the log.** Not held to one Brain: founders read the whole log. The access service reads every line and adds any act but `erased`. The erase right reads and adds only its `erased` line, signed when the Brain is gone. Nobody changes a line. The erase right deletes a line only after its `keep_until` day. The record service and a share link get nothing. The owner passes with `hq.all_brains` on.
- **The erase day.** When a Brain moves to `to_be_deleted`, or its `delete_after` changes while it is, the day must be tomorrow or later (`23514`). How many days is the access service's choice, from `config/danger.yaml`: 1 day for a prospect or a target that holds only public facts, 14 days for a prospect with an uploaded file, a customer or a sector Brain. Our own Brain has no wait: it is never deleted.
- **What the erase right may delete (C7).** Every table with a `brain_id`: the knowledge tables, `package`, `package_lift`, `brain_section`, `danger_request`, and since 0041 the Brain's `task`, `queue_item` and `share_link` rows, the `share_open` rows of those links, and the `brain` row itself, only while its life is `to_be_deleted`. A task's steps (`run_step`) and worker beats go with the task, by the key (`on delete cascade`): the erase right still never reads a step. Our own Brain's dot that opens an erased Brain (`thing.opens_brain`) loses its link (`on delete set null`). A copy (`brain.copy_of`) still blocks the erase of the Brain it came from: erase the copy first. The access service still deletes no Brain.
- **The order.** Share opens; then every table with a `brain_id` again and again until nothing more goes, with `tally` and `tally_delta` last (see "Counts kept as work lands"); then the `brain` row; then the `erased` line in `danger_act`. Probe p544 runs this as `hq_maint`, and p545 finds no row of the Brain left in any table with a `brain_id`, a table added later included.
- **The money of an erased Brain stays in its month.** Deleting a step (only the erase does, through its task) writes its cost and time into `spend_kept` (no Brain, no task, no content). The month's money, for the caps and the top bar, adds `spend_kept` in the month's window, so an erase never frees room under the house cap. `hq_app` reads it; nobody writes it but the database.
- **Who signs a line of the log.** A founder for every act; an engineer too for pause, resume, archive and unarchive. Since PR 314 the access service lets only a founder archive and unarchive (`routes/archive.ts`); the database would still take an engineer's line for those two. A confirmer is a founder. A switched-off person signs nothing (`23514`). On a danger request only the person acting now is checked, so a request whose asker was switched off later can still be confirmed or cancelled; the time of a confirm or a cancel is the database's.
- The keys changed here (step and beat to task, dot to Brain) are added `not valid`, so the migration does not read the big tables under their locks; every old row already held the same key.
- Probes p558 to p587.

## Money in a task

Three columns of `task` hold money, all in dollars:

| Column | What it means |
|---|---|
| `budget_usd` | The run's cap. A call that would take spent plus held plus its worst case above it is not made |
| `spent_usd` | Money spent: the cost of the steps written for this task, nothing else |
| `held_usd` | Money held: the worst case of each call on its way, from just before it is sent until its step is written. Then the hold goes and the real cost goes into `spent_usd`. Never below 0 |

Every cap counts spent plus held, so calls at the same moment cannot pass a cap together.

A model step carries the id of its call in `run_step.call_id`. The wrapper makes one id per call. A task has at most one step per call id, and the database refuses a second one. So when the answer to a step's commit is lost and the wrapper writes it again, the second write is skipped: it adds no cost to `spent_usd` and takes no hold from `held_usd`. Only the access service writes `call_id`. Every other step, and every step written before migration 0005, has none.

**The batch door (contract list 4, CA4, migration 0048).** A request sent through the provider's batch door is out for up to 24 hours. Its hold stays in `held_usd` as for any call, and it has a row of its own in `model_batch`, written right after its hold and before it can leave:

| Column | What it means |
|---|---|
| `id` | The call's id: the step's `call_id`, and the request's `custom_id` at the provider |
| `task_id`, `target`, `model`, `worker_version` | The task that asked, what it worked on (never content), the routed model, the card's version |
| `hold_usd`, `swept_up_to` | The worst case it holds, and the sweep's last release of that task when it was held, so its step takes back only its own hold |
| `request_sha256` | The hash of the masked request. Never the request: the request lives only in the memory of the process that sends it |
| `batch_key`, `provider_batch_id` | Our key of the send it went in, and the provider's batch id once the provider has it |
| `state` | `gathering` (held, waiting to leave), `sending`, `open`, then one end: `succeeded`, `errored`, `expired`, `canceled` (the provider's result types), `maybe_billed` (the send's answer was lost, or no result came for it), `not_sent` |
| `told_at` | A failed end was told to the task that asked; its next ask sends the request again, as a new call |
| `created_at`, `sending_at`, `sent_at`, `checked_at`, `ended_at` | When it was held, when its send began, when the provider had it, when it was last looked at the provider, and when it ended |

- **Sent once.** A task that asks again for the same target finds its row. While the row is out, nothing is sent again, by batch or the normal way. A runner that starts again finds every row, so a request is never paid twice. The database holds it too: one row out at most for each task and target (the unique index `model_batch_one_out`, probe p612), so a second runner's row is refused and that runner waits. A send that is slow is not counted lost: its rows stay the sending process's until the provider answers, and a row still `sending` is counted lost only 30 minutes after its send began, three times the longest a send may take.
- **Settled once.** A request's row moves to its end and its step is written, with its call id, in one piece of work (Money rule 4 in `events.md` says what each end costs). Each row has its shape, held by a check (`MODEL_BATCH_STATES`, probes p610 to p612).
- **No Brain text.** The row holds ids, a hash and money. It has no `brain_id` (its task has one) and is not sealed. Only the access service reads and writes it (`hq_app`: select, insert, update). The record service, a share link and `hq_maint` get nothing. Nobody deletes a row.
- **Replies.** A reply is kept only in the memory of the loop process until its task reads it, masked. After a restart it is downloaded again from the provider, once for each batch. Memory keeps at most 20,000 replies; past that the oldest batch's go and are downloaded again if asked. A reply that cannot be read now leaves its task waiting, not failed. It is never stored.
- **Off still settles.** A loop process whose provider has batches always looks at the requests still out and settles them, even when no Brain is on the list. A Brain taken off the list never sends by batch again, but what it has out is still read.
- **The price.** `model_price.batch_percent` (0048): the batch door's price as a share of every price of the row, 50 = half, from the provider's price page with its date (`config/models.yaml`). Empty: the model has no batch price, and its calls go the normal way. Above 0 and at most 100 (probe p613).
- **When it pays.** Only for big drops. Measured on 300 small invented files (11 Dec 2026): the batch lane wrote every Reader fact 14 minutes after the files were kept and finished every step at 20 minutes, against about 2.5 minutes on the normal lane. It is for drops where the key's rate limit bites (5,000 files were projected at 5.5 hours on the normal lane).
- **29 days at the provider.** Provider batches are not zero-data-retention eligible: the provider keeps a batch's results 29 days (source https://platform.claude.com/docs/en/build-with-claude/batch-processing, read 2026-12-10). So the batch door is **off**, and on only per Brain (Muhammed's ruling of 10 Dec 2026, "Off; on per Brain by contract"): a Brain may use it only when its customer's contract allows 29 days of storage at the provider. Test Brains and our own Brain may. The list is `batch_brains` in `config/search.yaml` (Brain slugs), **empty in the repository**; a paid run names its test Brain in `HQ_BATCH_BRAINS`. A drop is read through the batch door only when its Brain is on the list **and** it has more files than `batch_lane_from_files`. A Brain not on the list never batches, whatever its drop's size. Only the Reader uses the batch door today.

`held_usd` came with migration 0004, and task A1c moved the holds there. Each column means only what the table says. A screen that shows what a run or a month cost sums `run_step.cost_usd`, never `spent_usd` (`events.md`).

## Levels

Only two levels are written by code. Every other level is worked out by the database, and a value that code writes there is ignored.

| Row | Its level |
|---|---|
| Record | Stated by the writer. There is no default. A file that came from outside (`origin` is `upload`, `share_link` or `import`) is 3 or more until it is sorted, which means until `sorted_by` says who sorted it: `rule`, `model` or `hand` |
| Passage | Its record's level, and at least 3 when it holds personal data (a span in `pii`, 0022) |
| Thing | A person (kind `role`) is 3. Anything else is 1. Never below its section's floor. A person may raise it by hand: that goes into `sensitivity_stated`. A thing with a type has the type's kind, so a person-type thing is `role` and level 3 (migration 0016) |
| Claim | The highest of: its record's level (2 when it has no record, because then it is our own thinking), its section's floor, the levels of the things it is about and points to, its passage's level (0022), and `sensitivity_stated` |
| Summary | The highest level among the live claims of its section in that Brain, and never below the section's floor. It is worked out when the summary is written and when the floor changes, not each time a claim changes. A summary is never shown on a share link |
| Report | The highest of the levels of every claim in its `report_claim` rows, cited or only seen, and the floors of their areas. A claim that cannot be seen counts as 4. Worked out on every write, when a link is added, and when a linked claim changes its level or its state. Code never writes it. Never below 1 (migration 0017) |
| Output | The same rule over `output_claim` (migration 0017) |

- **Floors.** A section has a floor, the lowest level anything in it can have. People (company Brains) and Relationships (our own Brain) are 3. The rest are 1. The areas H and F of a company Brain have floor 1 and are ours only (`us_only`), so a share link never reads them.
- **Stating a level.** Code states a level by writing `sensitivity_stated` on a claim or a thing. Writing `sensitivity` on a passage, thing, claim or summary does nothing. A stated level only adds: the level is the highest of the stated one and what its sources give. So a stated level may be lowered or cleared again, and the level then goes back down, but never below what its record, kind, floor, things and merges give. No writer can state less than the source has, and a claim about a person is level 3 in any section.
- **When a level changes.** Sorting a record, raising a thing or changing a floor moves the passages, things and claims that rest on it, up or down, at once. A level stated higher stays. When two writers meet at the same moment, one waits for the other until the transaction ends, and one of them may be told to try again. The counts of 0021 add no such wait: they are insert-only deltas (see "Counts kept as work lands"). **What a caller retries:** when PostgreSQL ends a deadlock (`40P01`) or a serialization failure (`40001`), it aborts the whole transaction, so the caller runs the **whole piece of work** again from its first statement, never only the last statement; a data module offers one helper for it, and a piece of work never retries by hand inside. So a new claim never keeps an old, lower level. This holds at the default isolation level ("read committed"). A writer at "repeatable read" can keep an old, lower level, so the data modules never use that level for writes.
- **Merged things (migration 0007).** A thing's level is also never below the level of any thing merged into it (`merged_into`), and in a chain the last thing takes the highest of all. The database works it out, so undo (clearing `merged_into`) puts both levels back exactly, and the claims follow. A loop of merges is refused with error `HQ002`.
- **Unknown sections.** A claim, thing or summary in a section that its kind of Brain does not have is refused. Sector Brains have no sections yet, so they cannot hold claims or things until task C3b gives them some.

## What a share link reads

Only this, in the one Brain the link belongs to:

- **The code, always (migration 0017).** A link reads nothing unless the token and its code both match: the request names the hash of the token in `hq.share_token_sha256` and the hash of the typed code in `hq.share_code_sha256`, both with `set_config(…, true)`. A link with no code, a wrong code or a lock reads nothing. A link made before 0017 has no code. A wrong code is counted by `share_unlock()` (below), and ten lock the link for good.
- **Claims** that its own frozen room edition cites (since 0031), and only while they are level 2 or lower, `live`, `checked` or `confirmed` (never a draft), marked `seen_by = 'room'`, and in a section the link lists. A section that is `us_only`, or has a floor above 2, is left out whatever the link lists. So People can never be shown.
- **A record, a passage or a thing** only when one of those claims rests on it or names it, and it is itself level 2 or lower. A thing must also sit in a section the link may show. A person is never shown.
- **Sections and questions** only of the sections it may show, and only of its own Brain's kind. Without a good link it reads none.
- **Its own Brain's section names, colours and definitions (migration 0039)**, in `brain_section`, only of the sections it may show that are not ours only.
- **Its own Brain's name.** Not the names of other Brains, and not its state. It can tell its Brain's kind (a company, a sector or our own), because it reads that kind's sections.
- **Not everything in a row.** It cannot read who or which worker wrote a claim, where a file is stored, or a Brain's summary. Nor a claim's quote, key, trust, checker, verdict, confirmer or reason for retiring: no column added since 0002 is granted to it.
- **Its own frozen room report and the trimmed card, through functions only (migration 0017).** `share_room_report()` returns the link's `report_id` report as `{ id, edition, written_at, body }`, only when that report is a frozen room edition of the link's Brain, its level is 2 or lower, and every fact it links is still one this link may read today (level 2 or lower, live, checked or confirmed, for the room, in a section the link lists that is not ours only). Otherwise it returns null. `share_card()` returns the company card as `{ title, tags, groups }` with the groups `shape`, `what` and `run` only (Biçim, Ne yapar, Nasıl çalışır). Never `who` (Kim: it can name people), never `for_us`, never the voice. The guest account has no right on `report`, `report_claim` or `brain.card`.
- **No summaries**, no answers, no matches, no exam, no people, no tasks, no steps, nothing else. A summary is never shown on a share link, and neither is any report that is not the link's own frozen room report.

A link stops reading when it runs out, from the next statement on, also inside a piece of work that is still open. The same when it is revoked or its Brain is archived, at the default isolation level. A piece of work at `repeatable read` or `serializable` would keep reading until it ends, so the data modules never ask for those levels, and a test in each service checks it.

**The code, the tries and the extension (migration 0017).** `share_link` gains `code_sha256` (the hash of the code, never the code), `report_id` (a frozen room report of the same Brain, by key and by a trigger), `tries` and `locked_at`. Three functions do what a read-only row rule cannot:
- `share_unlock()` (the guest account): answers `ok`, `wrong`, `locked` or `none`. A wrong code adds one to `tries`; at 10 the link is locked, and it reads nothing from then on. Since 0030 the lock writes one `audit` line `share_link.locked` with `{ tries }`. Run it in a transaction of its own that commits also on `wrong`, or the try is lost. A right code does not clear the count.
  - **Every guest request runs it first.** The unlock call and the page call alike run `share_unlock()` before they read anything, in a transaction of its own that commits also on `wrong`. A wrong code on the page call counts a try, like the unlock call. Its answer is how the handler tells 404 (`none`), 423 (`locked`) and 403 (`wrong`); only `ok` goes on to read.
- `share_extend(link, person)` (the access service): moves `expires_at` five days further than it stands (or than now, when it has run out), keeps the token, the code and the address, and writes an `audit` line `share_link.extend`. A revoked link is refused. It runs as its owner, because the access service has no right to write `expires_at`.
- `share_room_report()` and `share_card()` (the guest account), as above.

**What it writes.** One thing: a line in `share_open` that says its own link was opened. The database writes the time itself. The line may name a section the link shows, and a length of time up to one day. The database does not limit how many such lines a link writes: the access service does.

**What is not built.** A share link only reads and notes openings today. Answers, flags and files from a guest come with the Share task (SH1 on the board). Each will go through one narrow function added by a later migration, and be written as `proposed` with a Queue item. Until then `allow_answers` and `allow_flags` on a link do nothing.

**What the guest account can still do to the server.** These are not our data, and on a hosted database we are not the server's own account, so we cannot take them away:

- take the server's shared locks, which can hold up a migration (the migration runner waits 30 seconds, then stops and names the holder)
- store large objects, which uses disk
- see how many rows each table has, roughly, and the names of tables and columns
- see the statements that other sessions of the same guest account are running
- change its own password and its own settings

It matters little, for one reason: nobody outside ever writes a statement for that account. It only runs our own fixed statements, with values passed as parameters. The hash of the token is always such a parameter, never part of the statement's text.

## What the seal stops, and what it does not

The seal is a second lock, kept in the database, behind the code.

It stops three things. A query that forgot to name its Brain gets no rows, not every Brain's rows. That holds as long as the Brain is named for one piece of work only, as "For the developer" below says. A share link cannot reach outside what its link allows, whatever the request asks for. The record service cannot read or write a claim, a thing or a summary at all.

It does not stop the access service from naming any Brain. That service works for founders who may see every Brain, so it can name each of them, one after the other. The record service can do the same, for records, passages, its own steps' numbers and the follow-up tasks it starts. If text from outside ever became part of a SQL statement inside the access service, that statement could name any Brain too. That is why SQL takes parameters only and is never built from text, and why this is checked in review. Tasks, steps and Queue items are not sealed yet: Live and the Queue show every Brain to a founder. Closing them further is task C3.

The proof is `db/probes/seal.sql`. It runs in `pnpm check`, and each probe names one thing that must be refused or must come out a certain way.

## Who writes what

| Table | Record service (Python) | Access service (TypeScript) |
|---|---|---|
| `record`, `passage` | reads and writes them in the Brain it named. May change a record's level (sorting). Reads `record.file_date` and may not write it: the file's own date comes from the sender, at the Keep step, not from the file it reads. What the file says of its own date goes into `doc_date`, which it writes | reads, creates and updates both, in the Brain it named (typed notes, uploads, sorting). Never deletes |
| `thing`, `claim`, `claim_tie`, `section_summary` | nothing. It cannot read them | writes (workers, hand edits). Since 0006 also the Reader's drafts, the Checker's verdicts, a person's confirmation, hard keys and merges |
| `thing_match`, `answer`, `answer_fact`, `exam_question`, `exam_run`, `exam_mark` | nothing. It cannot read them | reads, adds and changes them in the Brain it named. Never deletes |
| `measure_result` | nothing. It cannot read it | reads and adds it in the Brain it named, and gives a needs_yes row its decision once. Changes nothing else, never deletes |
| `package`, `package_lift` | nothing. It cannot read them | reads and adds them in the Brain it named, and closes an open package once (`ends_on` only). Changes nothing else, never deletes |
| `phase_event` | nothing. It cannot read it | reads and adds it in the Brain it named. Never changes or deletes a row |
| `brain_section` | nothing. It cannot read it | reads, adds, changes and deletes it in the Brain it named. A delete takes a section back to its kind's default |
| `group_hint`, `clash_group` | nothing. It cannot read them | reads, adds and changes them in the Brain it named. Never deletes. The Reader writes a hint (a later hint for the same thing replaces it), the Matcher reads hints to propose a group, the Sorter makes a clash group and the decide calls close it |
| `relation_kind` (0055) | nothing. It cannot read it | reads the shared words and its Brain's own; adds and changes its Brain's own. Never deletes. The seed writes the shared words, as the owner |
| `brain_type`, `report`, `report_claim`, `output`, `output_claim`, `team_message`, `job_note` | nothing. It cannot read them | reads, adds and changes them in the Brain it named (`team_message` and `job_note` are only added). Never deletes. The level of a report and of an output is the database's: code writes none. `reporter` writes reports and the room edition (at `research-close`'s ask), `research-close` marks facts for the room, `deck` writes outputs |
| `thing_type` | reads | reads. The seed writes it, as the owner. It never changes under the things that use it |
| `passage_word` | nothing. It cannot read it | reads it in the Brain it named. Writes nothing: the database keeps it with `passage` |
| `record_seen` | nothing. It cannot read it | reads it in the Brain it named. Only the database's triggers write it |
| `batch` | nothing. It cannot read it | reads and adds it in the Brain it named, and changes its `hint` (nothing else of it changes). Never deletes |
| `upload`, `upload_part` | nothing. It cannot read them | reads, adds and changes them in the Brain it named. Never deletes. The access service writes them: it starts, finishes and aborts an upload, and sweeps one that was left after 7 days |
| `record_part` | reads, adds and changes them in the Brain it named | reads them in the Brain it named. The record service cuts a long file into ranges and writes each range's state, text key and size. A range is read by its own `parser` task: the record service may queue exactly that task and no other (see "Follow-up tasks from the record service") |
| `passage.pii`, `page_last`, `page_char`, `part` | the record service writes them when it cuts passages | reads and writes them. A share link reads none of them |
| `record.summary` | no grant: it neither reads nor writes it | writes it once the file is read (one line, 240 characters at most). Its level is the record's. A share link does not read it |
| `grade` | nothing. It cannot read it | reads and adds it in the Brain it named. Never changes or deletes. The `grader` writes it through the access service |
| `gold_case` | nothing. It cannot read it | reads and adds it, and changes `state` only. Never deletes. The decide call writes it from a rejection |
| `change_set`, `change_set_line` | nothing. It cannot read them | reads, adds and changes them in the Brain it named. Never deletes. The Düzeltici proposes, a person approves, the apply and undo tasks move the lines |
| `record.removed_at`, `removed_by` | no grant | writes them when a change set removes a file |
| `tally`, `tally_delta` | nothing. It cannot read them | reads them in the Brain it named (through the view `tally_sum`). Only the database's triggers and functions write them. The erase right reads and deletes them |
| `conversation`, `mark`, `mark_undo`, `ask_back_choice` | nothing. It cannot read them | reads and adds them in the Brain it named. Never changes or deletes one. The Answerer writes `answer.ask_back` and the choices when its turn ends; only the tap route writes `ask_back_pick` and `ask_back_picked_at` |
| `claim.retired_at`, `answer.question_plain` | nothing | nothing. Only the database writes them |
| `claim.change_kind` | nothing | the Sorter writes it once, in the statement that sorts the fact; the database refuses another value |
| `brain` | reads `id`, `kind`, `slug`, `name`, `state` of every Brain | reads and writes, `phase` and `card` too (0015) and `pack` (0016). A Brain's kind never changes |
| `section`, `question` | reads | reads. The seed writes them, as the owner |
| `task` | sees only the tasks of its own two workers, `parser` (reads a file into text) and `fetcher` (fetches a page). On those it may write `state`, `wake_at`, `attempts`, `lease_until` and `handover`: enough to take a task, hand it back and say how it ended. It cannot change a budget or money. It may start a follow-up task, see "Follow-up tasks" below. Since 0029 the end of a `fetcher` task wakes its Brain's queued round root, by a trigger that runs as the owner | everything |
| `run_step` | adds steps for its own two workers, on their own tasks, and writes `reason` on a step that failed, was skipped or was blocked. Reads only `task_id` and `n` of those steps, in the Brain it named, to find the next number. Reads nothing else of a step. Cannot write `call_id` or `seq` | adds and reads, and writes `call_id`. Nobody changes a step |
| `worker_beat` | writes the beats of its own two workers | everything |
| `house_beat` (0036) | reads and writes the `reader` row only | reads both rows, writes the `loop` row only |
| `alarm` (0036) | nothing | reads, opens, sees again and closes alarms. A closed alarm never changes; none is deleted |
| `worker_switch`, `worker_card` | reads the switch and the `current` card of its own two workers, so it can honour a pause. Not who wrote a card. Changes neither | everything |
| `brain.team_pauses` (0053) | nothing. Its take asks `team_held(brain_id, root_id)` (yes or no, read as the owner) | reads, pauses (adds or refreshes a key), resumes (takes the key away) |
| `queue_item` | adds `sort` items that are open and undecided, for the Brain it named or for none. An item may name a record of that Brain, and no claim | everything |
| share links | nothing | reads and writes; makes the code's hash and the link's report; extends a link only through `share_extend()`, and has update on `revoked_at`, `sections`, `allow_flags`, `allow_answers` and `report_id` only: never `expires_at`, `tries`, `locked_at`, the hashes, `brain_id`, `id` or the creation (a guest reads and counts only through the share functions) |
| `model_batch` (0048) | nothing. It cannot read it | reads, adds and moves a request to its end. Never deletes. Only the money wrapper writes it |
| people, sessions, budgets, prices, audit, all other tables | nothing | reads and writes |

### Keys in `record.meta`

`record.meta` is one JSON object shared by both services. The access service sets its first value when it makes the row, at the Keep step. A file kept again with the same SHA-256 writes nothing. **After that, each service writes only its own keys, by merge (`meta || …`, or `meta - <own keys> || …`), and never replaces the whole value.** So when the record service reads a file again, the keys it does not own stay. A changed file is a new record (a new SHA-256), so its keys start again. The old record keeps its own.

| Key | Written by | Holds |
|---|---|---|
| `file_name`, `passages_only` | access service, at the Keep step | the file's name as sent; `"yes"` when the file is read into passages only |
| `reason`, `ocr_pages`, `cut`, `author` | record service, when it reads the file, or fails to | why reading stopped or was partial; pages read by OCR; what was cut; the author the file names. Since contract PR 2 `reason` is a code from `REASON_CODES` (`values.ts`). Until task F2 the reading part of the record service still writes plain words there, which a reader takes as `other` |
| `http_status`, `final_url`, `content_type`, `duplicate_of`, `detail` | record service, when it fetches a page (since W2) | the status the site answered; the address after redirects (at most 2,000 characters); the page's content type; the id of the record already kept with the same text (reason `duplicate`); the reason in plain words, for a person, never read by code |
| `ai_addressed`, `ai_lines`, `ai_hidden` | record service, when it reads a fetched page (since W2) | `true` when the page has text that addresses an AI; at most five short lines that do; `true` when such text was hidden on the page. The text itself is kept untouched, and it is data, never instructions |
| `found_by_task` | access service, when it makes a placeholder record for an address (W4) | the id of the task whose search found the address |
| `owner` | access service (task O1), by code after the file is read | whose paper it is, from the paper's own words: `{names, bodies, build, from}`. `from` is the file's SHA-256 when the owner was found; `build` is the version of the finder. The owner is found again when `build` changes. Own, another party or not known is decided at search time against the Brain's names, never stored |
| `paper_thing` | access service (task P9), once | the id (uuid text) of the record's paper thing, which old-and-new links point at |
| `sha256_claim` | access service, at `finish` of a parts upload (contract PR 3), in the same piece of work that makes the record | the hash the browser sent for a parts upload (64 small hex letters). The record service compares the hash it computes with it, and reads the R2 metadata (`x-amz-meta-sha256`) only for a record that has no such key. Never written to `record.sha256` |
| `file_date` | nobody now | rows kept before 0004 may hold it. Nothing reads it: the date is in `record.file_date` |

### Follow-up tasks from the record service

When the record service ends a task, it may start the next one, the way a card's `starts_on` says (`worker.md`, step 7 of the loop). The database allows a new task only when all of this holds:

- Its worker has a `current` card whose `starts_on` is a list that names `record.parsed`. That is the one event of the record service today.
- Its worker is not `parser` or `fetcher`. The record service may queue and take their tasks itself, so a follow-up for them would skip the worker loop below and could start a chain with no end.
- Its `parent_id` is a task of `parser` or `fetcher` in the Brain the record service named, and the new task is in that Brain too.
- Its `kind` is `intake`: a record event starts intake work.
- Its `input` is `{ "record_id": "<id>" }` and nothing else, and that record is in the same Brain. The id is written the way the database writes it, in small letters.
- There is at most one per parent task and worker. A database index holds this for every writer, so a loop cannot fill the Queue.
- It has no money: `budget_usd`, `spent_usd` and `held_usd` are 0. The record service cannot write them.
- Its `state` is `waiting` and its `trigger` is `event`.
- The record service gives only `brain_id`, `worker`, `kind`, `trigger`, `state`, `input` and `parent_id`. Everything else is the default: now, not a dry run, asked by nobody, no handover, no `dedupe`. `dedupe` is one list across all tasks, and the record service could take a text that another task needs.

**A page-range task** is the one other task the record service may queue (migration 0022, policy `task_ingest_part`). It is the `parser` worker, kind `intake`, trigger `ask` (not `event`: `task_one_follow_up` keeps allowing one `event` child for each parent and worker, exactly as since 0004, so the access service running during a deploy never fails; a round's fetcher tasks use `ask` for the same reason), state `queued` (the parser takes it itself, so the loop never funds it), with budget, spent and held 0, no one who asked, not a dry run, 0 attempts, no lease, no handover and no `dedupe`. Its `input` is `{ "record_id": "<id>", "part": <n> }` and nothing else, where that `record_part` row exists in the Brain it named. Its `parent_id` is a `parser` task of the same Brain whose input names the same record and has no `part`: the chain cannot grow, because a part's task has a parent that is not a part. There is one for each parent and part (`task_one_part`); the one follow-up of a parent and worker stays one, and a part task is never the parent of one: `follow_up_allowed` refuses a `parser` parent whose input has `part`, so the Reader is started once for a file, never once for a part.

It cannot read the task it made. Write it with `insert … on conflict do nothing` and no conflict target: a second one for the same parent and worker is then skipped. A conflict target (`on conflict (…)`) makes PostgreSQL check the new row against the read rules, and the record service may not read a task of another worker, so that form is refused. The same holds for `on conflict (task_id, n)` on a step: it works only with the step's Brain named.

**Where its money comes from.** A follow-up task starts with budget 0 and state `waiting`, so nothing runs it yet. The access service's worker loop must give it its money and start it: the `budget` on the worker's current card, inside the month's cap, then state `queued`. The loop takes exactly the tasks with `state = 'waiting'`, `trigger = 'event'`, `parent_id is not null`, `budget_usd = 0` and `made_by = 'hq_ingest'`, and no other task that waits. A card with no `job` calls no model, so its task is set `queued` with budget 0: it adds nothing to the month and needs no room (task C8).

Follow-ups made before 0006 have `made_by = 'unknown'`, so the loop never funds them. They stay `waiting`, and no code starts them. At deploy a person lists them with this query: `select id, worker, created_at from task where state = 'waiting' and made_by = 'unknown'`.

**Who made a task.** `task.made_by` names the rights a task was written with: `hq_ingest` for the record service, `hq_app` for the access service. The database writes it on every insert and keeps it on every update, whatever a login sends. Tasks from before 0006 are `unknown`. So a task the access service writes in the same shape is never funded as a follow-up.

## Accounts in the database

There are four sets of rights. Nobody can sign in as one of them.

| Rights | For | May |
|---|---|---|
| `hq_app` | the access service | read and write knowledge in the Brain it named. Never delete |
| `hq_ingest` | the record service | what the table above says |
| `hq_share` | a request through a share link | read what "What a share link reads" says |
| `hq_maint` | erasing knowledge rows and whole Brains, by a named job | read and delete rows of the knowledge tables (the sealed list above), and since 0041 a Brain's tasks, Queue items, share links and their opens, and a Brain to be deleted. It adds only its `erased` line in `danger_act` and changes nothing |

A service signs in with an account of its own, made by `pnpm db:logins`. Each account holds no rights by itself. It may take on exactly one of the sets above, for one piece of work at a time, and cannot take on any other.

| Account | Used for | Takes on | Address in |
|---|---|---|---|
| `hq_access` | the access service | `hq_app` | `ACCESS_DATABASE_URL` |
| `hq_guest` | requests through a share link | `hq_share` | `GUEST_DATABASE_URL` |
| `hq_record` | the record service | `hq_ingest` | `RECORD_DATABASE_URL` |

- A share-link request uses `hq_guest` from its first statement to its last. That account cannot become `hq_app`, `hq_maint` or the owner, so nothing a request sends can lift the cap. `pnpm check` signs in as each account and tries.
- No service ever signs in as `hq_maint` or as the owner. The owner's address, `DATABASE_URL`, is for migrations, the seed and tests only.
- Passwords come from `HQ_ACCESS_DB_PASSWORD`, `HQ_GUEST_DB_PASSWORD` and `HQ_RECORD_DB_PASSWORD`. When the database is on the same machine, a missing password becomes the account's own name. Anywhere else `pnpm db:logins` stops when one is missing. "The same machine" is decided from the host the database driver really connects to (`localhost`, `127.0.0.1`, `::1` or a socket folder), not from how the address looks.
- No account but the owner can make temporary tables, and every function in the database looks for its tables by their full name. Without both, a temporary table could stand in for a real one.

For the developer, the exact words. One piece of work is one transaction, and it starts like this:

```sql
begin;
set local role hq_app;                                -- or hq_ingest, or hq_share
select set_config('hq.brain', $1, true);              -- the Brain's id. hq_app and hq_ingest
select set_config('hq.share_token_sha256', $1, true); -- the SHA-256 of the link's token, never the token. hq_share
select set_config('hq.share_code_sha256', $1, true);  -- the SHA-256 of the code the visitor typed. hq_share, since 0017
select set_config('hq.session', $1, true);            -- a customer's sign-in session, first, before any Brain. hq_app, since 0052
-- the work
commit;
```

Only this form, always inside a transaction: `set local role`, and `set_config(…, true)`. Never `set role`, `set session …` or `set_config(…, false)`. Those last for the whole connection, and connections are reused: the next request would start with the last request's Brain already named. A test in each service reads its source and fails when another form appears (`services/access/test/sql-forms.test.ts`, `services/record/tests/test_sql_forms.py`).

## The owner, migrations and dumps

The account that owns the tables is held to the seal too. It reads and changes sealed rows only in a transaction that first says:

```sql
set local hq.all_brains = 'on';
```

No other account gains anything from saying it. Three things to know about the owner:

- **It is trusted.** The seal protects against a mistake by the owner, not against the owner. It can switch the line on whenever it likes, and it can take on the rights `hq_maint`.
- **`set local` ends with the transaction.** Our code uses only that form. A plain `set hq.all_brains = 'on'` would last for the whole connection, so it is never written.
- **Two accounts are not held at all.** The server's own account skips every row rule. So does an owner on a host that lets its owner skip them. That is why no service signs in as the owner (see `docs/plan.md`).

- **Migrations.** A migration that names a sealed table has that line as its first statement, and does not touch the setting again. Without it a change would touch no row and say nothing. `pnpm db:migrate` reads each new file and refuses one that names a sealed table without the line. It cannot see a table name that is put together while the file runs, or a change made through a function or view from an earlier migration.
- **Dumps.** The owner makes them, with `pg_dump --enable-row-security` and `hq.all_brains` switched on for that connection. A plain `pg_dump` is refused. With row security enabled and the setting left out, the dump holds no knowledge and does not say so. The dump job itself is phase 7.
- **Restores.** Restore the whole dump into an empty database, as the owner. Loading only the rows into a database that is already migrated is refused by PostgreSQL. Make the `vector` extension first, as the server's own account (the owner cannot, and the dump's own line then passes). Then run `pnpm db:logins`: the line that stops temporary tables is kept with the database, not with its tables, so a restored database comes back without it, and the script says it again.
- **Erasing.** The rights `hq_maint` can read and delete rows of the knowledge tables (the sealed list above), and write a line to `audit`. Erasing a conversation means erasing its marks and undos, then its answers (their choices go with them), then the conversation, because of the keys. Erasing a whole Brain is possible since 0041: see "The danger zone and the erase".

## Who belongs to which Brain (migration 0052; contract list 1, lines 30 and 38)

A customer's people reach their own Brain and no other. The Brain comes from the members table, never from the address.

- **`person.role`** gains `customer`: a customer's person. Not one of us: no money (`seesMoney`), and never through our door (`mayEnter`); their own door is C2.
- **`member`**: `brain_id` (a company Brain), `person_id` (a `customer`), `role` (`owner` Sahip, `member` Üye: `MEMBER_ROLES`), `added_by`, `added_at`, `removed_at` and `removed_by` (both or neither). One open row per person: one e-mail, one Brain. A removal stays; a membership keeps its Brain and its person. A removal ends every session of that person in the same statement, whoever removes them. The erase of a Brain takes its members.
- **`hq.session`**: a customer's work names its sign-in session (`session`, 0002) with `set_config('hq.session', $1, true)` at the start of the transaction. From then on, in that transaction:
  - `member_brain()` is the Brain of that session's open membership: the session open and not past its end by the database's clock, its person a `customer` not switched off, the membership not removed. Anything else gives none, and a value that is not a session id counts as named and gives none.
  - `current_brain()` gives `hq.brain` only when it is that Brain. Every knowledge rule asks it, so another Brain named reads and writes nothing.
  - Every table with `brain_id`, and `brain` by its id, has a restrictive rule for `hq_app` (`<table>_member_wall`): only that Brain's rows, read or written. `share_link` and `share_open` give nothing. `person` gives the asker and the people of their Brain; `session` the asker's own; `audit` nothing to read. A session adds no member, person, session or Brain, changes no member or person, and extends no link (`share_extend`).
- **Not sealed by `hq.brain`, on purpose.** `member` names the Brain, so it is read before a Brain is named. Its rules hold `hq_app`; the owner is not held (`member_brain()` reads it as its owner). `person`, `session` and `audit` stay unsealed; their new rules act only when a session is named.
- **In the access service** (`data/tx.ts`): `createData(memberPool(pool, sessionId))` is a customer's whole reach. Each piece of work names the session first, takes the Brain from `member_brain()`, does no work when there is none (`NoMembership`), and refuses any other Brain before it names it (`NotYourBrain`).
  - A row a session writes may point only at a row of its own Brain: every key of one column to a table with a Brain (`task.parent_id`, `queue_item.claim_id`, `worker_beat.task_id` …) has a rule `<table>_<column>_member_ref` asking `member_owns()`, because the database checks such a key as the owner, past every rule.
  - The house's tables give nothing: `model_batch`, `worker_beat`, `budget`, `model_route`, `model_price`, `spend_kept`, `alarm`, `house_beat`. `worker_card` and `worker_switch` are read only. The Brain's own row is read only; an audit line names the asker; a session may only end its own sessions. A Brain archived or to be deleted names no Brain to its members.
- **What it does not stop:** a statement that never names the session (the service's own rule above), and the settings anyone may read (`section`, `question`, `thing_type`). Sahip and Üye are the same to the database. Probes p621 to p638.

## Our looks into a customer's Brain (migration 0056; contract list 1, line 35; task C1.3)

Card 6 of 10 Dec 2026: we see everything in a customer's Brain, and every look by one of us is a line their owner can read.

- **`look`**: `brain_id`, `by_person` (one of us) and `by_name` (their name then: a customer's session reads no row of our people, 0052), `what` (the place in the Brain, as the address names it: `brain`, `map`, `things/<id>`, `queue`, `jobs/<id>` …), `at` (the hour), `last_at` (the newest read in that hour) and `n` (how many). One line per person, place and hour (`look_once_an_hour`); a second read counts up. An hour, not a minute: the screen asks again by itself (Ekipler every 15 seconds), and a minute would fill the owner's list of 200 with one open page. A line only counts up: the trigger `look_only_up` refuses a count or a time that goes back, or any other change (`23514`).
- **Who writes it:** the access service, for a Brain whose state is `customer`, for a read (`GET`, and `HEAD`, which Hono answers with the GET route) of ours inside that Brain, "Onlar" included: everything under `/api/brains/:slug/…`, the Queue narrowed to that Brain (`/api/queue?brain=`), and one job or one task whose answer names that Brain (`/api/jobs/:id`, `/api/tasks/:id`). The line is written once the read has its answer and before it is sent; a read whose line cannot be written is not sent (`500 look_not_written`). A read that answers 400 or more is no look, nor is one a customer's face refuses. The list itself (`GET /api/brains/:slug/looks`) is not a look. A customer's own people write none.
- **Sealed by its Brain**, as `claim_act` is: `hq_app` reads, adds and counts up (`n`, `last_at`) in the Brain it named, never deletes; `hq_maint` reads and deletes (the erase); the record service and a share link get nothing. A customer's session reads its own Brain's lines and writes, counts up and deletes none. To the database Sahip and Üye are the same (0052); only the access service keeps the list to Sahip. Probes p655 to p658.
- **Not counted:** the lists that cross Brains (`/api/brains`, `/api/live`, the Queue and the jobs list with no Brain named). They show bits of every Brain to us and are not reads inside one. Nor are the command-line tools run on the server (`cli/`): they are not a person's read through the HQ.

## The customer's door (migration 0063; contract list 1, line 31; task C2.2)

- **`invitation`**: `brain_id` (an open company Brain), `email` (in its one form), `role` (`MEMBER_ROLES`), `token_sha256` (the mail holds the token, the table its hash: 64 small hex letters, `invitation_token_hex`), `invited_by` and `session_id` (the open sign-in session the press came through), `created_at`, `expires_at` (7 days from the service; at most 30), `used_at` and `member_id` (both or neither: the membership it made), `revoked_at` and `revoked_by` (both or neither).
  - **Who invites** (trigger `invitation_shape`, as its owner): a person's own press, in an open session of theirs that is not past its end, the person not switched off; and that person a founder, or the Brain's Sahip inviting an Üye from their own named customer session. No agent and no key: neither has a session row (`42501`). One of us or a guest is never invited as a customer (`23514`, named `invitation_not_customer`), nor an address that already belongs to a Brain (one e-mail, one Brain: `23514`, named `invitation_one_brain`). The two names let a customer's door answer them exactly as a success.
  - **What it may become:** it keeps what it was sent with; it is used once, only for the open membership of its Brain, role and address, and never once it ran out or was revoked; a revoke stays (`23514`). `hq_app` may change only `used_at`, `member_id`, `revoked_at`, `revoked_by`.
  - **Not sealed by `hq.brain`, on purpose**, like `member`: its link is read before any Brain is named. Its rules hold `hq_app`. With a customer's session named (0052's wall): only that Brain's invitations, read only by its Sahip, added only by its Sahip as Üye in their own name and session, changed never. Upkeep reads and deletes (the erase); the record service and a share link get nothing.
- **`sign_in_code`**: `email`, `code_sha256` (never the code: 64 small hex letters, `sign_in_code_hex`), `invitation_id` or `member_id` (exactly one), `created_at`, `expires_at` (exactly 10 minutes later), `used_at` (once, before its end; trigger `sign_in_code_once`), `tries` (0 to 5, only counts up).
- **`sign_in_lock`**: per address: `wrong` (0 to 4 wrong codes in a row), `locked_until`, `changed_at`. The fifth wrong code locks the address for 15 minutes and counts back to 0.
- **No role reaches the two code tables by itself.** Two functions run as their owner, never in a transaction that names a customer's session (`42501`), and only `hq_app` may run them:
  - `sign_in_code_new(email, code_sha256, invitation_sha256)` makes a code and answers its id, or answers nothing: for a locked address, a code to the same address in the last minute, one of us, a guest, a switched-off person, or no open membership of an open Brain and no open invitation of that address with that token. The access service answers the same either way.
  - `sign_in_code_try(email, code_sha256)` answers `ok` (the newest open code matches: it and every other open code of the address are used now, so no older code works after it; the count back to 0), `closed` (it matches, but its invitation or membership closed since: only its holder learns that), `wrong` (counted on the address and on the code) or `locked`, with `locked_until` (the lock's end; set only with `locked`, the same for a known address as for an unknown one).
- **`member.role`** changes only with `hq.role_by_session` naming an open session of a founder (trigger `member_role_by_press`, `42501`): no agent, no key, no customer. No route changes a role yet.
- **Geçmiş:** kind `access` (`invite`, `join`, `sign_in`), sources `invitation` and `session`, written by the access service in the same piece of work. A customer's Geçmiş does not show them (not in `CUSTOMER_KINDS`).
- Probes p679 to p692. p72 lists `invitation` among the tables with `brain_id` that are not sealed; p634 lists the two functions.

## Changing this contract

Open a task on `docs/board.md` named "contract change", say what and why in three lines, and wait for the coordinator. A new numbered migration is added, old ones are never edited.

## A person's acts on a fact (contract line C3, 10 Dec 2026; migration 0043)

- **`claim_act`**: one row per act on a fact, only ever added: `confirm` (Onayla), `wrong` with `reason` `misread`, `source_wrong` or `no_longer_true` (Yanlış), `close` with `true_to` (Eski), `move` with `from_thing` and `to_thing` (Başka konuya taşı). It keeps the values it changed as they were before it (`before_trust`, `before_state`, `before_true_to`, `before_date_basis`, `before_retired_reason`, and `from_thing`), so Geri al can put them back. The check `claim_act_shape` holds each act's shape.
- **A person may confirm a fact they wrote, by their own press; an agent never (0047, his ruling of 10 Dec 2026, 11:36 PM).** The screen shows what the confirmation adds or replaces first. The person's name stays on it and Geri al takes it back as for any other. There is no switch per Brain.
  - `claim_act.session_id` names the sign-in session (`session`, 0002) the press came through. The access service writes it on every act. An act that names a session names one of its own person.
  - The trigger `claim_act_not_writer` takes a `confirm` by the fact's writer only when the fact has no `worker` (a person wrote it) and the act names an open session of that same person, not past its end by the database's clock. No session (the agents' door, a worker, any service path), an ended or expired session, or someone else's: refused, `23514`.
  - 0006's check `claim_confirmer_not_writer` is gone; a trigger of the same name on `claim` holds the rule on the fact. `confirmed_by = created_by` is taken only (a) with a confirm act on that fact by that person, at exactly `confirmed_at`, that came through a session and is not undone, or (b) on a new fact that replaces one with the same writer, the same confirmation and the same words (a copy, as file-actions.ts makes). A confirmed fact's writer is never changed onto its confirmer. Everything else is refused as before: a fact an agent wrote, a Bekleyen decision on one's own fact, a write with no act.
  - While such a copy waits to replace the fact, Geri al on the confirm is refused (`not_undoable`): undone, the copy would keep a confirmation with no act behind it.
  - **What the database holds and what it does not.** It refuses a writer's own confirm from every other role, from code that names no session, and from a session that is ended, expired or someone else's. It cannot see a session row that code running as the access service writes, reopens, or borrows from another open tab of the same person. Inside the access service the rule is code: only the sign-in (data/people.ts) writes `session`, and only the act route hands the sign-in step's session to an act (`test/session-paths.test.ts`). Only the access service may write `session` at all (probe p608).
  - **The agents' door never writes a `session` row and never goes through the sign-in step** (Cloudflare Access and the cookie). A session is a person's sign-in in the browser; the door gets its own key.
  - The access service's own answer is `409 own_fact` for the agent's fact and for a confirm with no session.
- **`claim_act_undo`**: one row per undone act, keyed by the act, so an act is undone at most once. Which act may be undone (the newest on its fact, while the fact still holds what it wrote) is decided by the access service under the fact's lock.
- Both are sealed by their Brain as `mark` and `mark_undo` are (0013): the access service reads and adds in the Brain it named, never changes or deletes; the erase right reads and deletes; the record service and a share link get nothing. Probes p592 to p597, and p604 to p609 for 0047.

## A Brain's identity (task R3.1, 11 Dec 2026; migration 0051)

- **`brain.domain`**: the company's site as a bare host (small letters, no scheme, no `www.`). At most one Brain has a domain (`brain_domain_once`). It is the Brain's identity: "Bu mu?" says a site already has a Brain and opens it.
- **`brain.identity_state`**: `none` or `confirmed`. A confirmed identity has its `domain`, `unit` (`company`, `network`, `group`: "Hangi birim?"), `identity_at` and `identity_by` (the person who confirmed it). Only a company Brain has one. With `none`, every identity column is null.
- **`brain.legal_name`**, **`legal_read_at`**, **`legal_outside`**: the legal name, the address it was read on (never one without the other), and the host of a page outside the site that writes the same name (only with a legal name).
- **`brain.since`**: "bu şirket <tarih>'ten beri". A page dated before it is not a source about the company: the research close leaves its facts out of the card.
- Written once, when the Brain is made (`POST /api/brains`). No role may change them: `hq_app` has no update right on these columns. The record service and a share link read none of them. `brain` is not sealed, so 0051 needs no `hq.all_brains` line. Probes p618 to p620.


## Geçmiş: one line for every act (plan 4, task G.1; his yes of 11 Dec 2026, 11:42 AM; migration 0057)

- **`history_line`**: one line for every act, written in the same piece of work as the act: who (`person_id` or `worker`, never both), did what (`kind`, `act`), on what (`target`, at most 500 characters), where (`brain_id`; empty for a house line), when (`at`), the `result` (`ok`, `failed`, `skipped`, `blocked`, the words of a step), the `cost_usd` (ours only: a screen shows it only to a role that sees money), and `detail` (before and after, ids and short values). `HISTORY_KINDS`: `step`, `decision`, `fact`, `change`, `undo`, `setting`, `switch`, `danger`, `lift`, `night`, and `access` (0063). Written once, never changed.
- **It outlives what it tells of.** No key points at the act's row (`source`, `source_id`), the step (`task_id`, `step_n`) or the job (`job_id`, the task's `root_id`). Removing step logs (plan 3, U3.3) or a task leaves its lines. A Brain's lines go with the Brain when it is erased (the key to `brain`, `on delete cascade`). The erase's own act `erased` leaves one house line that names the Brain in `detail`.
- **The database writes the line** for every act whose own row says who did it, by triggers that run as the owner (as the tally's do): a step (`run_step`, every step of both services; a step with an empty verb is named by its `kind`), a person's decision (`queue_item` from `open` to `done` or `dismissed` with `decided_by` set; an item dismissed as `superseded`, or closed by the engine with no person, such as a wait that ran out or the Matcher's merge, writes none; one decision that closes many items at the same moment, such as a clash group, writes one line, the first item's), a change applied and undone (`change_set`), an act on a fact and its undo (`claim_act`, `claim_act_undo`), a danger act (`danger_act`; not `pause`, `resume`, `archive`, `unarchive`: the life move writes that line) and a limit lifted (`package_lift`).
- **The access service writes the line** for the acts whose rows do not say who, through `data/history.ts`: a Brain's life move (`switch`, from and to) and a section changed or put back (`setting`, before and after). Since T8-5c (contract list 1, line 42): Geri al on a merge made on an "Aynı mı?" card (`undo`, act `merge`, `source` `queue_item`, `source_id` the card, `detail.match_id`), so the card's decision line shows it taken back. A writer built later writes its line from its first day, by a trigger or by `writeHistory`.
- **Sealed** like the knowledge tables, with one difference: a house line (no Brain) is read and added by the access service in any work that names no customer session. The access service reads and adds; it never changes or deletes. A customer's session reads and adds only its own Brain's lines, never a house line. The erase right reads and deletes. The record service and a share link get nothing (the record service's steps write their lines through the trigger). Probes p659 to p665.
