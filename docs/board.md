# Task board

One line per task. States: todo, doing, review, done, blocked. The coordinator keeps this page true.

## Phase 0: lock the design

| Id | Task | Line | State | Result |
|---|---|---|---|---|
| C1 | Plan, four contracts, first migration | coordinator | done | `docs/`, `db/migrations/0001_core.sql` |
| R1 | Check open-source picks, licences, free-tier limits, model prices | research | done | `docs/decisions/0002-checked-facts.md`, picks changed in `0001-stack.md` |
| D1a | Last preview, part 1: Home, real connections, grey on select, hover names, the strip | screen | done | published as preview v4, waits for Muhammed's reaction |
| D1b | Last preview, part 2: Live, Report, Sources table, item pages, share link, coordinator card, file drop, command bar | screen | done | published as preview v5, waits for Muhammed's "this is it" |

## Phase 1: skeleton online

| Id | Task | Line | State | Result |
|---|---|---|---|---|
| S1 | Repository skeleton: workspaces, checks, local database, migration runner, CI, shared types | all | done | pull request 1, merged after a second review and ten fixes |
| A1 | Access service: sign-in, Brains API, Live, money wrapper, one test model call. It must refuse to start in production when `DEV_SIGN_IN_EMAIL` is set. It signs in as `hq_access`, and as `hq_guest` for a share link | access | doing | A1a (sign-in, Brains calls) is in work. A1b (Live, the money wrapper, one test model call) follows |
| H1 | HQ shell in the real look: places, empty states, strip, sign-in screen | screen | done | pull request 3, merged after a second review and its fixes. 79 tests |
| P1 | Record service: take a dropped file, keep it, read it into text and passages. It signs in as `hq_record`. Its two workers are `parser` and `fetcher` | record | review | the reader is built (pull requests 4 and 5, with a second reviewer). P1b, the runner that takes tasks and reads each file in a child process, follows |
| X1 | Deploy: the Worker, the reader container, Hyperdrive, R2, secrets, the address, `pnpm db:logins` with three real passwords, no service signs in as the owner | all | blocked | needs Workers Paid, the API token, the database and the Claude key as repository secrets |

| C2 | Contract changes from the technical book and the new sign-in: migration 0002 (the Brain seal and four sets of rights, three accounts for the services, levels worked out by the database, claim dates, passage context line, sessions for the e-mail gate, prices as printed), 93 leak probes in `pnpm check`, contract pages | coordinator | done | pull request 2, merged after three reviews. 93 leak probes. See `docs/decisions/0003-technical-book.md` |
| C3a | Decide: seal or limit `task.handover`, `run_step.message` and `queue_item` for the access service. Live and the Queue show every Brain to a founder by design, so this needs a decision, not a quick rule | coordinator | todo | needs C2 |
| C3b | Sections for sector Brains. They have none, so a sector Brain can hold no claim and no thing yet | coordinator | todo | needs C2 |
| C3c | `model_price.source` may not be empty in the database | coordinator | todo | needs C2 |
| C3d | One probe that compares every grant, column grant and row rule with a written list. The third review listed weakenings that the probes do not see without it | coordinator | todo | needs C2 |
| C3e | Merging things and levels: a thing merged into a person takes the person's level, and so do its claims | coordinator | todo | needs C2 |
| C3f | `pnpm db:logins` puts an existing login fully right: replication, direct grants, the login's own settings, other members of the four sets of rights. A time limit per statement for `hq_guest`. An owner address with `?user=` must not decide who a service login signs in as. The migration check stops asking for the line where `record` is only a variable's type | coordinator | todo | needs C2 |
| E1 | Erase a Brain: the rights, the job, the audit line. Today the erase rights only read and delete knowledge rows | coordinator | todo | needs C2 |
| SH1 | A guest's answers, flags and files through a share link, each through one narrow function, written as `proposed` with a Queue item. Until then `allow_answers` and `allow_flags` do nothing | access | todo | needs C2 |
| R2 | Check Cloudflare hosting facts: Workers limits, Postgres from Workers, containers, sign-in, deploy | research | done | `docs/decisions/0004-cloudflare-facts.md`, the pick is in `docs/plan.md` |

## Decided by Muhammed on 2026-11-26

- Claude merges after a second agent's review.
- The site is hosted on Cloudflare, where the domain already is. The address is hq.newworker.site.
- Sign-in: first "a simple screen with name and password, no sign-up", then the same evening "we can go with mail". So: Cloudflare's e-mail-code gate in front, with a list of allowed addresses. Proposed with it: no separate password. He can still ask for both.
- Accounts for Muhammed and Süleyman.
- The first three Brains: Muse, IDEMA and newworker.
- A dot does not need a document behind it. It can be structured data in our format, typed by hand or loaded from a sheet.

## Waiting on Muhammed

- Cloudflare Workers Paid (5 dollars a month). A Cloudflare API token and the account id stored as repository secrets.
- A database (Neon, Frankfurt) and the Claude key, both stored as repository secrets.
- At deploy: the two allowed e-mail addresses in Cloudflare Access.
- A small folder of real, non-sensitive files to test the drop.
- Whether the two engineers reuse this code. See decision 3.
