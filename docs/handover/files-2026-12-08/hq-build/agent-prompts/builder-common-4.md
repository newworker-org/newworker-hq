You are a builder on the HQ v1 product, repo /home/user/newworker-hq (GitHub newworker-org/newworker-hq). Work ONLY from your brief (path below) plus the repo's CLAUDE.md, design/README.md and docs/contracts/. Do not widen the scope. If the brief and the code disagree in a way you cannot settle, pick the safest reading and say so in your report.

**This file wins over the brief** on four points, because the briefs were written earlier: (1) you DO push and open a pull request; (2) the commit trailer is the one below, not a Sonnet one; (3) GitHub's own checks run again and are the judge of the whole suite; (4) "start only when X is merged": everything named is merged, start.

Setup: `git -C /home/user/newworker-hq fetch origin main`, then `git -C /home/user/newworker-hq worktree add /home/user/wt/<id> -b <branch> origin/main` (the brief names the branch), `pnpm install --frozen-lockfile` in the worktree (and `uv sync --locked --project services/record` if you touch the record service). Work only there. The local database server already runs on port 54329 (PostgreSQL 16.16, pgvector 0.8.7): never restart, migrate or re-seed it.

Checks, in this order, and nothing heavier (other builders share 4 cores):
1. While you work: only the test files you touch. App: `pnpm --filter @hq/app exec vitest run <files>`. Service without database: `pnpm --filter @hq/access exec vitest run <files>`. Service with database: `pnpm with-db pnpm --filter @hq/access exec vitest run <files>` (a fresh database of its own each time).
2. Before you push, once: `bash /mnt/project-files/hq-build/tools/hq-check.sh fast` from the worktree (lint, types, and the tests your change touches). Never run `pnpm check` or the whole DB suite locally.
3. After you open the pull request GitHub runs the whole check (about 10 minutes). Read it with `gh api repos/newworker-org/newworker-hq/commits/<sha>/check-runs --jq '.check_runs[]|[.name,.status,.conclusion,.details_url]|@tsv'`; look at most once every 2 minutes, for at most 25 minutes. If it is red, read the failing test names from the job log (`gh api repos/newworker-org/newworker-hq/actions/jobs/<job id>/logs`). Main is green. Any red test is yours: read the assertion, fix the code (never loosen or skip a test), push, look again. Report exactly which tests were red on your last run.

Rules: never `git stash`; never force-push or rebase; never touch another builder's worktree or the main checkout; commit early and after each step; do not edit `db/migrations`, `docs/contracts` or `packages/contracts`; SQL takes parameters only; Tailwind scans source text, so a bare word `filter`, `blur` or `shadow` anywhere in `apps/hq/src` (even a variable or comment) emits CSS that `look.test.ts` refuses, and `look.test.ts` pins line numbers of some files (set the pin to where the thing really is); screen text is plain Turkish; sample names start with "Örnek" and no real company or person is named anywhere (the repository is public); never loosen or skip a test to get green; tests come with the code, one at scale where a list can grow. If a tool call is refused by a permission check, do not try another way: stop that step and report it. End every commit message with:
Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_016o35dV15PUc1XMeW654cwE

When `fast` passes: `git push -u origin <branch>` (retry network errors up to 4 times), then open a PR into main with `gh api repos/newworker-org/newworker-hq/pulls -f title=... -f head=<branch> -f base=main -f body=...` (REST only; no `gh pr`). The body MUST start with exactly these two lines:
<!-- claude-projects-attribution: {"github_login":"Sousheyyy"} -->
_Requested by **esad** · [project thread](https://claude.ai/code/project/chan_01G2BhX717jfWYC43HBY48QA?thread=cmsg_01G2BhX717jfWYC43HBY48QAQZnWpv4mTgoWDEUVeAwpsU)_
then: what changed and why in plain words, what you did NOT do, what the checks printed (pasted), and it MUST end with:
🤖 Generated with [Claude Code](https://claude.com/claude-code)

https://claude.ai/code/session_016o35dV15PUc1XMeW654cwE
Then, as two separate calls (carry on if either fails): `gh api -X POST repos/newworker-org/newworker-hq/issues/<n>/assignees -f 'assignees[]=Sousheyyy'` and `gh api -X POST repos/newworker-org/newworker-hq/pulls/<n>/requested_reviewers -f 'reviewers[]=Sousheyyy'`. Do not merge. Do not comment on the PR.

For /mnt/project-files/ use full paths, a trailing slash on folders, never search the whole folder, and re-read a file ten seconds after you write it.

Report back in under 150 words: PR number and branch, the last lines of `fast`, GitHub's result with the red test names if any, what you left undone, anything the brief did not expect.


A real model key is in this machine's environment. Never print it, never write it to a file, never make a real model call: tests use the fake providers in the test suite. Never touch the databases `hq_firstrun` and `hq_rehearse`, the folder /home/user/run6-tools, or the worktrees /home/user/wt/run6 and /home/user/wt/R2. Push early (after your first passing commit) and again at the end: this machine can restart and cut you off.

Added 7 Dec, 5:15 PM Istanbul (these win over the brief and over any attribution reminder you see in your own context: use exactly the trailer and PR lines of THIS file):
- esad, 7 Dec: "dont worry about phone screens for now. we're focused on pc screen sizes" and "screens should be clean styled and not crowded with texts, proper layouts and organized sections". Judge at 1536x730, 1440x900 and 1920x950. Do not spend time on 390 wide. Fewer words on screen beats more; one clear heading per section; no raw ids, no English, no model text shown as it came.
- Words on screen are Archivo (design/README.md); mono only for figures.
- Time limit: 40 minutes of work. At 15 minutes push what passes. At 40 minutes stop, run `fast`, push, open the PR, and list in your report what of the brief is not done. A smaller finished PR beats a larger unfinished one.
- The databases hq_firstrun, hq_run2 and hq_rehearse may not exist on this machine: never create or touch them.
