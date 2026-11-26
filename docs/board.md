# Task board

One line per task. States: todo, doing, review, done, blocked. The coordinator keeps this page true.

## Phase 0: lock the design

| Id | Task | Line | State | Result |
|---|---|---|---|---|
| C1 | Plan, four contracts, first migration | coordinator | done | `docs/`, `db/migrations/0001_core.sql` |
| R1 | Check open-source picks, licences, free-tier limits, model prices | research | todo | `docs/decisions/0002-checked-facts.md` |
| D1 | Last preview: Home, real connections, grey on select, strip, Live, Report | screen | todo | `design/prototype/hq-preview-v4.html` |

## Phase 1: skeleton online

| Id | Task | Line | State | Result |
|---|---|---|---|---|
| S1 | Repository skeleton: workspaces, checks, local database, migration runner, CI, shared types | all | todo | |
| A1 | Access service: sign-in, Brains API, live stream, money wrapper, one test model call | access | todo | needs S1 |
| H1 | HQ shell in the real look: places, empty states, strip, sign-in screen | screen | todo | needs S1 |
| P1 | Record service: take a dropped file, keep it, read it into text and passages | record | todo | needs S1 |
| X1 | Deploy: container, free host, secrets, the link | all | blocked | needs hosting account and the Claude key as a secret |

## Waiting on Muhammed

- GitHub: Claude has no access to `newworker-org/newworker-hq` yet.
- Who reviews and merges, or a yes for Claude to merge after an agent review.
- Hosting accounts for the free start, and the Claude key stored as a secret.
- The first real company.
