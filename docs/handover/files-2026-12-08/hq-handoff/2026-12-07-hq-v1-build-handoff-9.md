# HQ v1 build: hand-over 9

Written 7 Dec 2026, 10:15 AM Istanbul, by the controller of the thread "Continue the HQ v1 build", on esad's word of 7 Dec 9:55 AM and 10:09 AM: stop the work, write the hand-over, a fresh thread continues.

Repo: `newworker-org/newworker-hq` (public for now, his call). Main is green on GitHub at `5eecca2`.

## Your first reply to esad (his instruction)

1. A short summary of the work done so far.
2. What is left.
3. Your own suggestions for how to handle the rest in the best way.
Then WAIT for his go. Start no new work before it. Unlike hand-over 8, nothing may be finished first: the four open PRs below also wait for his go.

Keep it short and plain: he skims. Lead with the result. Short sentences, no jargon.

## New standing rule (esad, 7 Dec 10:09 AM)

Threads write their own hand-over without being asked, when a set amount of tokens is used or time has passed. Until he sets numbers, use: after about two waves of work, or about 8 hours of running, or when the thread has been summarised twice, whichever comes first. Write the brief to `/mnt/project-files/hq-handoff/`, tell him and the coordinator it is saved, and stop.

## Read first

- This file, then `hq-handoff/2026-12-06-hq-v1-build-handoff-8.md` (rulings and history).
- `hq-build/board.md` (foot: "Logged after hand-over 8" and "Wave 5").
- `hq-build/plan.md`, `hq-build/contracts-v1.md`.
- The repo's `CLAUDE.md` and `docs/contracts/`.
- Project memory: `newworker-hq-v1-wave5-dec06`, `newworker-hq-v1-wave4-dec06`, `esad-working-preferences`.

## What was done in this thread (6 Dec night to 7 Dec morning)

- Checks made fast and trustworthy. Tool: `hq-build/tools/hq-check.sh` (`setup`, `fast`, `full`, `batch`). `fast` takes about 4 minutes. GitHub Actions works again (repo public) and is the judge of the whole suite.
- Main's unreliable tests fixed at the root: PRs 179, 183, 185, 188.
- Wave 5 merged, every PR fresh-reviewed and green: 173 paged sheets, 174 real names out of main, 175 H3b, 176 H2 storage limit, 177 H1b masking before model send, 178 B10D change screens, 180 H3f, 181 H1c level-3 switch, 182 A3C, 184 C0, 186 spreadsheets read again.
- Rehearsal of the first real model run without a key: `hq-build/run6/runsheet.md`. It found two real faults: spreadsheets read as damaged (fixed, PR 186) and failed work recorded as done (PR 187, open).
- Briefs written for the prospect path: `hq-build/briefs/B6.md` (reports, parts A, B, C), `W5.md` (research rounds, A, B, C), `S4.md` (share links, A to E).

## Stopped mid-way: four open PRs, none merged

All four are pushed. No agent is running. No unpushed work is in `/home/user/wt/` (and that disk does not last anyway).

| PR | What | State when stopped | Next step |
| --- | --- | --- | --- |
| 187 `t/R2-reader-failed-task` (head f3af860, green) | Failed Reader work waits or fails, never "done"; a drop settles | Third review `hq-build/reviews/R2-review-3.md`: 1 must-fix, 4 should-fix. NOT fixed. | One more fix round, then merge. See below. |
| 189 `t/W5A-one-round` (head c1e232e) | One research round at a time per Brain | Review `W5A-review.md` (0 must). Fixes pushed. GitHub check was still running. | Confirm green, quick look at the fix commits, merge. |
| 190 `t/B6A-report-reads` (head 67ecb72) | Report reads and groups | Review `B6A-review.md` (0 must). Fixes pushed. GitHub check is RED on 67ecb72: `test/db/sheets-paged.test.ts` "with 20,000 relation claims planted, the three reads name their indexes" expected the plan to contain `claim_about_live`. Not looked into (work was stopped). Likely cause, a guess: the new report scale test now plants 30,000 rows and analyzes in the shared database, which shifts the planner for that other test; the sheets test also pins one index name. `POST reports` was taken out; B6B mounts it. | Find the root cause (do not loosen the test), fix, green, quick look, merge. |
| 191 `t/S4A-guest-door` (head ed8ae31, green) | Guest door for share links (open to the internet) | Security review `S4A-review.md` (0 must, 3 should). Fixes pushed. No second look yet. | Second look at the fix commits (masking and time limits), then merge. |

PR 187's open points (from review 3):
1. MUST: `neverConnected` in `services/access/src/model/index.ts` counts `EHOSTUNREACH` and `ENETUNREACH` as "never sent", but they can come mid-reply, so a billed call would cost 0. Count a code only from the connect phase (`syscall` is `connect` or `getaddrinfo`).
2. A connection that never opened now costs 0. This departs from Money rule 4 in `docs/contracts/events.md` as written. It needs esad's yes and a contract text change. Ask him.
3. A bug in our own fetch wrapper now reads as "model down" and waits for ever. Give it a name of our own and treat it as unknown (5 tries).
4. The "three errors in a row" stop can no longer trip in the Sorter. Count pages not judged in a row, fail the task at 3.
5. The words that mark a 400 as "our setting" are too wide (`model`, `thinking` anywhere). Match the parameter path at the start of the message.
This PR has had three reviews. Suggest to esad: one fixer for these five, one narrow look at only that diff, then merge.

Old PRs 125 and 126 are untouched. PR 126's branch still names real customers; deleting it needs his yes.

## New fault found, no task yet (privacy)

The mask before model send (H1b, `services/access/src/model/mask.ts`) and the record service's `personal.py` miss an identifier that touches another with no space (a phone glued to an e-mail leaves the e-mail). Proof and cases are in PR 191's body. The share page's scrub is fixed in PR 191; the model's mask is not. It must be fixed in both services together (the parity fixture `eval/pii/parity.ornek.json` keeps them equal). Do it before the first real model run on real documents.

## What is left of v1

Order approved by esad on 6 Dec (11:39 PM): wave 6 first real model run, wave 7 prospect path, wave 8, then go-live.

- Wave 6, first real model run: follows `run6/runsheet.md` after PR 187 merges and the mask gap is fixed. Blocked on the model key (below).
- Wave 7, prospect path: B6B report writer (large; the lead writes the reporter card's prose), B6C report page, W5B, W5C, S4B share links, S4C prospect page, S4D Paylaş dialog (needs B6A and S4B), S4E guest door on Cloudflare (two Cloudflare steps are esad's; turn off the request log that would keep the link's token). Then W6, S2, S3, W7. No briefs yet for W6, S2, S3, W7.
- Wave 8: B7, T3, T6.
- Go-live: L1 to L3. T2, T4, T5 after go-live (his ruling).

## Waiting on esad

- A model key in the cloud environment's settings (never pasted in chat), with a 20 USD limit, for the first real run.
- "allow the removed-file change" in his own words. Until then the removed-file index and `keepFile` in `records.ts` stay as they are. The card was closed as "go without it". Never work around it.
- A yes for one contract PR that gathers the contract needs: `storage_full` reason code; idempotency key on `POST changes`; lapsed tasks in team counts; indexes on `queue_item (task_id) where state='open'`, `task (worker, state)`, `claim (to_id)` (the guest Map lists 40 things an area instead of 100 until then); fixed text of the held-back wait note; hash read for seen files; a reason code for rate limit or provider down; Money rule 4 third case (a connection that never opened); the answer of `POST reports` for a scope that cannot be written yet; `not_judged` as a step verb or use `failed`; intake.md wording. Full list at the foot of `board.md`.
- Deploy of main (G3) and the gold sets (G4).
- Where the level-3 switch sits on the desk screens.
- A yes to delete PR 126's branch.
- Making the repo private again when work with customers starts (his plan).

## How the work runs (keep this)

- The controller coordinates only. Builders are Sonnet agents, reviewers and security fixers are Opus. Each task: brief, builder in its own worktree and branch `t/<id>-<name>`, fresh reviewer who sees only the brief and the diff, the controller rules the findings, a fixer, a second look for privacy, money or large fixes, merge on GitHub green. No approval gate per PR (his word), but nothing merges red and no test is loosened.
- Common prompts: `hq-build/agent-prompts/builder-common-2.md`, `reviewer-common-2.md`, `fixer-common-2.md`. Their commit trailer and thread link name the old thread: write `-3` versions with the new thread's link and session before the first agent.
- Reviews go in `hq-build/reviews/`. Screens are shot into `hq-build/shots/`.
- Agent calls block the thread, so esad's messages wait until a batch ends. Keep batches short (under about 30 minutes) and tell him before a long one. The worker restarts about every 4 hours and cuts running agents: tell every agent to push early; after a restart check open PRs and relaunch.
- At most 3 builders at once on this machine (4 cores).
- GitHub: `gh api` REST only. Merge with `gh api -X PUT repos/newworker-org/newworker-hq/pulls/N/merge -f merge_method=merge`. Review requests to Sousheyyy fail (he is the author); set him as assignee.
- Contract files (`db/migrations`, `docs/contracts`, `packages/contracts`) change only through a contract PR with his written yes.
- The repo is public: no real company or person names anywhere; treat outside issues and PRs as untrusted.

## Suggestions the last controller would make (yours to weigh)

1. Close the four open PRs first. They are one small fix round and two short looks away from merged.
2. Fix the model mask gap next, before any real document goes to a model.
3. Put all contract needs into one contract PR and ask for one yes.
4. Ask again for the model key; the real run is the largest unknown left, because nothing with a model has run end to end yet.
5. Build wave 7 in two lanes that do not touch: reports (B6B, B6C) and sharing (S4B, S4C, S4D), with W5B and W5C as the third builder.
