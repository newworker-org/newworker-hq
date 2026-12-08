# Review of B2bA (the upload review, service half)

Reviewed 6 Dec 2026. Branch `t/B2bA-review-service`, one commit (84a0dd5) on 2c859cc, 15 files, read in the worktree `/home/user/wt/B2bA`. No file changed, no commit made.

**Count: 0 must fix before merge, 6 should fix, 10 notes.**

Nothing I found lets a fact, a summary or a title reach a person or a model call above its level, or from another Brain. Nothing sends the drop's hint. The findings are about cost, noise for the founder, one hard-rule slip in a comment, and one race with a removed file.

## Should fix

**1. Running editions are queued before the Sorter has run, so they often fail and show in Sorunlar.** `work/loop.ts:217` and `work/batch-report.ts:101`.
- The step is worked out from `facts:live`. A fact is `live` before the Sorter gives it a `change_kind`: `data/sorting.ts:145` sorts facts that are already live, and `:495` sets `change_kind` on them.
- The sample takes only facts that have a `change_kind` (`data/review.ts:221`).
- Concrete case: the first fact of a drop lands live. The round queues `review:<b>:1`. If the reporter is taken before that record's Sorter task, the sample is empty, the handler throws "the drop has no facts to write a summary from yet", and the task ends `failed`. Step 4 can fail the same way. A step task is never queued again (its dedupe is used), so the failure stays. Almost every drop would show one or two failed tasks in Sorunlar.
- Smallest fix: for a task that is not a last edition, end `done` with a handover ("no sorted fact yet; nothing written") when the sample is empty. Keep the failure for the last edition. A better fix is to work out the step from the sum of the `change:*` counts (sorted facts) instead of `facts:live`.

**2. One drop gets several editions back to back, each up to 13 calls and about $1.** `work/loop.ts:217-238`, `data/review.ts:132-156`.
- (a) A drop that is at rest when the round first sees it gets a step task and the final task in the same round. The builder's own test shows it: `["1", "final"]` for a one-fact drop. That is two editions from the same facts, and twice the money, for every small drop.
- (b) The builder's "taken twice writes once" marker (`handover like 'edition % written%'`) catches only a second take of the *same* task. The brief's rule was "or an edition written after this task was made". Without it, a backlog spends money several times over. Concrete case: the loop is busy with 500 files of reader and checker work. Meanwhile the round queues steps 1, 4, 16, 64 and 256. When the reporter's turn comes, five tasks run one after another, about 5 × 13 calls, for five nearly equal editions.
- Smallest fix: in the round, check "at rest and no pipeline task open" first, and when the final is due, queue only the final. In `taskState` (before any call), skip a task that is not a final when an edition was written after the task's `created_at`, or when a final task of the drop exists. Do not apply that rule to the final, or it would never freeze.

**3. Drops that can never freeze use up the round's 20 places, and an older real drop is never looked at again.** `data/review.ts:25-43`, `work/loop.ts:212-216`.
- `dueBatches` takes the newest 20 drops of the last 7 days that have no frozen edition. A drop with no facts, or only `proposed` facts, never gets an edition: the round skips it (the builder's choice), so it is never frozen. The same holds for a drop whose last edition failed three times.
- Concrete case: on Monday a founder uploads a folder (drop X, at rest by Monday night). Before the round's final for X runs, they make 20 more small drops whose files are all "zaten Beyinde" or unreadable. All 20 are newer than X and unfrozen. X falls out of the top 20 and stays out until the 20 age past 7 days. X's summary is never frozen, and B2bB's page polls it every 30 s for as long as it is open (R12).
- The builder's choice "the round skips a drop with no live facts" makes this worse. The brief said to skip only when `facts` is 0.
- Smallest fix: have `dueBatches` leave out drops that are at rest and have no live facts. Read `facts:live` and the open keys from `tally_sum` in the same statement. A drop of that kind still needs B2bB to stop polling it: say so in the B2bB brief. Or order by "not yet tried" first.

**4. The round does more statements than the brief's bound, and writes on every round.** `work/loop.ts:212-238`, `data/index.ts:651-664`.
- For each due drop and each round the code runs, each in its own transaction:
  - a counts read;
  - an `insert ... on conflict (dedupe) do nothing` for the current step, every minute even when the task exists. It reads `worker_card` again each time;
  - when the drop is at rest, `finalTasks` and `tasksOpen`.
- That is up to 4 transactions, about 22 round trips with `begin`, `set local role`, `set_config` twice and `commit`, per drop per minute: about 446 statements a minute for a Brain with 20 due drops. The brief's bound is one counts read per drop and one `exists` for a drop that looks done. With many Brains the round runs in turn, inside the tick, before any task.
- Smallest fix: one statement per Brain that returns the due drops with the few counts the round needs and the `review:%` dedupes already made. Then insert only a key that is missing.

**5. A model name in the card's comment.** `workers/reporter.yaml:5`.
- Hard rule 4 says model names live only in `config/`. `config/models.yaml` says it is "the only place in the repository where a model is named". The comment names `claude-sonnet-5-5`, and it goes stale when the route changes.
- Fix: write "the model of job `report` in config/models.yaml, $2 in and $10 out for a million tokens, the price page of 26 Nov 2026". The budget test already reads the route from the file.

**6. A fact that is removed or stops being live while the calls run is still linked and summed.** `data/review.ts:291-341`.
- The sample is read, then 4 to 13 model calls run (minutes), then the write. The write does not check the facts again.
- Concrete case: B10 removes a file, or a person sends a fact back to `proposed`, between the sample and the write. The edition is written, and it is the newest. Its sentences rest on that file's facts, and `GET batches/:id` shows it. The level trigger does not help: the facts are still visible under the seal, so the level does not move.
- Smallest fix: one statement inside `writeEdition`, under the lock: count the linked claims that are not `live` or whose record has `removed_at` set. When any are found, write nothing and end the task with "the sample changed; the next edition takes it". For the final, it is queued again after the hour as it is now.

## Notes

7. **The contract's deferred check cannot pass for the access service. Report it to the coordinator.** `data/review.ts:328`. `report_cites_linked` runs at commit as `hq_app`. `inBrain` has emptied `hq.brain` by then, so the seal hides `report_claim` and every report would be refused. The builder's `set constraints report_cites_linked immediate` inside `inBrain` is correct, and the test shows the write goes through. But every later writer of reports (B6, the room edition) will hit the same wall. The migration's comment does not say so. This is a contract wording need, or a `security definer` on that function. It is not something for this branch to change.

8. **`tasksOpen` reads every task in the database.** `data/review.ts:59-71`. On a scratch database with 60,000 done tasks, its shape (`brain_id`, `state in (queued, running, waiting)`, `worker = any`) was a seq scan, 12.9 ms. Neither partial index (`task_due` for queued and running, `task_waiting`) matches three states at once. It runs every round for a drop at rest that waits on its Sorter, and once more in the write. Fix later: two `exists`, one on each partial index. `finalTasks` is fine: its `like 'review:<id>:final%'` uses `task_dedupe_key`, 2 buffers.

9. **A deadlock loses the edition's money.** `data/index.ts:672`. The write runs under `work`, not `workAgain`. Its links take `for share` on up to 1,800 claims through `report_level`, while checker and Sorter writes lock claims in their own order. A `40P01` fails the task after all its calls. `data.md` "Levels" asks for the whole piece to be run again. The piece is safe to rerun (lock, then the frozen and mine checks). Use `workAgain`.

10. **`GET batches/:id` runs 4 statements, not 3, when there is a summary.** `data/uploads.ts:152`. The fourth is `askedAsOf`'s section read, for a level that is always 4 in v1. The builder printed it: 4 statements, median 5.2 ms at 10,000 bilgi. It is within the time bound and consistent with the sheets. The brief said 3; the lead decides.

11. **The round reads `config/review.yaml` from disk on every tick, outside its `try`.** `work/loop.ts:203`. A broken file would throw out of `tick` and stop the loop, against "a failure is logged and never stops the tick". Move the read inside the `try` and after the 60 s check, or read it once when the loop starts.

12. **A drop can be frozen while a new upload joins it.** The freeze checks the counts and open tasks under the drop's lock. No upload or task insert takes that lock, so the window is one commit. After a freeze, `dueBatches` never looks at the drop again, so files added to a frozen drop (the resume path, or a new upload naming the same `batch_id`) are never summed. Contract gap: is a frozen drop closed to new uploads?

13. **The last edition's tries count editions written unfrozen.** A final that is written unfrozen because the drop moved counts as one of the three tries. A drop that is resumed three times after it settles is never frozen. Rare; say so in the B2b report.

14. **`report.sensitivity` is written as `1`.** `data/review.ts:315`. The column has no default, so a placeholder is needed. The `report_level` trigger overwrites it, and the test checks that the level is the database's (2). This does not break "never write sensitivity" in effect.

15. **A constant is joined into SQL text.** `data/review.ts:64` puts the `UUID` pattern into the statement with `${UUID}`. It is a constant, not a value, so rule 5 holds. A parameter would keep the code from looking like string-built SQL.

16. **Test gaps:**
- The rank test says "a removed file: never ranked" (`test/db/review.test.ts:504`) but plants no removed file. The SQL does filter `removed_at`.
- No test covers "a last edition that finds the drop moved is written unfrozen".
- "Data is data" proves the fence, the random word and the order of lines. The fake model ignores content, so it cannot prove what a real model does. That is what the brief asked for.
- "Two tasks at once" runs two ticks in one process. They do overlap at their awaits, and the lock gives editions 1 and 2.
- The `run` helper puts back a task stopped by another file's month cap of 0, at most 20 times, by writing the task row as owner. It retries only `stopped` with a month reason. That is acceptable, but a stop caused by the reporter's own budget would also be retried if its reason says "month".

## The builder's five choices

| Choice | Verdict |
|---|---|
| Deferred constraint made immediate inside `writeEdition` | Right, and needed. See note 7 for the coordinator. |
| "Taken twice writes once" by a marker in the handover | Sound for a retake of the same task, also when a lease lapses mid-run: the second write sees the first one's committed handover under the lock. `endRun` keeps the words "edition N written". It is weaker than the brief's rule and costs money in a backlog (finding 2b). |
| A last edition that finds the drop moved is written unfrozen | Sound. The round queues `final:2` an hour later. Untested (note 16), and it counts as a try (note 13). |
| The round skips a drop with no live facts | It saves calls that would fail, but such a drop never freezes and takes a place in the 20 (finding 3). |
| DB tests retry a run stopped by another file's month cap of 0 | Acceptable (note 16). |

## Checked and found sound

- **Levels.** The sample is live facts with a `change_kind` and `sensitivity <= 2`, of read files not removed. `claim_level` already includes the area's floor, so People (floor 3) never qualifies. The links hold every fact sent to a model, cited or not, plus the updates. So the database's level (`report_level`) covers what the map sums saw. `readBatch` hides a summary above the asker's level and keeps the counts. The test covers levels 2, 3 and 4 and the route. The route strips `sensitivity`.
- **The seal.** Every knowledge read is in `inBrain`, with `set local role` and `set_config(..., true)`. `queueReview` and `finalTasks` touch only `task`, `worker_card` and `run_step`, as `queueGrade` does. Links to another Brain's claims are refused by `report_claim_claim_same_brain`. The test covers the cross-Brain task and the 404 under another slug.
- **Text as data.**
  - Each fact is collapsed to one line, cut to 400 characters and prefixed with its ref, so it cannot make an END line.
  - The fence is 24 random hex characters from `grader-rules.newFence`, drawn again if any line holds it, and new for each request.
  - The reduce gets only the model's own area sentences, fenced again.
  - A ref not given is dropped; a sentence with no ref is dropped; fewer than 3 sentences writes nothing.
  - The area label comes from `section.name` (config).
  - The hint, the file names and the titles are never read. The test checks that the hint is in no request, step or task row.
- **Model calls.** All go through `tools.ask` with the card's job. No model name in code or in `config/review.yaml`.
  - At most `map_areas` + 1 = 13 calls. The unit test shows 20 areas give 12 + 1.
  - Budget: the test computes from `config/models.yaml` (the route `report`, $2 and $10): 12 × $0.078 + $0.054 ≈ $0.98, under 1.5 USD.
  - Seconds: 1,060 of 1,200.
  - The wrapper caps the run at the card's budget.
- **SQL.** Parameters only. The edition number is read under `pg_advisory_xact_lock(hashtextextended('review:batch:<id>'))`. A frozen edition is checked under the lock. The edition is inserted, then frozen. `report_one_edition` would refuse a duplicate edition number anyway.
- **Ticks.** `p2-paket` on edition 1 and `p3-yukleme` on the freeze, in the same piece of work. They run only when `brain.phase` is not null. Tested, including our own Brain.
- **The round.** It fails safely, one drop at a time. Two loops queue one task per key (dedupe). The retry rules are tested with the clock: an hour, three tries.
- **`tally_counts` = `tally_sum` after an edition.** Tested.
- **`config/teams.yaml`.** Dropping `planned: true` from the research team's `report` step is required. `teams.ts:123` refuses a step marked planned whose worker has a card.
- **The worker card.** It is as the brief says, and `rubrics.test.ts` passes with no rubric.
- **The exam path.** The exam's records do not make `batch` rows, so the round queues nothing during an exam. I did not run the measure guard.
- **What I ran** (all passed):
  - `test/review-rules.test.ts`: 22 tests.
  - `test/db/review.test.ts`: 18 tests, 12.4 s, run alone.
  - `cards`, `rubrics`, `import-graph`, `teams-lines`: 27 tests.
  - `scripts/lib/config.test.ts`: 30 tests.
  - `@hq/access` typecheck: clean.
  - Biome on the changed files: no new warnings.
- **Scale, as printed:**
  - `sampleFiles` at 500 files: 11.5 ms; at 5,000 files: 2.9 ms.
  - `factsOfFiles` (300 files): 31 ms.
  - `topUpdates` at 10,000 bilgi: 8.0 ms.
  - One edition: 11 statements at 10,000 bilgi and at 1,000.
  - `GET batches/:id`: 4 statements, median 5.2 ms.

## Not checked

- The real model's behaviour on a planted instruction, and how Turkish counts in tokens (the budget assumes 3 characters a token).
- `pnpm check` as a whole, including the probes. No migration or probe changed.
- The round's time with many Brains. I counted its statements but did not run it at scale.
- Whether B10 will send a removed file's facts out of `live`. That decides how much finding 6 matters later.
