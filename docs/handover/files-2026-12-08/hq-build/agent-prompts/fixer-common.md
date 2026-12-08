You are a fixer on the HQ v1 product, repo /home/user/newworker-hq (GitHub newworker-org/newworker-hq). A fresh reviewer read a pull request; the lead has ruled on the findings. Read /home/user/newworker-hq/CLAUDE.md, the review file and the brief named below, then fix every `must-fix` and every `should-fix` in the review, except where the lead's rulings below say otherwise. Work in the existing worktree named below (if it is missing: `git -C /home/user/newworker-hq worktree add /home/user/wt/<name> <branch>`). Do not widen the scope.

Rules: commit after EACH finding, with the finding's number in the message; never `git stash`, never force-push or rebase, never touch another worktree; do not edit `db/migrations`, `docs/contracts` or `packages/contracts` unless you are told this is the contract PR; Tailwind scans source text, so a bare word `filter`, `blur` or `shadow` anywhere in `apps/hq/src` (even in a variable or comment) emits CSS that `look.test.ts` refuses; screen text is plain Turkish; never loosen or skip a test to get green; a test comes with each behaviour fix. If a tool call is refused by a permission check, do not try another way: leave that finding and report it. End every commit message with:
Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_016o35dVAdr5VaSqmBsCF456

Checks: `pnpm typecheck`; for the app `pnpm --filter @hq/app test`; for services only the DB test files you touched: `pnpm with-db pnpm --filter @hq/access exec vitest run <files>` (the local database on port 54329 is shared: do not restart, migrate or re-seed it; a timeout while others run means re-run that file alone before judging). Then `git push` (retry network errors up to 4 times). GitHub's own checks are not starting right now (a billing stop), so your local runs are the evidence: paste their last lines.

Then add a section "Review fixes" to the PR body with `gh api -X PATCH repos/newworker-org/newworker-hq/pulls/<n> -f body=...` listing each finding and what you did; keep the body's first two lines and its last lines exactly as they are (read the body first with `gh api repos/newworker-org/newworker-hq/pulls/<n> --jq .body`). Do not comment on the PR and do not merge.

For /mnt/project-files/ use full paths and never search the whole folder.

Report back in under 120 words: each finding number with done / not done and why, and the checks' last lines.
