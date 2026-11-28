# Task board

One line per task. States: todo, doing, review, done, blocked. The coordinator keeps this page true.

## Phase 0: lock the design

| Id | Task | Line | State | Result |
|---|---|---|---|---|
| C1 | Plan, four contracts, first migration | coordinator | done | `docs/`, `db/migrations/0001_core.sql` |
| R1 | Check open-source picks, licences, free-tier limits, model prices | research | done | `docs/decisions/0002-checked-facts.md`, picks changed in `0001-stack.md` |
| D1a | Last preview, part 1: Home, real connections, grey on select, hover names, the strip | screen | done | published as preview v4, followed by v5 |
| D1b | Last preview, part 2: Live, Report, Sources table, item pages, share link, coordinator card, file drop, command bar | screen | done | published as preview v5. Muhammed agreed on 2026-11-27; copied to `design/prototype/hq-preview-v5.html`, design locked |

## Phase 1: skeleton online

| Id | Task | Line | State | Result |
|---|---|---|---|---|
| S1 | Repository skeleton: workspaces, checks, local database, migration runner, CI, shared types | all | done | pull request 1, merged after a second review and ten fixes |
| A1 | Access service: sign-in, Brains API, Live, money wrapper, one test model call. It must refuse to start in production when `DEV_SIGN_IN_EMAIL` is set. It signs in as `hq_access`, and as `hq_guest` for a share link | access | done | A1a (sign-in, Brains calls) in pull request 6, A1b (Live, the money wrapper, one test model call) in pull request 8, each merged after a second review |
| A1c | The access service follows C5: holds move from `spent_usd` to `held_usd`, cache writes split into `tokens_cache_write` (5 minutes) and `tokens_cache_write_1h`, Live sends the new column, `pnpm file:keep` writes `file_date`. Also the "fix soon" items of the second review of pull request 8: a hold kept when something throws after the reply, the month missing holds of old tasks, a wait with no end on the month's lock, and the header filter | access | done | pull request 12, merged after three reviews. A call that may have been billed now costs its whole hold (`events.md`, Money rule 4) |
| H1 | HQ shell in the real look: places, empty states, strip, sign-in screen | screen | done | pull request 3, merged after a second review and its fixes. 79 tests |
| H2 | Live on screen (asks `/api/live` every second) and the month figure in the top bar (`GET /api/month`) | screen | done | pull request 19, merged after two reviews. With it the phase 1 gate passed on a laptop (fake model), `shots` from 2026-11-27 |
| A1d | `pnpm file:keep` writes `record.file_date` from the opened file; the first worker card `workers/model-try.yaml` | access | done | pull request 17, merged after two reviews |
| A1e | Two test fixes in the access service: the model test finds its own step in Live by its step number, not among the latest 50 (a flake when other files write steps); one test loads every card in `workers/` and names the file and field when one is wrong | access | review | this pull request. No card schema exists in `packages/contracts`, so the check uses the access service's own `readCard` |
| A2 | The worker loop gives a follow-up task its card budget and starts it: a task with `state = 'waiting'`, `trigger = 'event'`, `parent_id is not null` and `budget_usd = 0` (a follow-up from the record service, and no other) gets the `budget` on its worker's current card, inside the month's cap, and becomes `queued` | access | todo | needs C5. Until it is built, follow-up tasks wait and cost nothing. Wave 1 of the engine needs it: without it the Reader never runs |
| P1 | Record service: take a dropped file, keep it, read it into text and passages. It signs in as `hq_record`. Its two workers are `parser` and `fetcher` | record | done | the reader in pull requests 4 and 5, the runner (P1b) in pull request 9 |
| P1b | The record service's runner: takes `parser` tasks with a lease, reads each file in a child process with limits, writes the text, passages and one step. `pnpm file:keep` for step 1 from a laptop | record | done | pull request 9, merged after five review rounds (`reviews/pr9-round1.md` to `pr9-round4.md`, round 5 at the end of round 4's file). The reading child runs under an allow-list of system calls: it can read files but not write any, cannot start a process, open a network connection or signal another process. Reading stays open to every file the runner can read; X1 confines that |
| P1c-follow | The runner uses what C5 gives it: honours a paused worker, starts follow-up tasks from `starts_on`, finds the next step number instead of guessing, reads `record.file_date` | record | done | pull request 18, merged after two reviews. Follow-up tasks wait with no money until A2 |
| P1e | The reader's two fix-soon items from pull request 10: a table style that hides Word text, one sheet part under many tabs | record | done | pull request 14, merged after two reviews |
| P1f | The reader's two faults from the local run: the language of short Word text (the language test needs three small words, not five of anything). A date from a PDF or Word file's properties is still marked `stated`: the contract has no basis for it, so it waits for the coordinator | record | in review | this pull request |
| P1d | Reader hardening: the Word and Excel readers and their gate, tidying text that turns around on screen, no open security warnings for the four file readers | record | done | pull request 10. The reading child's system-call limits came with P1b (pull request 9). Still open: same OS user, reading is not confined to the one file, the memory cap is Linux only |
| X1 | Deploy: the Worker, the reader container, Hyperdrive, R2, secrets, the address, `pnpm db:logins` with three real passwords, no service signs in as the owner | all | doing | needs Workers Paid, the API token, the database and the Claude key as repository secrets. X1a (everything that needs no secret) is in work |
| X1e | The deploy's first check says which place it reads secrets from (the environment `production`, or none and why), and what to do when a secret is missing in that case. Cause of four stopped runs on 2026-11-27 (run 46057010365): R2 secrets saved in the environment, `DEPLOY_ENVIRONMENT` probably not `production` | all | doing | pull request open; changes `scripts/deploy-check.sh`, the workflow's first step, `docs/deploy.md` |

| C2 | Contract changes from the technical book and the new sign-in: migration 0002 (the Brain seal and four sets of rights, three accounts for the services, levels worked out by the database, claim dates, passage context line, sessions for the e-mail gate, prices as printed), 93 leak probes in `pnpm check`, contract pages | coordinator | done | pull request 2, merged after three reviews. 93 leak probes. See `docs/decisions/0003-technical-book.md` |
| C4 | Contract changes after A1a: one written form per e-mail address in the database and in TypeScript, the cross-site rule in full, start states by kind of Brain, the codes `cross_site` and `server_error` | coordinator | done | pull request 7 |
| C5 | Contract changes after A1b and P1b: migration 0004 (`task.held_usd`, `run_step.tokens_cache_write_1h`, `record.file_date`; the record service reads its workers' switches, current cards and step numbers, and starts follow-up tasks: waiting, intake, one record, one per parent and worker, with no money; it may no longer write `record.file_date`), 108 leak probes, contract pages | coordinator | done | pull request 11, merged after three reviews |
| C6 | One step per model call: migration 0005 (`run_step.call_id`, unique per task, written only by the access service; an index on `audit`), 119 leak probes. A retried step writes nothing and moves no money. Money lock waits have an end before a call is sent | coordinator | done | pull request 15, merged after two reviews |
| C3a | Decide: seal or limit `task.handover`, `run_step.message` and `queue_item` for the access service. Live and the Queue show every Brain to a founder by design, so this needs a decision, not a quick rule. Also, from the review of pull request 11: the record service may add a step to its own workers' task in any Brain (`run_step_ingest` asks for no Brain), and it sees `parser` and `fetcher` tasks of every Brain | coordinator | todo | needs C2 |
| C3b | Sections for sector Brains. They have none, so a sector Brain can hold no claim and no thing yet | coordinator | todo | needs C2 |
| C3c | `model_price.source` may not be empty in the database | coordinator | todo | needs C2 |
| C3d | One probe that compares every grant, column grant and row rule with a written list. The third review listed weakenings that the probes do not see without it | coordinator | todo | needs C2 |
| C3e | Merging things and levels: a thing merged into a person takes the person's level, and so do its claims | coordinator | todo | needs C2 |
| C3f | `pnpm db:logins` puts an existing login fully right: replication, direct grants, the login's own settings, other members of the four sets of rights. A time limit per statement for `hq_guest`. An owner address with `?user=` must not decide who a service login signs in as. The migration check stops asking for the line where `record` is only a variable's type | coordinator | todo | needs C2 |
| C7 | Erase a Brain: the rights, the job, the audit line. Today the erase rights only read and delete knowledge rows | coordinator | todo | needs C2 |
| C8 | The worker loop funds only the record service's follow-up tasks (`made_by = 'hq_ingest'`, test where `hq_app` writes the same shape), and a card with no job is queued with budget 0. Contract lines: loop events, `more_jobs`, pre-0006 follow-ups, stating a level. From the reviews of pull requests 28, 29, 34 and 36 | access | review | `t/c8-contracts` |
| SH1 | A guest's answers, flags and files through a share link, each through one narrow function, written as `proposed` with a Queue item. Until then `allow_answers` and `allow_flags` do nothing | access | todo | needs C2 |
| R2 | Check Cloudflare hosting facts: Workers limits, Postgres from Workers, containers, sign-in, deploy | research | done | `docs/decisions/0004-cloudflare-facts.md`, the pick is in `docs/plan.md` |

## Wave 1: the engine

The engine reads each source once into facts, checks them, matches things, and answers from checked facts only. The spec is `product/specs/engine.md`. No screens in this wave: results on one plain page.

| Id | Task | Line | State | Result |
|---|---|---|---|---|
| E1 | The engine's contract changes: migration 0006 (a fact's quote, trust beside state, the Checker's verdict and a person's confirmation held apart from the writer, hard keys; sealed `thing_match`, `answer`, `answer_fact`, `exam_question`, `exam_run`, `exam_mark`; a share link reads only checked facts; `task.made_by` written by the database; a frozen exam question cannot change), 153 leak probes, contract pages | coordinator | review | this pull request |
| E2 | Reader: reads one source's text into facts, each with its exact quote, found by code in the passage. No quote, no fact. Unsure items become gaps. Job `read` | access | review | this pull request. `pnpm engine:read <record id>` runs it on one stored record (needs a key) |
| E3 | Checker: a different worker tries to break each draft with a wider view of the source. Holds: checked. Broken: retired with its reason. Not sure: a person's list. Job `check` | access | review | `workers/checker.yaml`, handler `checker`, `pnpm engine:check <record id>`: this pull request |
| E4 | Matcher: code only, no model. Merges alone only on an exact hard key; anything else is a suggestion with evidence; a refused match is remembered | access | review | branch `t/e4-matcher`, E4a is merged. `pnpm engine:match <brain>` |
| E4a | A merged thing takes the higher level: migration 0007 (a thing's level is never below the things merged into it, worked out by the database; undo puts both back; a loop of merges is refused), leak probes 154 to 162, one line in `data.md` "Levels" | coordinator | review | this pull request. E4 needs it |
| E4b | The whole chain on the real cards: a card with no job (it calls no model) starts as a follow-up with budget 0, so the Checker starts the Matcher. A chain test with the real `workers/` cards: Reader, Checker, Matcher | access | review | this pull request. Found in `reviews/pr32-round2.md` |
| E5 | Answer: sort the question, fetch by names and exact words, at most 40 checked facts, write Known and Thinking, code checks each Known sentence. Nothing found: a hole is logged | access | review | `workers/answerer.yaml`, handler `answerer`, `pnpm engine:ask "<question>"`: branch `t/e5-answer`. Needs E3 and E4 |
| E6 | Exam and the results page: 20 questions with true answers written before the engine answers, marks Right, Partly, Wrong, Missed; one made-up answer or one leak fails it. The four numbers on one plain page | access | review | two pull requests. First: the exam (load, guard, run, marks, the planted file, the exam folders the load never takes). Second, stacked on it: the samples for the other three numbers and the plain results page |
| E7 | Load the three sets and run: sets A, B and C through the whole engine, under a money cap, and report the four numbers | all | todo | needs E6 |

## Decided by Muhammed on 2026-11-26

- Claude merges after a second agent's review.
- The site is hosted on Cloudflare, where the domain already is. The address is hq.newworker.site.
- Sign-in: first "a simple screen with name and password, no sign-up", then the same evening "we can go with mail". So: Cloudflare's e-mail-code gate in front, with a list of allowed addresses. Proposed with it: no separate password. He can still ask for both.
- Accounts for Muhammed and Süleyman.
- The first three Brains: Muse, IDEMA and newworker.
- A dot does not need a document behind it. It can be structured data in our format, typed by hand or loaded from a sheet.

## Decided by Muhammed on 2026-11-27

- Preview v5 is the design ("agreed on latest preview"). It lives in `design/prototype/hq-preview-v5.html`.
- "Continue with your best picks" on what was still open. So: sign-in is the e-mail-code gate alone, with no extra password. Hosting stays on Cloudflare at 5 dollars a month. The HQ is a sibling of the product with a shared spine, as `docs/decisions/0003-technical-book.md` says.

## Waiting on Muhammed

- Cloudflare Workers Paid (5 dollars a month). A Cloudflare API token and the account id stored as repository secrets.
- A database (Neon, Frankfurt) and the Claude key, both stored as repository secrets.
- At deploy: the two allowed e-mail addresses in Cloudflare Access.
- A small folder of real, non-sensitive files to test the drop.
