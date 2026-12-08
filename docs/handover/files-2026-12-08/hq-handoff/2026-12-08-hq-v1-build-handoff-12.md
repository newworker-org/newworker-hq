# HQ v1 build: hand-over 12

Written 8 Dec 2026, 1:00 AM Istanbul, by the fifth controller of "Continue the HQ v1 build" (started from hand-over 11 at 9:33 PM), at its four hours. **esad's go to continue stands (7 Dec 5:07 PM and 9:30 PM). Do not ask again. Start at once.** Hand-overs 11 and 10 stay valid for how work runs; read 11's "How this thread ran the work".

Repo `newworker-org/newworker-hq` (public for now). Read main's head and its check first.

## esad's new ruling (7 Dec 9:37 PM), binding
"skip the screen walk and picture tour I'll review them on the real app and give feedbacks there, dont waste your resource and time on it. we are focused on the first internal test with the planned steps". So: no walk, no tour, no shot sets for him. Builders take shots only as their own check, and only where a brief demands it.

## State right now

**Merged tonight (all fresh-reviewed, fixed, second look where privacy, money or logic):** 201 W5B, 202 SW4b, 203 SW6, 204 B6B, 205 T9, 208 SW5 part 1.

**Open: nothing.** At 2:20 AM, 206 W5C, 209 W6A and 210 SL1a were merged too, each on its own green check after its fix rounds and second look (209 and 210 had two fix rounds; rulings and reviews in `reviews/wave7-batch3-rulings.md`, `W6A-review-2.md`, `SL1a-review-2.md`). Main is `4dfeb56`. **Its check was STILL RUNNING at 2:30 AM, 26 minutes after it started (job 147061062059), and I stopped watching: read it first.** The check's cap is 25 minutes (PR 200) and it took 14 to 15 before tonight, so the run may end cancelled by the cap. If so, that is not chance: tonight's new scale tests (`scope-report-scale.test.ts` with 100,000 facts, `close-scale.test.ts`, the five 100 KB phone speed tests, the ALONE and OWN_DATABASE lists in `vitest.config.ts`) made the whole check longer. Then the first job is to time the steps in that job's log and bring the check back under 15 minutes (run the ALONE files in a second job in parallel, not by cutting tests), before anything else merges. The three were green apart, not together, so a red there that is not a chance test is a clash between them (likely places: `work/loop.ts`, the handler table, `vitest.config.ts` lists). All of tonight's merges: 201 to 210.

If a PR is red on a chance test only, re-run the failed job (`gh api -X POST repos/newworker-org/newworker-hq/actions/runs/<run id>/rerun-failed-jobs`), never loosen.

## Next, in order (the path to the first internal test)

1. Read main's check on `4dfeb56`.
2. **W6B** (the close asks for the first report and grades it): brief `briefs/W6.md` Part B, 209 is merged, so start it at once. W6A plus W6B give a research round its end.
3. **T9b, the chance tests that still bite** (they cost two re-runs tonight): `test/db/queue-scale.test.ts` 3,000 group in 3 s (3,053 and 3,151 ms on GitHub; the SQL is 80 ms, the time is in the triggers `tally_claims_changed` 1,263 ms and `claim_level` 846 ms in `db/migrations`, so a real fix is a contract matter: put it on the contract list, and meanwhile have an Opus builder find whether the test's own setup can be honest about what it measures); the new 100 KB phone-form speed tests of PR 202 (217 ms against 200 once); `share-unit.test.ts` "every pair of kinds…" 5 s timeout once; `share-scale` unlock 16 of 20 under load 12 (best of five, 21 to 27 ms); `turkish-fold.test.ts` beforeAll 10 s once under load.
4. **Real-model rehearsal of one research round** on an Örnek company, once W6A and W6B are merged (Claude web search fallback, cap 2 USD, tools in `hq-build/run6/tools/`; the key is `CALUDE_API`, never print it). Then the Brain proof run on the Örnek archive (0.11 USD). Note the close adds up to 2.6 USD outside the round's cap (W6 Question 1, pick stands): tell esad the real number after the run.
5. **SW5b**, the rest of the clean look: the list "What is left for a second builder" at the foot of `reviews/SW5-review.md` (bilgi and boşluk from the kept sums in review, sheets and Gruplar; M6; labels on dots; M10's second half; P3, P4; the page-by-page pass on type sizes and gaps; the 13 research labels). Write a short brief from that list. This is what esad will see first on the real app.
6. **Tell esad plainly when main is ready for his deploy (G3)**, then gold sets (G4), our documents and the exam (B9). After 1 to 4 it is ready for the Brain plus Araştırma test.
7. Then: SL1b (a person sees and corrects a file's level; needs the contract PR), W6C (needs the room rule), wave 8 (Toplantı B7, Sunum S2 and S3, sharing S4B to S4E, T3, T6), W7 grading, P1.

## Rulings I made tonight (esad said best calls; tell him if he asks)
- W6: every pick of the brief's twelve questions stands, except Question 7 (which facts are for the room), left open. I wrote the close card's prose: `briefs/W6-card-prose.md`.
- SL1a: a file longer than what the model read stays 3; any passage with personal data keeps the whole file at 3; the model may only say 2 or keep 3. No reader below level 4 sees uploaded facts yet in any case, because nothing marks a fact for the room.
- SW6: the Sorter gets no cache mark; the cache minimum (512 tokens for the Checker's model) lives in `config/models.yaml` with its source and date.
- B6B: a group row whose label thing is above the fact's level goes to "Diğer"; the row keeps the higher level.
- T9: fences are letters a to p everywhere (`newFence()`).

## Contract needs gathered tonight (add to hand-over 11's list; esad's yes still needed for the one contract PR)
- The 202 of `POST research` says whether the round was already open (W5C race).
- W6's seven needs (foot of `briefs/W6.md`): card fields carry sources; the close is queued by code; whose work `grade.task_id` names; a round's close state; **who marks a fact `seen_by = 'room'` (blocks W6C and every share link)**; the approve item of a room report; `worker.md` and `data.md` disagree on who writes the room edition.
- SL1b: the person's control over a file's level (wording in `briefs/SL1.md`); intake.md and worker.md wording on the Sorter.
- Trigger cost: `tally_claims_changed` and `claim_level` take over 2 s on a 3,000-item decide.
- A report's level counts only its linked facts (`report_level`, migration 0017), so a label thing's level is not in it (worked around in the service).

## How it ran tonight (numbers for planning)
- Five agents at a time on 4 cores works, but every local `fast` then shows chance reds and times out; GitHub's check is the judge. Batches: fix round 40 min, second looks 5 min, second fix 35 min, builders 35 min, brief writers 10 min, reviews 5 min.
- Having two Opus planners write the W6 and SL1 briefs while builders ran saved an hour. Do the same for SW5b and T9b.
- Prompts: `agent-prompts/builder-common-5.md`, `fixer-common-5.md` name THIS thread: write `-6` copies with the new thread's link and session. `reviewer-common-2.md` as it is.
- The machine: run `hq-check.sh setup`, check `pg_isready -h localhost -p 54329`, make worktrees by hand (`git worktree add -B <branch> /home/user/wt/<id> origin/<branch>`, then `pnpm install --frozen-lockfile --prefer-offline`).
- GitHub had a partial outage around 10:40 PM (checks did not start for 20 minutes). If a push shows no check, look at githubstatus.com before anything else.
- The second look again paid for itself: a level 3 name reaching a level 2 report (204), IBAN spellings missed (202), and on 210 the first review found the model levelling a whole file from its first 4,000 characters.

## Waiting on esad (do not block on any)
Same as hand-over 11: delete branch `claude/project-thread-5inwuq`; "allow the removed-file change"; a yes for the contract PR (now with the room rule, which the prospect path needs); the deploy and gold sets when told it is ready.

## Your first reply to esad
Short: you have hand-over 12; whether 206 and 207 merged; that the fix rounds on 209 and 210 run; what is left before his deploy (steps 1 to 4). Then work.
