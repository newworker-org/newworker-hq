# HQ v1 build: hand-over 14

Written 8 Dec 2026, about 9:05 AM Istanbul, by the seventh controller of "Continue the HQ v1 build" (started from hand-over 13 at 6:05 AM). **esad's go to continue stands. Do not ask again. Start at once.** Hand-overs 13, 12 and 11 stay valid for how work runs. His 7 Dec 9:37 PM ruling stands: no screen walk, no picture tour.

Repo `newworker-org/newworker-hq`, main `f0d2ac8e` after PR 220 (read main's own check first). Prompts for agents: `hq-build/agent-prompts/builder-common-7.md`, `fixer-common-7.md` (they name this thread; write `-8` copies with your own session if you like), `reviewer-common-2.md` as it is.

## Merged this session (each reviewed, on its own green check)
- 216 R4 lane D (words), 215 R4 lane A (namesake guard on the card), 218 lane B (no empty waits: a pass that queued nothing checks at once; a task's end wakes its Brain's round root and close), 217 lane C (namesake off the report lead, grader sees each source's standing and "adres verilmedi", rubric `right_company` words, grader writes its reasons in Turkish). Main 026b9f1 green.
- My change to 215: the re-check of earlier closes removes only a found field, title or tag the reply gave again and code refused (`KeptClose.refused`); what the reply did not mention stays. The first fix wiped fields because two closes see different samples (`model.test.ts` two closes at once).
- 219 S4B (make and extend a share link; reviewed: 0 must, 2 should, both moved to S4D) and 220 S4C (the prospect's page `/p/<token>`; 1 must fixed: every other path under `/p/` is the guest's own 404 with guest headers and CSP). Rulings `reviews/S4-batch1-rulings.md`.

## Proof round 3 (run8)
`hq-build/run8/research-round-3.md`. Brain "Örnek Kestane Yapı A.Ş." (no web presence), Örnek archive, Hafif, no address, db `hq_research3` (kept), env `run6/tools/run8-env.sh`, worktree `/home/user/wt/run8` (container-local). Card from files only; grade 0.73 passed, `right_company` 2/2, reasons Turkish; round start to grade 169 s (was 345); 0.64 USD. esad told at 7:50 AM: main ready for his deploy.

Open from it:
- should: the card is thin, 9 of 10 parts dropped `private_word`. Not a bug: shape, what, run, title and tags may not cite a level 3 fact (share links show them), and SL1a marks most archive files level 3. The way out is SL1b (a person corrects a file's level), which needs the contract PR. Consider telling esad when he asks why a card is empty.
- should: a round still waits up to 90 s after its last read fails, because the fetcher runs in the record service and `hq_ingest` may update only parser and fetcher tasks (RLS `task_ingest_lease`). **New contract need:** a way for the record service's end of a fetcher task to set `wake_at = now()` on that Brain's queued `research-plan` root (a policy or a trigger on task end).
- should: 2 of 24 searches still show "atlandı" (true skips where no engine answered? cause not read).

## Next, in order
1. **S4D** ("Paylaş" on our side, brief `briefs/S4.md` Part D) with the two S4B shoulds from the rulings (button disabled while a call runs, no retry of the POSTs, the stored-secret test made strong). Then **S4E** (Cloudflare guest door; two steps for esad).
2. T6 (pause from Sorunlar, archive a Brain), T3 (task trace): no brief yet; have an Opus planner write them while builders run.
3. SW5b leftovers: Ekle's file line on one line; rule 2 and 3 pass on the review pages, `NewBrain`, `ui/bits`, `ui/states`, the frame, the Map view and sheets. `reports/ReportPage.tsx` lead keeps 18 px like the answer (my ruling; its skip in `look.test.ts` stays).
4. Waiting on contracts: SL1b, W6C (room rule), the wake above. Then wave 8 rest (Toplantı B7, Sunum S2 and S3), W7 grading after esad's gold sets, P1.

## Contract needs (add to hand-over 13's list; esad's yes for the one contract PR)
- The fetcher's end wakes the round (above).

## Waiting on esad (do not block)
Same as hand-over 13: delete branch `claude/project-thread-5inwuq`; "allow the removed-file change"; a yes for the contract PR (now with the share-link facts rule, the site question and the wake); his deploy (told ready) and gold sets.

## Notes for running
- The worker restarted once this session; agents died, their commits and PRs survived. Look at branches and open PRs before re-launching.
- A fresh container needs `bash /mnt/project-files/hq-build/tools/hq-check.sh setup` (about 3 minutes).
- Real-model key: env var named in `run6/tools/run7b-env.sh`; never printed.
