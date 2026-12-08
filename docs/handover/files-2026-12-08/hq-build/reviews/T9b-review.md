# Review of PR 214, `t/T9b-chance-tests` (brief T9b)

Read: the brief, the diff of the 7 commits (5 test files, no code, no contract files), the PR body, and the GitHub logs of runs 47940619265 (main, 4dfeb56), 47948530080 (another branch, same test), 47950500033 (this branch, 636291f, red).

The main question was whether each new assertion still catches the real fault the old one caught. Short answers:
- **share-unit:** honest.
- **turkish-fold:** honest.
- **finders:** stronger than before, but its limits were set on one machine.
- **share-scale:** weaker. It cannot see a scan across every Brain.
- **queue-scale:** the new floor step itself slows the later decides, and the best of three hides that.

## Findings

1. **must-fix: the floor slows the decides that come after it, and `min` hides it.** `services/access/test/db/queue-scale.test.ts:128-152` and `:247`.
   - **What happens.**
     - Before each decide, the floor updates the group's 6,000 claims 3 times and rolls back. That leaves 18,000 dead rows, and their index entries, in `claim`. It can also start autovacuum or autoanalyze on `claim` while a later decide runs.
     - On main, GitHub printed three equal decides: `2031 ms; 1980 ms; 2001 ms`, and in another run `3053; 2960; 2979`.
     - On this branch, GitHub printed `1952, 10679, 3803 ms` whole and `864, 9596, 2733 ms` own. The builder also saw the third decide slow on every local run.
     - So the slow later decides started with this PR. They are not a product fault that was already there. They are the floor step's own leftovers.
     - `Math.min` keeps only the one clean decide, so a 5 to 11 times swing passes as green. A real fault that makes later decides slower would pass the same way. Examples: a query that grows with what other Brains have written, or a plan that needs fresh statistics.
     - The own-work number also measures the floor step's side effects, not only `queue.ts`.
   - **What should happen.** The floor must not change the decide it is compared with. The assertion should hold every decide, because on main the three differ by less than 5%.
   - **Smallest fix.**
     - Take the floor after the decide, on the same 6,000 rows. `set state = state` fires `claim_level` on every row and makes `tally_claims_changed` walk both transition tables, just as before the decide. So no decide runs on the floor's dead rows.
     - Before each Brain's decide, run `vacuum (analyze) claim, queue_item` on `h.pool`. This is setup, outside the timed region.
     - Then assert `Math.max(...decided.map((d) => d.took - d.floor)) < budget`.
     - If one decide is still much slower than the others, look at it with `QUEUE_TIMES=1` and fix the cause. Do not take the minimum.

2. **must-fix: the unlock check can no longer see a scan across every Brain.** `services/access/test/db/share-scale.test.ts:130-167`, where the absolute `unlockMs < 20` was removed.
   - **What happens.**
     - `big < small * 1.5 + 2` compares two links in the same database. A scan that is not limited to one Brain costs the same for both links, so the comparison stays green. Examples: a count over all of `claim` or `thing`, or a scan that the seal filters row by row after reading the table. The builder measured exactly this case: 18 ms and 20 ms.
     - The statement count does not see it either, because the number of statements does not change.
     - The `explain` at `:154` tests a query written in the test. It is not the query `share_unlock()` runs. It shows that the index exists, not that the unlock uses it.
     - The old 20 ms bound caught this case, though only just.
     - The brief allowed dropping the 20 ms only after 20 runs under load. Those runs were not done.
   - **What should happen.** The check should count work instead of time, so it catches any scan beyond the link and the load on the machine does not matter.
   - **Smallest fix.**
     - Open a transaction set up exactly as `guestWork` sets it up (role, token hash, code hash). Run `explain (analyze, buffers, format json) select public.share_unlock()` for the big link, then roll back.
     - Read `Shared Hit Blocks + Shared Read Blocks` of the top plan node. The blocks a function reads are counted in the node that calls it. Check that with one scratch run.
     - Assert that this sum is below a small fixed number taken from measurement. The lookup and the try-count update read a handful of pages. A scan of 120,000 facts reads thousands.
     - Show it red with a scratch count across every Brain, not only the link's own Brain.
     - Keep the comparison between the two links as well.

3. **should-fix: the comment says a decide that "waits a second" fails. That is only true when the wait is a statement of its own.** `queue-scale.test.ts:245-248`.
   - **What happens.**
     - The red proof was caught by the statement count (24 statements, and the limit is fewer than 25), not by the time budget.
     - Suppose one existing statement of the decide becomes 1 s slower. On GitHub, own work then goes from 864 ms to about 1,860 ms, which is under 2,500, so the test stays green. The old 3 s whole-time limit would have gone red: 2,031 + 1,000 ms.
     - The comment says own work was 875 to 1,380 ms. The PR body says 848 to 1,161 ms over 4 runs, not 20.
   - **Fix.**
     - After fix 1, write in the comment the measured numbers, from here and from GitHub. Name the statement count as the guard against an added statement.
     - Stop claiming that an extra second fails the time budget, or set the budget to what your numbers allow.

4. **should-fix: the comment says the share-scale margin was measured over "20 runs with a heavy db run beside it". It was not.** `share-scale.test.ts:161-163`.
   - The PR body says 3 quiet runs, and "see the PR" stands where the numbers should be. The brief's rule 2 asks for the numbers in the comment.
   - Also, `sent.size === 1` (`:150`) only checks that both links send the same number of statements. If one statement is added to both, it still passes. The brief asks for a fixed number.
   - **Fix.** Write the real numbers in the comment. Assert `expect([...sent]).toEqual([5])`.

5. **should-fix: the finders limits K were set on one machine, from 5 quiet runs, and a different processor already turned one red.** `services/access/test/finders.test.ts:329-335`, the third column of `DENSE`, and `:420`.
   - **What happens.**
     - Each unit's own factor limit is tighter than the old 200 ms limit for every unit. For example, `x(90)   5` is held at 4.4 times the prose walk, where the old limit allowed about 15 times its time. So this test did not get weaker.
     - The reference does not call the finders, so the builder's worry ("a reference that runs the finders cannot go red") does not apply to the code as pushed.
     - But the limits were set from 5 runs on this machine. The regex reference went red on GitHub (17.4 against 15.7) because the factor shifts between processors. The JavaScript walk has passed one GitHub run, and the factors there are not printed: the line shows only when `T9B` is set.
     - A walk run twice is not reliably caught, because K is twice the worst factor seen. A walk run three times is caught for 19 of the 20 units.
   - **Fix.** Print the factor of each unit always, on one line per unit. Run the GitHub job 3 to 5 times. Set K to twice the worst factor seen on either machine. Write those numbers in the comment.

6. **should-fix: one thing the brief asked for is missing.**
   - The PR does not say whether the phone units of `services/record/tests/test_pii_touching.py` sit within half of their limits. The brief asked for that in the PR.
   - That is a reading of numbers, not a code change.

## The five, judged on the main question

- **share-unit (`share-unit.test.ts:136-167`): honest.**
  - The same 6,241 texts and the same check, split into 36 tests by pair of kinds. Each pair asserts that it made |a| × |b| texts. One test checks the six kinds and the total of 6,241.
  - The timeout was not raised. The red proof names its pairs.
- **turkish-fold (`turkish-fold.test.ts:127-157`): honest.**
  - The planted rows match what `fact()` writes: the same passage offsets, `left(…, 40)` for the short line, and `now()`. `true_from` is null in both, so the order of results is unchanged. The SQL takes parameters only.
  - The same 9 tests go red before and after the change.
  - Not this PR's fault, but worth one line from the coordinator: the file's header says every test fails without the fold, and only 9 of 82 do.
- **finders:** see finding 5. Stronger than before. Only its margins need GitHub numbers.
- **share-scale:** see findings 2 and 4. Weaker until it counts work.
- **queue-scale:** see findings 1 and 3. The new rows-touched checks (6,000 claims and 3,000 items, each written once) are good, and the named gap for the 3 s is stated honestly in the PR.

No contract file was touched, no SQL is built from text, and no real names are used.

merge after fixes
