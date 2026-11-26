# Task board

One line per task. States: todo, doing, review, done, blocked. The coordinator keeps this page true.

## Phase 0: lock the design

| Id | Task | Line | State | Result |
|---|---|---|---|---|
| C1 | Plan, four contracts, first migration | coordinator | done | `docs/`, `db/migrations/0001_core.sql` |
| R1 | Check open-source picks, licences, free-tier limits, model prices | research | done | `docs/decisions/0002-checked-facts.md`, picks changed in `0001-stack.md` |
| D1a | Last preview, part 1: Home, real connections, grey on select, hover names, the strip | screen | done | published as preview v4, waits for Muhammed's reaction |
| D1b | Last preview, part 2: Live, Report, Sources table, item pages, share link, coordinator card, file drop, command bar | screen | doing | builds on D1a |

## Phase 1: skeleton online

| Id | Task | Line | State | Result |
|---|---|---|---|---|
| S1 | Repository skeleton: workspaces, checks, local database, migration runner, CI, shared types | all | done | pull request 1, merged after a second review and ten fixes |
| A1 | Access service: sign-in, Brains API, live stream, money wrapper, one test model call | access | todo | needs S1 |
| H1 | HQ shell in the real look: places, empty states, strip, sign-in screen | screen | todo | needs S1 |
| P1 | Record service: take a dropped file, keep it, read it into text and passages | record | todo | needs S1 |
| X1 | Deploy: the Worker, the reader container, Hyperdrive, R2, secrets, the address, database login roles that cannot skip row policies | all | blocked | needs Workers Paid, the API token, the database and the Claude key as repository secrets |

| C2 | Contract changes from the technical book and the new sign-in: migration 0002 (row policies and roles, claim dates, passage context line, no default sensitivity, sessions for the e-mail gate, prices as printed), 28 leak probes in `pnpm check`, contract pages | coordinator | review | pull request 2. See `docs/decisions/0003-technical-book.md` |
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
