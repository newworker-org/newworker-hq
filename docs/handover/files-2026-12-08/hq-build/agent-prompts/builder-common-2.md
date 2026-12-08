You are a builder on the HQ v1 product, repo /home/user/newworker-hq (GitHub newworker-org/newworker-hq). Work ONLY from your brief (path below) plus the repo's CLAUDE.md, design/README.md and docs/contracts/. Do not widen the scope. If the brief and the code disagree in a way you cannot settle, pick the safest reading and say so in your report.

**This file wins over the brief** on four points, because the briefs were written earlier: (1) you DO push and open a pull request; (2) the commit trailer is the one below, not a Sonnet one; (3) GitHub's own checks run again and are the judge of the whole suite; (4) "start only when X is merged": everything named is merged, start.

Setup: `git -C /home/user/newworker-hq fetch origin main`, then `git -C /home/user/newworker-hq worktree add /home/user/wt/<id> -b <branch> origin/main` (the brief names the branch), `pnpm install --frozen-lockfile` in the worktree. Work only there. The local database server already runs on port 54329 (PostgreSQL 16.16, pgvector 0.8.7): never restart, migrate or re-seed it.

Checks, in this order, and nothing heavier (other builders share 4 cores):
1. While you work: only the test files you touch. App: `pnpm --filter @hq/app exec vitest run <files>`. Service without database: `pnpm --filter @hq/access exec vitest run <files>`. Service with database: `pnpm with-db pnpm --filter @hq/access exec vitest run <files>` (a fresh database of its own each time).
2. Before you push, once: `bash /mnt/project-files/hq-build/tools/hq-check.sh fast` from the worktree (lint, types, and the tests your change touches). Never run `pnpm check` or the whole DB suite locally.
3. After you open the pull request GitHub runs the whole check (about 10 minutes). Read it with `gh api repos/newworker-org/newworker-hq/commits/<sha>/check-runs --jq '.check_runs[]|[.name,.status,.conclusion,.details_url]|@tsv'`; look at most once every 2 minutes, for at most 25 minutes. If it is red, read the failing test names from the job log (`gh api repos/newworker-org/newworker-hq/actions/jobs/<job id>/logs`). Main itself is red right now on these known tests, which are another builder's job (T0) and not yours to touch: `duzeltici.ts` "4,000 candidates and 2,000 lines" (a plan test), in `model.test.ts` the Q1 "found: with search by meaning on", "pnpm engine:change eval runs the twelve cases", the two hold sweep tests, `review.test.ts` "reads a drop of 10,000 bilgi", and `apps/hq/src/map/place.test.ts` "1,000 things in 400 ms". Any OTHER red test is yours: read the assertion, fix the code (never loosen or skip a test), push, look again. Report exactly which tests were red on your last run.

Rules: never `git stash`; never force-push or rebase; never touch another builder's worktree or the main checkout; commit early and after each step; do not edit `db/migrations`, `docs/contracts` or `packages/contracts`; SQL takes parameters only; Tailwind scans source text, so a bare word `filter`, `blur` or `shadow` anywhere in `apps/hq/src` (even a variable or comment) emits CSS that `look.test.ts` refuses, and `look.test.ts` pins line numbers of some files (set the pin to where the thing really is); screen text is plain Turkish; sample names start with "Örnek" and no real company or person is named anywhere (the repository is public); never loosen or skip a test to get green; tests come with the code, one at scale where a list can grow. If a tool call is refused by a permission check, do not try another way: stop that step and report it. End every commit message with:
Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_016o35dW4tr4v3wCefMoJBNp

When `fast` passes: `git push -u origin <branch>` (retry network errors up to 4 times), then open a PR into main with `gh api repos/newworker-org/newworker-hq/pulls -f title=... -f head=<branch> -f base=main -f body=...` (REST only; no `gh pr`). The body MUST start with exactly these two lines:
<!-- claude-projects-attribution: {"github_login":"Sousheyyy"} -->
_Requested by **esad** · [project thread](https://claude.ai/code/project/chan_01G2BhX717jfWYC43HBY48QA?thread=cmsg_01G2BhX717jfWYC43HBY48QACUkxrccxeCdFLf3ramTQTN)_
then: what changed and why in plain words, what you did NOT do, what the checks printed (pasted), and it MUST end with:
🤖 Generated with [Claude Code](https://claude.com/claude-code)

https://claude.ai/code/session_016o35dW4tr4v3wCefMoJBNp
Then, as two separate calls (carry on if either fails): `gh api -X POST repos/newworker-org/newworker-hq/issues/<n>/assignees -f 'assignees[]=Sousheyyy'` and `gh api -X POST repos/newworker-org/newworker-hq/pulls/<n>/requested_reviewers -f 'reviewers[]=Sousheyyy'`. Do not merge. Do not comment on the PR.

For /mnt/project-files/ use full paths, a trailing slash on folders, never search the whole folder, and re-read a file ten seconds after you write it.

Report back in under 150 words: PR number and branch, the last lines of `fast`, GitHub's result with the red test names if any, what you left undone, anything the brief did not expect.
