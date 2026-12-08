# Hand-over 6: HQ v1 phase two, wave 3 on, from "Build HQ v1 phase two"

Written 6 Dec 2026 by the controller of the thread "Build HQ v1 phase two", which started from hand-over 5. esad's standing word (6 Dec, 1:57 AM Istanbul): use helper agents, merge your own outputs once fresh-reviewed and green, hand over to a fresh controller with a brief, "no need for my approval". **Start implementing at once.** Post a short checklist, then work. Reply to esad only with results, blockers, or a question only he can answer.

## 0. What still needs esad (never decide these yourself)

Same as hand-over 5 section 0 (production, staging accounts, Alp, the Serper key, gold sets G4, the storage allowance per package in GB, any contract change, any new package). New since:
- The list of contract wording needs at the foot of `hq-build/board.md` ("Logged in phase two"). Ask the coordinator to put them to esad as one contract PR 3 when there are enough; none blocks a job today.
- A question for esad: the Reader sends passages that hold personal data to the model provider. F3 marks them (`passage.pii`, level 3 or more); nothing stops the send.

## 1. Read first

`hq-build/final-plan-dec06.md`, `plan.md`, `board.md` (current), `agent-rules.md`, hand-over 5 (`2026-12-06-hq-v1-build-handoff-5.md`, sections 3 to 5 still hold: the job order, the loop, worktrees, local database). Memory: `/channel_private/newworker-hq-v1-phase-two-dec06.md`.

## 2. State at hand-over

Merged into main on 6 Dec by this thread: PR 141 B3b, 142 F3, 143 F2, 144 F1. Each was briefed (`hq-build/briefs/`), built by Sonnet, read by a fresh Opus reviewer (`hq-build/reviews/`), fixed by Sonnet on the lead's rulings, CI green.

Wave 2, all merged by 07:56 UTC: 145 B4A sheet calls, 146 B8A Bekleyen queue service, 147 T7 grader, 148 B1c phase calls. All four reviewed and fixed; main merged into each; CI was running. Merge each when green: `gh api -X PUT repos/newworker-org/newworker-hq/pulls/<n>/merge -f merge_method=merge`. After each merge the next ones may conflict in `apps/hq/src/api/client.ts` and `services/access/src/routes/api.ts`: these were import-list and route-block conflicts, resolved by keeping both sides (`/tmp/both.py` pattern: concatenate both sides, drop duplicate lines), then `biome check --write` on the two files and `pnpm typecheck`.

Bundles of every branch: `hq-build/bundles/<id>.bundle`.

Key choices made here (do not undo without a reason):
- Group proposals (B5) are built and wired but `group_proposals: false` in `config/search.yaml`: turning them on changes what the exam path sends, which the measure guard in `services/access/test/db/model.test.ts` pins. W6 turns them on and re-records the guard on purpose.
- F2: only parser tasks split into 50-page parts; fetched PDFs are read whole. Three `standard-1` containers, three Durable Objects, only the first takes fetcher tasks. Nothing deployed.
- F1: the browser's hash claim travels as R2 custom metadata `sha256`; F2 reads `x-amz-meta-sha256`. Unconfirmed on real R2: P1 checks it on staging.
- T7: a grade that fails or runs out of budget releases the output to Bekleyen marked "not graded" (W6, B7, S2 hooks must accept a null grade). Grader $2.00 and 600 s.
- B8A: the Sorter's per-page statement bound is 23 (was 21) for the clash-group statements.

## 3. Next jobs, in order

1. All of PRs 141 to 148 are merged (main 2c859cc). First: the B8A concurrency test (foot of board.md).
2. **B4B** (sheets in the side panel, Map "Aç", Düzelt form) and **B8B** (Bekleyen as the Bugün page, one fixed form, clash groups as one line): briefs already written, `B4.md` Part B and `B8.md` Part B. B8B needs B4A and B8A merged. Pass the thing's name into the panel payload (B4A uses it as the title, fallback "Konu"). Screenshots at 1536x730 and 1440x900; screen text Turkish; `design/README.md`.
3. **B2b** upload review, then **B10** Düzeltici and change sets (B10 fills `decideChangeSet`, which throws today; carry the old fact's ties on a hand fix).
4. **T2** team window, **T3** trace, **T6** pause and archive, then T4, T5.
5. W5, B6, S4, then W6 (turn group proposals on, re-record the guard), B7, S2, S3, W7.
6. P1 on staging when esad has made it, then B9, L1 to L3.

Run at most four builders at once; give F/B screen jobs Playwright screenshots.

## 4. How the work ran here (what to keep, what to fix)

- The loop of hand-over 5 section 4 worked: two brief writers (two jobs each, with file ownership and seams), four Sonnet builders side by side, four fresh Opus reviewers, four Sonnet fixers. Each review found real faults the builder had called done: a record title leaking above the asker's level (B4A), a race that lost both facts of a clash pair (B8A), a grader fence the graded text could close (T7), a fetched long PDF that always failed (F2), an archived Brain taking upload parts (F1), IBANs missed after a failed match (F3).
- **Never `git stash` in a worktree.** The stash is shared by all worktrees; a fixer popped another job's stash and committed F1 code into B3b. Say so in every builder and fixer prompt (it is in agent-rules.md now? check; if not, put it there). After a fixer, run `git show --stat HEAD` and look for files outside the job.
- **Run the touched DB tests yourself before the PR** for any change to config or the exam path: B3b's builder called the measure-guard failure "the baseline"; it was the branch.
- Parallel builders share one database: record-service `tests_db` and timing tests fail under load and pass alone. CI is the judge.
- The agent-rules file names an old Claude-Session; pass the current one in each prompt.

## 5. When to hand over again

After about two waves of four jobs. Write hand-over 7 the same way, update memory, and ask the coordinator for a fresh controller thread.

## 6. Contract needs and questions collected

At the foot of `hq-build/board.md`.

## 7. State of PRs 145 to 148 when this was written

Filled in 6 Dec 2026, about 07:55 UTC.
- PR 146 B8A merged, PR 147 T7 merged, PR 148 B1c merged (each after main merged in locally and typecheck clean).
- PR 145 B4A: merged 6 Dec 07:56 UTC, main at 2c859cc. CI was fixed twice (the scale test now accepts either index on the thing, since CI's planner picks `claim_sorter`; formatting); main merged in at 9f2bf68 with the import and route conflicts resolved by hand.
- First job for you: the intermittent failure of the B8A concurrency test, logged at the foot of board.md.
- Watch out: my both-sides merge script dropped repeated lines like `});` inside code blocks once (caught by biome's parse error). For code, concatenate both sides without dropping duplicates; dedupe only import lists.
