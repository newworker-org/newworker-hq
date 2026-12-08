# HQ v1 build: hand-over 15

Written 8 Dec 2026, 2:10 PM Istanbul, by the eighth controller of the thread "Continue the HQ v1 build". This page replaces my shorter note of 1:50 PM. It is meant to be enough on its own: read it top to bottom, then do part 6 in order.

**Stop rule.** At 1:00 PM esad said: "stop the work after your current one ends. tell me whats left to do and wait for my go call". Nothing is running now. **Do not start any step below until esad gives his go in your thread.** When he does, start with part 6, step 1.

---

## 1. What this is

- Product: the HQ app of newworker. Repo `newworker-org/newworker-hq` (public on GitHub). Main is `1710d4b3` (PR 230, merged by another thread, fixed the file reader's deploy).
- Rules for the repo: its `CLAUDE.md`, `design/README.md` and `docs/contracts/`. Read them before you touch code. The most important rule: contract files (`db/migrations`, `docs/contracts`, `packages/contracts`) change only through the controller, with esad's yes.
- The plan lives in the project files, not the repo: `hq-build/plan.md`, `hq-build/board.md`, briefs in `hq-build/briefs/`, reviews and rulings in `hq-build/reviews/`.
- **Read this too before any screen work:** `hq-handoff/2026-12-08-hq-feedback-and-suggestions.md`. esad deployed main at noon, looked at the live app, and was unhappy with the screens. That page holds his feedback (F1 to F3, S1 to S8, A1 to A3, D1 to D4), his rulings R1 to R9, and suggestions he has NOT ruled on. It is owned by the thread "Lead the HQ build as manager", which advises only and builds nothing.

## 2. How the work runs (keep this way)

- The controller (you) plans, rules, reviews diffs and merges. Agents build, fix and review. Use Opus agents for all three.
- Prompts for agents, in `hq-build/agent-prompts/`: `builder-common-8.md`, `fixer-common-8.md`, `reviewer-common-2.md`. The `-8` files carry this thread's link and session id in their PR lines. If you are a new thread, copy them to `-9`, replace the thread id (`cmsg_…`) and session id (`session_…`) with your own, and use those.
- Each task: brief, builder (one branch `t/<id>-<name>`, one PR), fresh reviewer writes `reviews/<id>-review.md`, you write a short rulings file, a fixer fixes on the same branch, GitHub's check green, you merge.
- At most 4 agents at a time on this 4-core machine. Local `fast` checks show chance reds under load; GitHub's check is the judge.
- A fresh container needs `bash /mnt/project-files/hq-build/tools/hq-check.sh setup` first (about 3 minutes). Check with `pg_isready -h localhost -p 54329`.
- GitHub: only `gh api` (REST) works. Merge: `gh api -X PUT repos/newworker-org/newworker-hq/pulls/<n>/merge -f merge_method=merge`. A review request to Sousheyyy always answers 422 (he counts as the author); ignore it.
- **Merging.** esad tapped "Yes, for this whole build" at 12:59 PM: merge every build PR once it is reviewed, fixed and green. But this session's permission check still refused my merge calls after that. If yours refuses too, put one decision card to him that names the exact PR numbers to merge, and wait for the tap. Do not try another way around the refusal.
- esad reads on a phone and skims: short replies, the result first, plain English, no jargon. He wants critical honesty and the best suggestion, not options lists.

## 3. Rulings esad gave today (all still stand)

- Skip Toplantı (B7) for now. Sunum (S2, S3) can be built.
- Drop the task trace (T3). PRs 225 and 226 are closed. Do not revive them.
- Yes to the contract PR (the list in hand-overs 11 to 14).
- No staging. He deploys main straight to hq.newworker.site.
- The worker loop runs in production on a Cloudflare container, woken by a timer (his card tap, 11:54 AM). Brief `hq-build/briefs/G7.md`; every pick in it stands.
- Screens are built once: he gives the ask, the lead sharpens it, workers build it, he checks on the live app. No preview round for him. PC screen sizes only.

## 4. Merged in this session

- PR 221 S4E: the guest door on Cloudflare. Cloudflare's own request logs are turned off so a share link's address is never kept there.
- PR 222 S4D: the "Paylaş" dialog (make a share link and a six-digit code, extend by 5 days).
- PR 223: two tests that failed by chance made steady.

## 5. Open pull requests: exact state

| PR | Branch | What | State | Next |
|---|---|---|---|---|
| 224 | `t/T6A-calls` | Pause and resume a worker, archive a Brain (the three API calls) | Reviewed (`reviews/T6A-review.md`), fixed, green | Merge first |
| 227 | `t/T6B-loop` | The loop skips an archived Brain's tasks and notes a paused worker | Reviewed (`T6B-review.md`), fixed, green | Merge after 224. Both edit lists in `services/access/vitest.config.ts`: if git shows a conflict there, keep both sides' lines |
| 228 | `t/C13-contracts` | Contract wording and zod shapes (room rule, SL1b, the site question, share links, W6's needs) | Reviewed (`C13a-review.md`), fixed, **red** | See step 2 |
| 229 | `t/C13b-contracts-db` | Migrations 0028 to 0031 (cheaper claim triggers, the fetcher wakes a waiting research round, lock audit, guests read only facts their frozen edition cites, `share_expires_at()`) | Reviewed (`C13b-review.md`), fixed, **red**, and its new 0031 was written in the fix round and never reviewed | See step 2 |
| 233 | `t/G7A-work-image` | The worker loop's container image | Green, not reviewed | See step 3 |
| 231 | `t/G7B-work-host` | The Worker `hq-work`: container, timer, Durable Object, file gate to R2 | Green, not reviewed | See step 3 |
| 232 | `t/G7C-work-doors` | The loop stores files through the gate and keeps the container awake while a task runs | Green, not reviewed | See step 3 |

The list of contract changes and their sources: `hq-build/contracts-c13-list.md`. Rulings files of this session: `reviews/S4-batch2-rulings.md`, `T6-T3-plan-rulings.md`, `T6-batch1-rulings.md`, `C13-G7-rulings.md`.

## 6. What is left, in order (only after esad's go)

### Step 1. Merge 224, then 227
Check each is still green and `mergeable_state` is `clean`, then merge. Watch main's check after.

### Step 2. Get the contract PRs green, review 0031, merge
Two tests are red on the latest runs (job logs of 8 Dec, 10:44 and 10:58 UTC):
- `services/access/test/db/meaning-index.test.ts` > "6. the settings last for the transaction only" (`expected false to be true`; the setting `hnsw.iterative_scan` was found on a pooled connection). It failed on PR 228 too, which changes only docs and shapes, so it is most likely a chance failure already on main. Do not skip or loosen it. Have a fixer find the root cause (which earlier test leaves that setting on a shared pooled connection, or a missing `SET LOCAL`), fix it on its own small branch from main, merge, then merge main into 228 and 229.
- `services/access/test/db/file-level.test.ts` > "a file of 20,000 passages and 5,000 facts goes to level 2 in one piece of work" on 229: 10,267 ms against a 10,000 ms limit. 0028's trigger now plans each call (it was 19.8 s before the fix), but it is still at the edge on GitHub. Do not raise the limit. A fixer measures where the time goes on GitHub's run (the trigger, or the test's own setup) and makes the write itself faster.
- Then one fresh reviewer reads only migration 0031 and its probes p487 to p489 (guests see only facts their frozen room edition cites; links without a report read no facts; the probe and test setups it changed). Fix what it finds.
- Merge 228 first, then 229 (229 may need main merged in).
- When they are merged, tell esad two things the PR bodies hold: the share card was thin by design (level 3 facts may not stand in shared card parts) and SL1b is the way out; a failed page read no longer holds a round 90 seconds.

### Step 3. The worker loop in production (G7)
This is the most important item: without it, research, the Reader, the Checker and reports never run on the live HQ. Brief `hq-build/briefs/G7.md`.
- Review 233, 231 and 232 (three fresh reviewers at once, `reviewer-common-2.md`, brief G7.md). Look hard at: no secret in the image or a log; the file gate (unproven on Cloudflare); the stop signal and the loop's 30 s grace; that the timer runs only in working hours as the brief picks. Rule, fix, merge in the order 233, 231, 232.
- Then build G7D (deploy steps in `deploy.yml`, `scripts/lib/deploy.ts` and `docs/deploy.md`, including the optional `HQ_SERPER_KEY` secret for web search) and then G7E (a press in the HQ wakes the loop). Same cycle.
- After G7D merges, esad must add GitHub secrets and redeploy. Write him the exact steps in plain words from `docs/deploy.md`.
- Follow-up named in the brief (question 6): on the Worker, a question in Ask answers 503 even with the loop up. Make a small task for it after G7E.
- Not proven until it runs on Cloudflare: the file gate through the outbound intercept. If it fails, the brief's fallback is an R2 key for the loop (two more secrets for esad).

### Step 4. Pause and archive screens (T6C, T6D): ask first
Brief `hq-build/briefs/T6.md`, lanes C and D (and the note on T2 for the team window). **Before building**, ask esad one question: build these two now as briefed, or hold all screen work until the screen plan from his feedback page is made? His feedback page suggests freezing new screen features until the frame and parts are redone; he has not ruled on that. Recommend holding.

### Step 5. Sunum (S2, S3)
He ruled it can be built. There is no brief yet. Have an Opus planner write `briefs/S2.md` (the deck worker) and `briefs/S3.md` (its outputs) from `plan.md`, `board.md`, `final-plan-dec06.md`, `briefs/S1.md` (the deck kit, already merged) and the approved deck standard (project memory "presentation standard approved 5 Dec"). Any screen part of it falls under the same question as step 4.

### Step 6. Code the new contracts allow (after step 2)
SL1b (a person sees and lowers a file's level; brief `briefs/SL1.md`), W6C (the room edition and who marks facts for the room; `briefs/W6.md`), the share-link list and revoke (S4's contract need 1; today the chip forgets a link after a reload), the Bekleyen item "Bu site bu şirketin mi?" (`briefs/R4.md`). Write short briefs from the contract text, then the usual cycle.

### Step 7. Contract needs not yet shown to esad
At the foot of `briefs/T6.md`: a read of who is paused, follow-ups of a paused worker kept, an archived Brain's Bekleyen items, unarchive. Also from C13: the two tally keys that need a recount of every Brain, and `report_level` counting a label thing. Show these to esad as one short list and ask for one yes before writing them.

### Later (not for this build thread unless he says so)
SW5b leftovers and every screen point of his feedback page (the manager thread plans those with him); W7 grading after his gold sets; P1; research v2 and the chat front door (both wait on his feedback review, his ruling R6).

## 7. Things to know

- The rate limit for share links as planned (30 calls a minute, then a 10-minute block) needs Cloudflare's Pro plan. `docs/deploy.md` gives esad the choice; he has not answered.
- esad's two Cloudflare dashboard steps for share links (an Access bypass for `/p/*`, `/api/p/*`, `/assets/*`, `/favicon.svg`, and the rate rule) are in `docs/deploy.md`. Share links do not work for a prospect until the bypass is set.
- Still waiting on esad from earlier hand-overs: delete branch `claude/project-thread-5inwuq`; "allow the removed-file change"; gold sets for grading.
- Worktrees from this session are under `/home/user/wt/` (container-local, lost with the container). Branches are all pushed.
- The worker process of this session restarted once; agents died but commits and PRs survived. After a restart, look at branches and PRs before re-launching anything.

## 8. Your first message to esad

One short message: you have hand-over 15; nothing has moved since he said stop; the first three steps (merge pause and archive, get the contracts green and merged, review and deploy the worker loop); and the one question of step 4. Then wait for his go.
