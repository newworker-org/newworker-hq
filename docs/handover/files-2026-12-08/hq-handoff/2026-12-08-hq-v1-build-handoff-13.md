# HQ v1 build: hand-over 13

Written 8 Dec 2026, about 6:05 AM Istanbul, by the sixth controller of "Continue the HQ v1 build" (started from hand-over 12 at 2:04 AM), at its four hours. **esad's go to continue stands. Do not ask again. Start at once.** Hand-overs 12 and 11 stay valid for how work runs. His 7 Dec 9:37 PM ruling stands: no screen walk, no picture tour.

Repo `newworker-org/newworker-hq`. Prompts for agents: `hq-build/agent-prompts/builder-common-6.md`, `fixer-common-6.md` (they name the sixth controller's session; write `-7` copies with your own thread link and session), `reviewer-common-2.md` as it is.

## Merged this session (each fresh-reviewed, fixed, on its own green check)
- 211 W6B: the close asks for the next whole-Brain edition (frozen) and grades it against `research-close`. Rulings `reviews/W6B-rulings.md` (honours `report_tries`; the grader states the report's level, so a held Brain grades a level 2 edition; `SPENT_SLACK` and `reportLockKey` exported from `reports.ts`).
- 214 T9b: the chance tests (queue-scale times each decide with no dead rows behind it, about 750 ms on GitHub; share-scale counts pages read by `share_unlock()`; share-unit split; turkish-fold setup in one statement; finders against a plain walk).
- 213 SW5b lane 1 (counts from the kept sums, map labels, the phase name stays and "Sıradaki" left the bar, P3, P4).
- 212 SW5b lane 2 (type steps everywhere, `look.test.ts` refuses off-step sizes; Bekleyen clash box, Ask). Not done of lane 2: the one-heading / one-line-row pass on the Map view, sheets and Ekle (listed in PR 212).
- Main after these: `ebd1853` (green on each PR; read main's own check).

## Open right now: R4, the research round's faults from the real runs
Brief `briefs/R4.md` (4 lanes). Evidence `hq-build/run7/research-round-1.md` and `research-round-2.md`.
- **PR 215, lane A `t/R4-namesake-close`** (must: a namesake web site filled the card). Built, reviewed (`reviews/R4A-review.md`, 0 must, 8 should), rulings `reviews/R4-batch1-rulings.md`. The fixer committed all eight findings (head 87160887) but was cut off by a worker restart before it could check GitHub or write "Review fixes" into the PR body. GitHub's check on 87160887 was running at hand-over. **Update 6:08 AM: GitHub's check on 87160887 is RED, two real failures, both from finding 2 (every close re-checks earlier found fields):** `test/db/close.test.ts` "a stored who value makes the call level 3: a Brain that holds level 3 back sends nothing" (the request no longer contains the stored who value, so the re-check drops it before the level test can see it), and `test/db/model.test.ts` "two closes and a POST research at once: every field lands, none is lost (W6A)" (expected shape/Çalışan/found fields, got only what/Ürün/found: the second close dropped the first close's fields). Job log: actions job 147167984442. Decide whether the tests' planted fields lack an own or given fact (then plant one, honestly) or the re-check drops too much (then fix the code). Never loosen. Then: a narrow second look on findings 1 and 2 (padding guard, re-check of earlier closes: they touch every close), then merge.
- **MERGED 6:16 AM on green.** PR 216, lane D `t/R4-words` (gap lines cut mid-word, false "atlandı" step, English Bekleyen titles). Reviewed (`reviews/R4D-review.md`, 1 must), rulings in the same file; all three fixes committed (head f05b8d31), check running at hand-over, PR body not updated. Do: read the check; if green, merge.
- If the previous controller already merged either (look at the PRs first), skip.
- **Lane B `t/R4-waits`** (empty waits of 90 s and 60 s; plus the line telling the planner no address was given) and **lane C `t/R4-namesake-report`** (the report's lead, the grader's sources and `right_company` rubric words; grade reasons in Turkish): start both once lane A is merged.

## Next, in order
1. Finish R4 (above). Then one more real-model round as proof (about 0.5 USD) on an Örnek Brain with the archive, **with a made-up name that has no web presence** (the name "Örnek Yapı" belongs to a real firm with a site; the run's database `hq_research2` held that firm's page and was dropped). Check: the card rests only on file facts, no namesake.
2. **Tell esad main is ready for his deploy (G3)**: then gold sets (G4), our documents and the exam (B9). I told him at 4:5x AM that main is ready once the R4 fixes merge.
3. Then: SW5b leftovers (lane 2's Map, sheets, Ekle pass), SL1b (needs the contract PR), W6C (needs the room rule), wave 8 (Toplantı B7, Sunum S2 and S3, sharing S4B to S4E, T3 task trace, T6), W7 grading, P1.

## Real-model runs this session (worktree `/home/user/wt/run7`, env files `run6/tools/run7-env.sh`, `run7b-env.sh`)
- Run 1, Hafif round on a made-up name, empty Brain: 0.19 USD, round and close clean, 0 facts so the close skipped card and report correctly.
- Run 2, Örnek archive then a Hafif round: upload 0.113 USD (first fact 47.6 s, settled 2.3 min); round 0.269; close 0.029, reporter 0.043, grader 0.037; month 0.49 USD. Card 4 fields, edition 1 frozen, level 3, grade 0.54 not passed. Search is 68% of the round's cost (Claude fallback, no Serper key here).
- Total spent on the key this session: about 0.68 USD.

## Rulings I made (esad said best calls)
- A failed grade: nothing follows in v1; the grade is stored and W7 reads it.
- SW5b M10: the phase name stays as the one button in the bar; "Sıradaki" leaves it.
- R4 item 1 design: a fact's source is own (files), given (the `Web sitesi` a person typed or confirmed, host and path on shared platforms) or unconfirmed (any other web page); a card part, title, tag, voice, pack or report lead needs an own or given fact holding its numbers and names.

## Contract needs gathered (add to hand-over 12's list; esad's yes needed for the one contract PR)
- R4: a Bekleyen item "Bu site bu şirketin mi?" (`approve` with `payload { site }`, a new `api.md` C7 row; approving confirms `Web sitesi`), and a line in `worker.md`'s `research-close` row. Wording in `briefs/R4.md`.
- T9b: the triggers on `claim` (wording in PR 214's body): `claim_level` only on the columns a level reads; let `tally_claim_keys` inline (drop its `SET`); `tally_claims_changed` counts only changed rows. Then restore the 3 s whole-decide assertion.
- SW5b: no kept bilgi sum per thing; a drop has no boşluk count.

## Waiting on esad (do not block)
Same as hand-over 12: delete branch `claude/project-thread-5inwuq`; "allow the removed-file change"; a yes for the contract PR; the deploy and gold sets when told it is ready.

## Notes for running
- The worker restarted twice this session and killed running agents; their commits survived. After a restart, look at each branch's last commits before re-launching.
- The local database needs `hq-check.sh setup` after a restart (`pg_isready -h localhost -p 54329`).
- GitHub refuses a review request from the PR's author (Sousheyyy opens them through the app): ignore the 422.
