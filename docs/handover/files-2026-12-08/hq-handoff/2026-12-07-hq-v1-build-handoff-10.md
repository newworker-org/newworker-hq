# HQ v1 build: hand-over 10

Written 7 Dec 2026, 5:00 PM Istanbul, by the controller of the thread "Continue the HQ v1 build" (the third one, started from hand-over 9), on esad's word of 4:54 PM: write the hand-over, a fresh agent continues.

Repo: `newworker-org/newworker-hq` (public for now, his call). Main is `f220669`. No open pull requests. GitHub's check on `f220669` was still running when this was written (the two commits before it are green): confirm it first.

## Your first reply to esad (his instruction, 7 Dec 4:54 PM)

He wants you to **run him through the plan**, then wait for his go. In this order:
1. The rest of the plan and the work, with your best suggestions on how to execute it.
2. What is left from the initial plan to be ready for the internal test, **with the agent teams** (he said "etc.": cover screens, engine, teams, deploy).
3. What will be live for the test: say plainly, team by team and screen by screen, what he will be able to do and what he will not.
Then WAIT for his go. Start no build, merge or agent before it.

He skims. Lead with the answer. Short sentences, plain words, no jargon, no arrows, no dashes as punctuation. A table helps for "live or not". Do not pad.

## What to read first

- This file. Then the foot of `/mnt/project-files/hq-build/board.md`: "Wave 6, first real model run" and "Clean-up after the first run" hold every result, ruling and follow-up of this thread.
- `/mnt/project-files/hq-audit/2026-12-07-screen-walk.md` (the screen walk, with 101 pictures in `/mnt/project-files/hq-build/shots/walk-dec07/`).
- `/mnt/project-files/hq-build/plan.md` (v1 scope, lanes, gates) and the task table at the top of `board.md`. **The table's State column is stale** (for example B2b, B4, B8, B10, S4A, W5A, B6A are done or partly done). Your first job, before you answer him, is to make that table true: have one agent check each row against the merged PRs and the code, and correct the table. His question 2 cannot be answered honestly without it.
- `hq-handoff/2026-12-07-hq-v1-build-handoff-9.md` for the rules of how the work runs (still valid) and hand-over 8 for older rulings.
- Project memory: `newworker-hq-v1-wave6-dec07`, `esad-working-preferences`.
- The repo's `CLAUDE.md` and `docs/contracts/`.

## What this thread did (7 Dec, 10:15 AM to 5:00 PM)

- **First real model run.** The key is in the cloud environment as `CALUDE_API` (a typo; `hq-build/run6/tools/run-env.sh` maps it to `HQ_MODEL_KEY` in the shell only; never print it). On the Örnek archive (44 files): read, check, sort, ask and Düzeltici all worked. 0.14 USD.
- **Merged, each read by a fresh reviewer, on GitHub green:** 187 (failed Reader work is never "done"), 189 W5A, 190 B6A, 191 S4A guest door, 192 R3 (upload summary written for level 3 facts), 193 H1d (mask catches identifiers that touch, TypeScript and Python), 194 (the loop runs `HQ_WORK_SLOTS` tasks at once, default 3), 195 (two tests that failed by chance). PRs 125 and 126 closed.
- **Proof run after the fixes** (same archive, merged main): first fact of a 10-page PDF in 50 s (was 141; target 60), all at rest in 2.5 min, the summary is written, no failed call, 0.11 USD. Numbers in `hq-build/run6/first-run/`.
- **Screen walk with real data:** 4 blockers, 13 serious, 14 minor, 6 polish. Verdict: not ready for his test; about a day of fixes on the blockers and serious items.

Nothing is running. No unpushed work exists. Worktrees under `/home/user/wt/` and tools under `/home/user/run6-tools/` do not last; the tools are also in `/mnt/project-files/hq-build/run6/tools/` (run-env.sh, run2-env.sh, rehearse-env.sh, upload.py, measure.sh, start.sh, stop.sh). A fresh machine needs `bash /mnt/project-files/hq-build/tools/hq-check.sh setup` first (about 5 minutes).

## Proposed to esad and NOT yet approved

The **screen wave**, four lanes that do not touch each other, each a builder, a fresh reviewer and a fix round, then the screen walk again as the test of the wave, with a picture tour for him:
1. Bugün and Bekleyen: group items that read the same (about 40 of 66 rows read "Riskli alan: İnsanlar"), name what each item is about, the English "Diğer" items in Turkish with the two companies named (walk B1, B2, S2, S13).
2. Words and numbers: Geçmiş and the foot strip in plain Turkish with no raw ids and no six-digit dollar costs (B3), the English reason on a drop's review (B4), one count of bilgi and boşluk on every screen (S3), then one wording pass over all screen text.
3. Flows that break: the Düzeltici opened from a fact's sheet finds that fact (S1), duplicates are "Tekrar" (S4, S5), a reload during an upload keeps the live view (S6), clash cards on a phone (S7), Git search finds things (S8), the privacy line and the level 3 switch on screen (S10; where the switch sits is his call), follow-up questions drifting to another company (S11), junk facts (S12).
4. Privacy: one identifier glued to an ordinary word or number still leaks in the mask and in `personal.py` ("Tel0528…", an IBAN followed by an amount, a phone and an extension); an e-mail followed by "-". Rated high. Must be done before real documents go to a model. Both languages together, parity fixture, speed tests (the first build of H1d was 58 s for 100 KB: demand a linear walk).
Minor and polish items in a second, smaller round after his first look.

He asked the last question "Start the screen wave with those four lanes?" and answered instead with the request for this hand-over. So it is still open: put it in your plan.

## What is left for the internal test (my reading; check it against the corrected table)

- **Screens:** the screen wave above.
- **Beyin ekibi** (Reader, Checker, Sorter, Matcher, Reporter, Answerer, Düzeltici): runs end to end with a real model as of today.
- **Araştırma:** fetcher, searcher and research rounds are merged (W2, W3, W4), one round at a time (W5A). Left: W5B and W5C (start window, "Bir tur daha"), W6 (close of a round), W7 (grading on three companies). No research round has run with a real model or real web search yet. A real-model rehearsal of one round is the first thing to do there, as today's run did for the Brain.
- **Toplantı:** B7 not built (Debriefer card, paste or upload, one approval).
- **Sunum:** the kit is merged (S1). The deck worker (S2) and outputs (S3) are not built.
- **Reports:** reads are merged (B6A). The report writer (B6B, large; the lead writes the reporter card's prose) and the report page (B6C) are not built.
- **Sharing:** the guest door is merged (S4A) but not open to the internet. S4B to S4E left; two Cloudflare steps are esad's.
- **Workbench:** T3 task trace, T6 pause and archive are in wave 8; T2, T4, T5 are after go-live (his ruling).
- **Our own documents (B9) and the exam gate:** not done. Needs the deploy or a local run with his documents, and the repo private first.
- **Deploy (G3) and gold sets (G4):** his steps, not done. Nothing is live.
- **A blocker for anything shown to a prospect:** every fact of a dropped file stays privacy level 3 for ever, because the Sorter's call on a file is not built (`services/access/src/data/uploads.ts:404`, migration 0002 lines 97 to 110). Share links and customer reports can show nothing from uploads until it is. First task of the prospect path. May need a contract look.

My suggestion to weigh: the internal test can start with **the Brain alone** (upload, review, Bekleyen, Ask, Düzeltici, Map) right after the screen wave and the deploy, and the teams join as each passes a real-model rehearsal: Araştırma next (most is built), then reports, Toplantı, Sunum. Tell him plainly that Toplantı and Sunum will not be live in the first test unless he wants to wait for them.

## Waiting on esad

- A go for the screen wave (above).
- Delete the branch `claude/project-thread-5inwuq` (PR 126, names real customers). The session cannot delete branches (the proxy refuses). A bundle of it is in `hq-build/bundles/pr126-handover-pack.bundle`. Its commits stay readable while the repo is public; only making the repo private hides them.
- Confirm the 20 USD limit on the model key at the provider's console (asked twice, not answered).
- "allow the removed-file change" in his own words (still not given; never work around it).
- A yes for one contract PR that gathers the contract needs. The list is at the foot of `board.md` (wave 5) plus: the text of Money rule 4's third case (he said YES on 7 Dec 11:44 AM that a call that never connected costs 0; only the text change is left), and `not_judged` as a step verb.
- Deploy of main (G3), gold sets (G4), where the level 3 switch sits on screen, making the repo private before real documents.

## Follow-ups logged, no task yet

All are at the foot of `board.md` under "Clean-up after the first run". The ones that matter most: the glued-identifier privacy gap (lane 4 above); stored `passage.pii` of files read before H1d is not re-scanned; on main a process killed in the middle of a model call lets the hold sweep set that hold to 0 (`services/access/src/data/money.ts:448-470`), against Money rule 4; Checker and Sorter calls read 0 cached tokens; 32 live facts stay unchecked drafts; a Cloudflare rate limit on `/api/p/*` for S4E.

## How the work runs (keep this; details in hand-over 9)

- The controller coordinates only. Builders are Sonnet agents; reviewers, privacy and money builders and fixers are Opus. Each task: brief in `hq-build/briefs/`, builder in its own worktree on `t/<id>-<name>`, a fresh reviewer who sees only the brief and the diff, the controller rules the findings, a fixer, a second look for privacy, money or large fixes, merge on GitHub green. Nothing merges red, no test is loosened.
- Common prompts: `hq-build/agent-prompts/builder-common-3.md`, `fixer-common-3.md`, `reviewer-common-2.md`. The `-3` files name this thread's link and session in the PR lines and the commit trailer: write `-4` versions with the new thread's own link and session before the first agent. Two agents today used a trailer from their own system reminder instead; say in the prompt which one wins.
- Reviews go in `hq-build/reviews/`. Today's: R2-review-4, W5A-review-2, B6A-review-2, S4A-review-2, R3-review, H1d-review and -2, L1-review, -2 and -3.
- Task id clash to avoid: PR 194 was called "L1" here (loop pace). The plan's L1 to L3 are the launch tasks. Use another id for loop work.
- Lessons of today:
  - Agent calls block the thread. One privacy builder took 90 minutes and esad waited. Post a short note to him before every batch, keep batches near 30 minutes, give each agent a time limit, and tell it to push early.
  - After several merges in a row, each remaining branch is behind: update it (`gh api -X PUT repos/newworker-org/newworker-hq/pulls/N/update-branch`), wait for green, then merge. A conflict needs a merge of main in the worktree.
  - A fix that rewrites an algorithm gets a second look. Today the second looks caught a 58-second mask and a billed call that cost 0.
  - The worker restarted once mid-work; worktrees survived that time. Check open PRs and `/home/user/wt/*` after any restart.
  - A real run on the Örnek archive costs about 0.11 USD and takes 5 minutes with the tools: use it as the proof after any engine change.
- GitHub: `gh api` REST only. Merge with `gh api -X PUT repos/newworker-org/newworker-hq/pulls/N/merge -f merge_method=merge`. Review requests to Sousheyyy fail (he is the author); set him as assignee.
- Contract files change only through a contract PR with his written yes. The repo is public: no real company or person names anywhere.

## Standing rule on hand-overs (esad, 7 Dec)

Write your own hand-over without being asked. What this thread proposed to him (he did not object): at the first automatic summary of the thread at the latest, normally after one wave or about 5 hours, whichever comes first. Keep `board.md` current after every merge and ruling so the brief is a short job. Save the brief to `/mnt/project-files/hq-handoff/`, tell him and the coordinator its path, and stop.
