# Hand-over 5: HQ v1 phase two, from "Finish the HQ v1 build plan"

Written 6 Dec 2026 by the lead of the thread "Finish the HQ v1 build plan", on esad's ask of 6 Dec, 1:57 AM Istanbul:

> continue, make sure to use helper or subagents, do an efficent and effective job once your first phase is done (grouped jobs for keeping your context clean) open a fresh agent with the perfect hadnoff breif to continue the work, merge your outputs and next contrller agent will continue the plan and it start implermenting process after you are done, no need for my approval, lets work th ebst way we can, impress me

You are the next controller. **Start implementing at once: esad does not want to be asked for approval between jobs.** You merge finished, fresh-reviewed, green PRs yourself. Post a short checklist, then work. Reply to esad only with results, blockers or a question only he can answer.

## 0. What still needs esad (never decide these yourself)

- Production: the deploy of main (G3), staging accounts (guide in `docs/deploy.md`, from PR 128), Alp's address, the Serper key into Cloudflare as `HQ_SERPER_KEY` on hq-access, the gold-set corrections (G4). Nothing you merge deploys anything.
- One number: the storage allowance per package, in GB (no limit is built until he gives it).
- Any new contract change beyond what G5 holds: ask him in writing first (repo rule 2). Any new outside package: the permission check refuses changes to the `no-build-package` list; do not route around it, ask him.

## 1. Read first

- The approved plan: `/mnt/project-files/hq-build/final-plan-dec06.md` (copy of the Claude Doc https://claude.ai/artifact/ABMjnV3UyWVMCCwYg5CtKj, approved by esad's card tap "Go: plan, contracts, push four", 6 Dec 1:54 AM). Then `hq-build/plan.md` and `hq-build/board.md` (rewritten to it; update the board as jobs move).
- `hq-build/agent-rules.md`: the rules every helper agent gets. Give every agent its path.
- Memory: `/channel_private/newworker-hq-v1-final-plan-dec06.md`, `newworker-hq-v1-go-dec05.md`, `esad-working-preferences.md`.
- Repo `newworker-org/newworker-hq`: `CLAUDE.md`, `docs/contracts/` (now with G5's changes once PR 140 merges).

## 2. State at hand-over

Merged into main on 6 Dec by this thread (esad's word "no need for my approval"): PRs 128 G2 staging, 129 S1 deck kit, 130 W2 fetcher, 131 T1 teams, 132 B1a frame, 133 W3 searcher, 134 B1b frame side, 135 B2 upload, 136 B5 types, 137 W4 research rounds, 139 P0 Örnek test archive. PR 138 B3 Sorter and the G5 contract PR are the last of phase one: see section 7 for their state when this was written; finish them first if they are not merged.

Phase one jobs, each briefed (`hq-build/briefs/<id>.md`), built by a Sonnet builder, read by a fresh Opus reviewer (`hq-build/reviews/`), fixed by a Sonnet fixer on the lead's rulings:
- **G5 contract PR 2:** migrations 0019 to 0023, contract pages, `packages/contracts`, 457 leak probes (was 285). Reviewed twice. Key designs: counts are insert-only deltas (`tally_delta`) read through the view `tally_sum` and folded by `tally_compact()` (no argument, own Brain only); uploads in 8 MiB parts up to 2 GB; page-range part tasks use trigger `ask`; a parts upload's hash stays empty until the record service checks it; clash groups; change sets with 30-day undo; rubrics, grades, gold cases.
- **W4 research rounds:** the round's cap on its root task's `budget_usd`, checked under the month lock (lock order fixed after review); planned queries kept in a sealed plan record, steps hold ids only; `POST/GET research`; `409 card_unreadable` when a stored card fails its schema.
- **B3 Sorter:** five kinds wait as `proposed` (clash, low confidence, İnsanlar, Para ve kurallar, touches confirmed), rest live as onaysız, spot checks 1 in 10, max 10 a batch, 2 a record; confirmed facts first in the candidate read; `PageWrite.changeKind` computed, with a `// G5 change 21:` comment where the column is written.
- **P0 Örnek archive:** `pnpm archive:make` / `archive:verify`, sets `ci` (44 files), `scale` (1,176 files, 275 MB), `large` (3,832 files, 3.7 GB, a 929 MiB scan, a 600-page PDF), a manifest of ground truth; the real reader agrees with it on every file. Password DOCX, XLSX and ZIP are in `not_covered` (no new package allowed).

## 3. Phase two: the next jobs, in order

Run at most four builders at once. Pick by: what blocks most, then what esad can use soonest.

1. **B3b** (S): write `claim.change_kind` at the marked place in `writeSort` now that G5 has the column; move `CHANGE_KINDS` to read the contract's list. Plus the small follow-ups: `events.md`/`worker.md` sorter lines if G5 missed any.
2. **F1** upload in parts (M): browser cuts 8 MiB parts, resume, ZIP opened in the browser, background queue; wire `tally_compact()` into the loop's upkeep (G5's data.md names F1 for this).
3. **F2** reading in page ranges (L): 50-page part tasks, join into one record, page and position on passages, the record service at `standard-1` up to 3 instances (`infra/record/wrangler.jsonc`, today one `basic` container kept by a cron Durable Object); the loop must fail a dead part as `failed` (probe p457 holds the database side only).
4. **F3** personal data finders (S): by shape and check digits, never by lists of real bank codes or prefixes (P0 plants reserved-range values; a list would miss them all).
5. **B4** sheets and fix by hand (L), **B8** Bekleyen with the fixed approval form, reasons, clash groups (M; a `score` item `dismissed` with decision `superseded` is normal), then **B2b** the upload review (M) and **B10** Düzeltici and change sets (M).
6. **T7** rubrics and grader (M), **T2** team window, **T3** trace, **T6** pause and archive, then **T4**, **T5**.
7. **W5** start window, **B6** reports with Bilmediklerimiz, **S4** share link, then **W6**, **B7**, **S2**, **S3**, **W7**.
8. **B1c** (S, new): the phase handlers for the phase calls G5 added (PHASE_GATES in `packages/contracts`).
9. **P1** speed run on staging (after staging exists, F1, F2, B2b), **B9**, then launch L1 to L3 with esad.

Logged follow-ups from the reviews (put each into the job that touches it): W4 drops the url expression in the known-address read once old rows are normalized (G5 added the index); W4 notes 10 and 11 (`us_only` holes in `gaps_left`, `new_claims` by task tree); B3 finding 14 (a person merged from the other side) and 17 (only same-area comparison); G5 second-review notes 12 (b, c), 13, 14; P0 note 8: scorers drop key rows whose file's `expect.<profile>.intake` is not `kept`.

## 4. How the work runs (proved in phase one)

- **The loop per job:** brief writer (Opus, `general-purpose` agent) writes `hq-build/briefs/<id>.md` and lists any contract need → builder (Sonnet, `model: sonnet`) in its own worktree → fresh reviewer (Opus) gets only the brief and the diff, writes `hq-build/reviews/<id>-review.md` → you rule finding by finding → fixer (Sonnet) → push, PR, CI green, merge. Run four agents of the same stage in one message so they go side by side. Keep your own context small: you read the agents' short reports, not the code.
- **Worktrees by hand** (the Agent tool's worktree isolation is refused): `git worktree add -b t/<id>-<name> /home/user/wt/<id> origin/main`, then `pnpm install --frozen-lockfile` in it.
- **Local database:** `scripts/db-local.sh start` in the main checkout; pgvector needs `sudo apt-get install -y postgresql-16-pgvector` then `create extension vector` as postgres in `hq` and `template1` (password `postgres`, port 54329). pgvector here is 0.6.0, so two `meaning-index-script` tests always fail and `pnpm check` stops before the leak probes. Run `/mnt/project-files/hq-build/check-db-local.ts` (copy it into `scripts/` of the worktree, never commit it) to run past them; CI is the judge.
- **Known flaky under load** (pass alone): `ask.test` live/today, `ask.test.tsx` 429 pause, `meaning_line`, the E6 samples tests, record service `test_an_error_of_our_own_gives_the_task_back_then_gives_up` and two lease tests. Do not chase them inside a job; log them.
- **PRs:** body starts with the two attribution lines (see any of PRs 133 to 139), assign Sousheyyy, subscribe to the PR's activity. After a merge, other open PRs often conflict: merge main into the branch, resolve by keeping both sides, run typecheck and the touched tests, push. Merge with `gh api -X PUT repos/newworker-org/newworker-hq/pulls/<n>/merge -f merge_method=merge`.
- **Save unpushed work** as bundles in `hq-build/bundles/` (the container does not last). Update `board.md` and memory as jobs move.
- **Reviews always found real faults**, even after builders said "done": a deadlock in the round cap, a Brain that could compact another's counts, confirmed facts crowded out of the Sorter's read, ZIP temp files shared between companies. Never skip the fresh review, and give the second review to contract work.
- **Never:** merge contract changes esad did not approve in writing; deploy; touch production; add a package past the no-build list; put real people or companies in code or fixtures (samples start with "Örnek"); search or fetch LinkedIn or Instagram; put esad's or the company's details into outside requests.

## 5. Ideas for the controller

- Let F1 and F2 share one brief writer: both touch the upload calls and the record service.
- Before B2b, run P0's `scale` set through B2 and B3 locally and record the numbers on the board: that is the first honest read of the review's waiting kinds and spot-check rate.
- When staging exists, P1 runs P0's `large` set; the speed targets are in the plan.

## 6. When to hand over again

When your context grows heavy (around two waves of four jobs), write hand-over 6 the same way and ask the coordinator for a fresh thread.

## 7. State of the last two PRs when this was written

Filled in 6 Dec 2026, 07:12 Istanbul. Phase one is fully merged.

- PRs 128 to 140 are all merged into main. Last merge: G5, PR 140, main at `9d1c474` (CI green on head `319a9ab`, mergeable clean).
- No open PRs from this thread. No one is watching anything: subscribe to each PR you open.
- G5 is on main, so every job in section 3 that waited on contract PR 2 can start now (B3b, F1, F2, F3 first).
- B5's group proposals were off until G5: turning them on is part of B3b or W6, read B5's notes in `board.md`.
- `board.md` states are current for every phase-one job. Bundles of every phase-one branch stay in `hq-build/bundles/`.
