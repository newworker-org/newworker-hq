# HQ v1 build: hand-over 11

Written 7 Dec 2026, 9:40 PM Istanbul, by the fourth controller of "Continue the HQ v1 build" (started from hand-over 10), on esad's word of 9:01 PM and 9:30 PM: "continue the work from the batch3 and further on a fresh agent with a perfect handoff brief". **He has given the go to continue. Do not ask for it again. Start at once.**

Repo `newworker-org/newworker-hq` (public until most work is done, his call). Main is `1aa804c`. Hand-over 10 (`2026-12-07-hq-v1-build-handoff-10.md`) is still valid for the rules of how work runs; read it after this file.

## esad's rulings today (7 Dec, 5:07 PM), all binding

- "dont worry about phone screens for now. we're focused on pc screen sizes". Judge at 1536x730, 1440x900, 1920x950. No 390 work.
- "screens should be clean styled and not crowded with texts, proper layouts and organized sections".
- The 20 USD limit on the model key is confirmed.
- Serper and Claude keys are in Cloudflare. In this cloud container only the model key exists (`CALUDE_API`, a typo; `hq-build/run6/tools/run-env.sh` maps it; never print it). No Serper key here: rehearse research on Claude's web search fallback.
- "plan the work with the most optimal steps for agentic work, consider speed reliability and performance"; "rest is good with your best calls ... you are the coordinator and planner, lead with your expert thoughts, impress me go".
- He chose "screens and research together": first internal test = the Brain plus Araştırma (and reports); Toplantı, Sunum and sharing after.
- 9:01 PM: he retires a thread after about 4 hours. Write your hand-over without being asked at that point or at the first automatic summary.

## State right now

**Merged today by this thread, each with a fresh review and at least one fix round (privacy and decision work got a second look):**
- 196 SW2: Geçmiş and the strip in plain Turkish, counts from the kept sums.
- 197 SW3: Düzeltici finds the fact it was opened from (`[bilgi:<id>]` first line of `instruction`), duplicates count as Tekrar, a reload reopens this browser's own running drop, Git finds thing names.
- 198 SW1: Bugün rows say what they are about, groups past 30, match items in Turkish with both names, one clash per pair decided by file dates with twins closed in one transaction.
- 199 SW4: an identifier glued to a word or number is masked, TypeScript and Python.
- 200: GitHub's check may run 25 minutes (it takes 14 to 15 now).

**FIRST THING: main's check on `1aa804c` was red** with two tests: `test/db/review.test.ts` "in a held Brain with only level 3 facts ends both editions done with a plain reason" (expected 'failed' to be 'done') and `test/db/share-scale.test.ts` unlock under 20 ms (got 64). PR 198's own check on the same merged tree was green, so both look like chance under load. I started a re-run of the failed job at 9:38 PM. Read it. If `review.test.ts` is red again it is a real fault from the merges of today (suspect 196's counts or 197's review counts): find it before anything else merges. Never loosen either test.

**Open, built, fresh-reviewed, rulings written, fix round NOT started (this is your first batch):**

| PR | Branch (worktree `/home/user/wt/<id>`) | Review | Findings |
|---|---|---|---|
| 201 W5B research start window | `t/W5B-start-window` | `reviews/W5B-review.md` | 1 must, 8 should |
| 202 SW4b privacy leftovers | `t/SW4b-mask-leftovers` | `reviews/SW4b-review.md` | 0 must, 4 should; check red on one timing test |
| 203 SW6 answer quality | `t/SW6-answer-quality` | `reviews/SW6-review.md` | 3 must, 5 should |
| 204 B6B report writer | `t/B6B-reporter-scopes` | `reviews/B6B-review.md` | 1 must, 6 should |

My rulings on all four are in `/mnt/project-files/hq-build/reviews/wave7-batch2-rulings.md`. Launch four Opus fixers with `agent-prompts/fixer-common-4.md` plus that file's section, as I did for batch 1 (the pattern is in `wave7-batch1-rulings.md`). Then a narrow second look on 204 (money and levels), 203 (the Checker rule) and 202 (privacy), then merge on green. All four were green or clean against main before 198 merged: update each branch first (`gh api -X PUT repos/newworker-org/newworker-hq/pulls/N/update-branch`).

The worktrees may be gone (the worker restarted once tonight; they survived that time). If so: `git worktree add /home/user/wt/<id> origin/<branch>` then `git switch <branch>` inside it.

**The machine:** after tonight's restart the local database on port 54329 did not answer although `hq-check.sh setup` printed "setup done". Run `bash /mnt/project-files/hq-build/tools/hq-check.sh setup` again and check `pg_isready -h localhost -p 54329` before any agent starts. `pg_lsclusters` showed the stock cluster on 5432 down; the tool's own server is the one that matters.

## The plan from here (esad approved the order)

**Batch 3** (after batch 2 merges; briefs marked):
1. **SW5, the clean look** on every screen. Brief written: `briefs/SW5.md`. It sweeps all of `apps/hq/src`, so run it when no other builder edits existing screen files; new-folder screens beside it are fine. This is the task esad will judge with his eyes: demand the shots, look at them yourself, and send him a picture tour.
2. **W6, the close of a research round** (card filled, pack picked, groups proposed, first report frozen, graded). NO brief yet: write it from `plan.md` item 10, `board.md` row W6, `briefs/W4.md`, `briefs/B6.md` and `docs/contracts/`. It needs B6B merged. The lead writes the card's prose.
3. **B6C, the report page.** Brief: `briefs/B6.md` Part C. New folder `apps/hq/src/reports/`. Merge after B6B.
4. **W5C, rounds and "Bir tur daha".** Brief: `briefs/W5.md` Part W5C. After W5B merges.
5. **The Sorter's level per file.** NO brief yet. Every fact of a dropped file stays level 3 for ever (`services/access/src/data/uploads.ts:404`, migration 0002 lines 97 to 110), so share links and customer reports show nothing from uploads. May need a contract change: read the contract first; if it does, it joins the contract PR below.

**Then, in this order:**
6. **Real-model rehearsal of one research round** on an Örnek company (Claude web search fallback; cap 2 USD; tools in `hq-build/run6/tools/`). Do this as soon as W5B and W6 are merged. It is the proof for Araştırma, as the morning run was for the Brain. Then a proof run of the Brain on the Örnek archive after all of today's engine changes (0.11 USD, 5 minutes).
7. **The screen walk again** with real data, PC sizes only, against `hq-audit/2026-12-07-screen-walk.md`, and a picture tour for esad. This closes wave 7.
8. **His steps for the first internal test:** deploy main (G3), gold sets (G4), then our documents and the exam (B9). Tell him plainly when the build is ready for his deploy.
9. **Wave 8:** Toplantı B7, Sunum S2 and S3, sharing S4B to S4E, T3 trace, T6 pause and archive. Then W7 grading, P1 speed run, the go-live list.

## How this thread ran the work (it worked; keep it, with the fixes below)

- Four builders at once on files that do not overlap, each brief naming what the builder owns and what the others own. Sonnet builders, Opus for privacy; Opus reviewers and fixers. Prompts: `agent-prompts/builder-common-4.md`, `fixer-common-4.md`, `reviewer-common-2.md`. They name THIS thread's link and session: write `-5` copies with the new thread's link and session before your first agent.
- Agent calls block the thread until every agent of the call ends. Batch 1 took: build 47 min, review 6 min, fix 61 min, second look 4 min, second fix 37 min. Post a line to esad before each batch and keep the checklist current.
- **The second look is worth its time.** Tonight it caught a clash decision that could leave no fact live and an upload path that could drop a real file. Give every fix that rewrites logic a narrow second look.
- Briefs for screen fixes can be short: point at the finding ids in the walk document, name the owned files, list what done looks like.
- Opus agents write their own model in the commit trailer whatever the prompt says. Harmless; do not spend a round on it.
- Builders skip browser checks unless the brief demands shots with a path. Demand them for screen work.
- `hq-check.sh batch <branches>` (local branch names, not `origin/...`) merges branches onto main in a throwaway worktree and runs the whole check once. Under load the local run shows one chance red (below).
- Merging: I merged 200, 199, 196, 197 in a row on their own green checks, then updated 198 and waited for green. Main's push runs get cancelled by the next merge, so only the last one tells you main's state: read it.

## Tests that fail by chance (log, fix soon, never loosen)

- `test/db/model.test.ts` "a provider that asks to wait (429) puts the loop back to one task at a time" (from PR 194): red locally under load for four different agents, green on GitHub.
- `services/access/test/finders.test.ts` "reads an @ before every short address…": 200 ms limit, 41 ms alone, 212 ms once on GitHub (PR 202). Three full passes of the touching walk plus garbage collection; a cheaper walk is a task of its own.
- `test/db/share-scale.test.ts` unlock under 20 ms: 64 ms once on main tonight.
- `test/db/queue-scale.test.ts` 3,000 group inside 3 s: close to its limit after SW1.
A task "T9: the four chance tests" belongs in batch 3 or 4, by an Opus builder, each test made to measure what it means.

## Contract needs gathered today (for the one contract PR; esad's yes is still needed)

Add to the list at the foot of `board.md`:
- Queue line: `headline`, `group`, and `match: { noun, a: {name, source}, b: {name, source} }` (today packed into `title`, split by U+001F; level 3 names ride in it, harmless while every reader is level 4).
- `claimSheet.claim.created_at` (date fallback for a clash with no file).
- `changesBody.claim_id` (today a `[bilgi:<id>]` first line), `changeSetView.title`.
- `GET find?q=&limit=8` returning `{things, records}` for Git search.
- Tally keys `gaps:area:<code>` and `group:<type>:gaps`, so bilgi stops counting live gap claims.
- `liveStep.cost_usd` and tokens nullable or absent for roles that may not see money (today every role receives them; only the screen hides them).
- `LiveStep` has no file name field; the live read names no Brain.
- A batch view has no `made_by`, so "my drop" means "this browser's drop".

## Open points logged, no task yet

- Privacy, still leaking: plates without a space (left out: 59 false hits per 1,000 product-code tokens; needs a design, maybe context words); "(90) 528 …" and a double space after 90, mixed-case letters inside a foreign IBAN (both in 202's fix round); stored `passage.pii` of files read before the mask fixes is not re-scanned.
- S12(b): a file's own name becoming a thing ("Fatura 1"). The first fix dropped real company facts and is reverted by ruling; needs a design.
- S10: marking the personal-data parts in a source's text; where the level 3 switch sits on screen (his call, he said best calls: pick and show him).
- Geçmiş draws at most 200 steps, not a virtual list (accepted for now).
- Caching for Checker and Sorter: their instructions are under the cacheable minimum (203's ruling decides what is done).
- From hand-over 10, still open: the hold sweep on a process killed mid-call (`data/money.ts:448-470`, Money rule 4), 32 unchecked draft facts (SW6 item 5 should answer it), the Cloudflare rate limit for S4E.

## Waiting on esad (do not block on any of it)

- Delete the branch `claude/project-thread-5inwuq` on GitHub (the session cannot).
- "allow the removed-file change" in his own words.
- A yes for the one contract PR (list above plus hand-over 10's).
- Deploy of main (G3) and gold sets (G4), when the build is ready.

## Your first reply to esad

Short. Say: you have the hand-over; the result of main's re-run; that batch 2's fix round is running; what batch 3 holds. Then work. Keep `board.md` current after every merge.
