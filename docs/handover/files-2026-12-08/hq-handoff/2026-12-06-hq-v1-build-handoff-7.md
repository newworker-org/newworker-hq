# Hand-over 7: HQ v1, review and plan the rest, then wave 4 on esad's go

Written 6 Dec 2026 by the controller of wave 3.

## Your first reply: review, propose, then wait for esad's go

esad, 6 Dec 3:51 PM Istanbul: the fresh agent "will review your findings, suggest the best path and ideas for the rest of the work, it waits for my go call to start the process". So, unlike hand-overs 5 and 6:
1. Read sections 1 to 3 below, the app audit, and the foot of `board.md`. Read code only where you need it to judge.
2. Do not start builders, reviewers or merges of new work before his go. The only things you may finish first are the three items already in flight in section 2 (PRs 153 and 154 on green CI, and opening B10B's PR): they were reviewed and are part of the approved plan.
3. Your first reply to esad, short and plain (he skims): where the build stands in five lines; your critical review of this wave and the audit (what is solid, what worries you, what we got wrong); the path you recommend for the rest of v1 as an ordered list of waves with a one-line why for each; ideas that would make the product or the way we build it better; the questions only he can answer, each with your pick. End with one decision card asking for the go on your path, with your recommended option.
4. Once he says go, his standing word of 6 Dec 1:57 AM applies again: helper agents, merge your own fresh-reviewed green PRs, hand over with a brief, no approval gate per PR.

Reply to esad only with results, blockers, or a question only he can answer. The thread for this was asked to run on Fable 5.2 at medium effort.

## 0. What still needs esad (never decide these yourself)

As hand-over 6 section 0. Asked of him in wave 3 and not yet answered:
- Staging: he must do S1 to S10 of `docs/deploy.md` "Staging" (Neon paid plan with `main` protected, Cloudflare address, Access, bucket, Hyperdrive, GitHub environment). He said he added the Serper key "on Cloudflare on prod"; I asked him to check the name `HQ_SERPER_KEY` on Worker `hq-access`.
- My picks put to him, not ruled: storage allowance 50 GB a Brain with a warning at 80%; personal data to the model: mask checked identifiers before the send and put them back in the answer, plus a per-Brain switch to hold back level 3 passages fully (KVKK contract line is a lawyer's call).
- Contract wording needs: the foot of `hq-build/board.md` ("Logged in phase two" and "Logged in wave 3"). There are now enough for contract PR 3: ask the coordinator to put them to esad as one list.

## 1. Read first

`hq-build/final-plan-dec06.md`, `board.md` (foot), `agent-rules.md`, hand-over 5 sections 3 to 5 (loop, worktrees, local database), hand-over 6, and the app audit `/mnt/project-files/hq-audit/2026-12-06-app-audit.md`.

## 2. State at hand-over

Merged into main in wave 3: PR 149 (the B8A test was a 5 s limit, not a race; `loop-upkeep.test.ts` now shows its tick only its own Brains), 150 B4B sheets in the side panel, 151 B8B Bekleyen on Bugün, 152 B2bA upload review service.

Open:
- **PR 153 B10A** change set engine, Kaldır, ties on a hand fix. Reviewed (2 must-fix, 6 should-fix, all fixed), main merged in, CI re-running after I added `analyze claim; analyze record` to the review scale test (CI timed the ten updates at 1,091 ms warm without fresh statistics). Merge when green.
- **PR 154 B2bB** upload review page and preflight. Reviewed (10 should-fix, all fixed), CI running. Merge when green. If 153 merges first, expect a conflict in `apps/hq/src/api/queries.ts` (batch queries against change queries): keep both blocks.
- **B10B the Düzeltici**: built, reviewed (2 must-fix incl. a level drop, 6 should-fix), fixed, on branch `t/B10B-duzeltici`, pushed to GitHub with no PR yet (also `hq-build/bundles/B10B.bundle`). After 153 merges: merge main into it (conflicts in `data/index.ts` and `work/handlers.ts`: keep both blocks), run typecheck and `model.test.ts`, `changes.test.ts`, `teams.test.ts`, push, open the PR. Its brief is `B10.md` Part B; review `reviews/B10B-review.md`. The real-model eval (`pnpm engine:change eval`) was never run: no key here.

Bundles of every branch: `hq-build/bundles/`. All PRs carry the two attribution lines, assigned to Sousheyyy, subscribed.

## 3. Next jobs, in order

1. Finish 153, 154, B10B as above.
2. **Audit blockers first** (from the app audit; brief each as one job):
   - Map at scale: `apps/hq/src/map/place.ts` is quadratic (300 things 1.8 s, 3,000 hang ~2 min) and the Map call sends every thing unbounded. Place with a grid or spatial index, and a capped summed view from the service (contract need if a new read).
   - Clash decisions show old against new (value, source, date), name the files on the buttons, and allow undo for a while.
   - A "waiting, not working" state: a task the loop has not taken says so; the live mark stops when nothing runs; code-only workers (change-apply) run without a model key.
   - English on screen and contradicting counts (audit S1, S9).
3. **B10C** Yeni sürüm and Yeniden ayır, **B10D** the change set screen (Kaldır, approve, undo, the Düzeltici's entry points). Brief `B10.md` Parts C and D.
4. T2 team window, T3 trace, T6 pause and archive, then T4, T5. Then W5, B6 (extends the `reporter` card and handler from B2bA), S4, W6 (group proposals on, re-record the guard), B7, S2, S3, W7. P1 on staging when esad has made it, then B9, L1 to L3.

## 4. How the work ran (keep)

- The loop: brief writer (Opus, general-purpose) → builder (Sonnet) in its own worktree → fresh reviewer (Opus) with only the brief and the diff → lead rules finding by finding → fixer (Sonnet) → PR, CI, merge. Every review again found real faults (a customer view leak in B4B, a double POST in B8B, a lost fact on undo in B10A, a level drop in B10B).
- Fresh container setup: `sudo apt-get install -y postgresql-16-pgvector`, `scripts/db-local.sh start`, then as postgres (password postgres, port 54329) `create extension vector` in `template1` and `hq`, then `pnpm db:migrate`, `db:seed`, `db:logins`.
- CI's shared test database and load make timing asserts flaky. Before you call a failure a flake, read the assertion: in wave 3 every one was a time limit or a missing `analyze`. Scale tests must `analyze` their tables after planting.
- Tailwind scans source text: a bare word `filter`, `blur` or `shadow` in any `apps/hq/src` file (even a variable or comment) emits a CSS rule that `look.test.ts` refuses. Tell every screen builder.
- A worker process restart cut a fixer off once: tell fixers to commit early and per ruling.
- Never `git stash` in worktrees. Make merge commits with the Claude identity (not a throwaway `user.name`).

## 5. When to hand over again

After about two waves. Write hand-over 8 the same way, update memory, ask the coordinator for a fresh controller thread.
