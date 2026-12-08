# T9b: the tests that still fail by chance

Branch `t/T9b-chance-tests` from `origin/main` (4dfeb56 or later), worktree `/home/user/wt/T9b`. Opus builder. One pull request.

## Why

After T9 (PR 205) five tests still go red now and then on GitHub or under load, with no fault in the code. Each chance red costs a 15 minute re-run and teaches everyone to ignore red. Each test below must measure what it says it measures, so it is green on a loaded 4-core machine and still red when the thing it guards breaks.

## Rules (read twice)

1. **Never loosen or skip a test to get green.** No raised limit, no `skip`, no retry-until-green, no deleted assertion, no `if (CI)`. A limit may change form (from milliseconds to a count, or to a ratio against a measure taken in the same run) only when the new form guards the same thing, and you show that.
2. A timing test measures what it names, with a margin justified by numbers you measured and wrote in the comment beside it (where, how loaded, how many runs). Where the honest measure is work (statements, rows, calls, passes), count work instead of milliseconds.
3. **Show each new assertion red.** For every test you change, make a scratch change that breaks what it guards (a query that grows with the Brain, a finder walk run three times, a decide that sends one statement per item, and so on), run the test, paste the red, then throw the scratch change away. A test that cannot go red is not a test.
4. Setup is never inside a timed region, and a timeout is never the thing that decides a correctness test.
5. Never edit `db/migrations`, `docs/contracts` or `packages/contracts`. Where a fix belongs there, write it in the PR body under "For the contract list" and stop.
6. Made-up data only. Sample names start with "Örnek".

## The five (you own these test files; the code under them only if you find a real fault)

### 1. `services/access/test/db/queue-scale.test.ts`: a group of 3,000 decided in 3 s

**Seen.** GitHub 3,053 and 3,151 ms (fastest of three decides). The decide's own SQL is about 80 ms. The rest is mostly two database triggers that run for every write to `claim`: `tally_claims_changed` about 1,263 ms and `claim_level` about 846 ms (controller's measurement, `QUEUE_TIMES=1`).

**What the test is for.** B8 (brief B8, "At scale") asked for three things: the decide is **one call**, sends **a fixed number of statements** whatever the group's size, and finishes a group of 3,000 **in 3 s**. The first two protect the code of `services/access/src/data/queue.ts` (no statement per item, no loop in TypeScript). The third is a promise about the whole product, and today 70% of it is trigger cost that a builder may not change.

**Diagnosis.**
- `test/db/queue-scale.test.ts:158-163`: the timed region is the HTTP call alone. That part is honest: no setup inside it, and the fastest of three decides is kept (`:197`).
- The decide sends one `update claim` over 6,000 rows (`src/data/queue.ts:880`, `CLAIM_STEP.take_new`). On it:
  - `claim_level` (`db/migrations/0022_big_files.sql:154`, trigger from `0002_seal_dates_sessions.sql:357`) is `before insert or update on claim`, **for every column**. So a change of `state` and `trust` re-reads the record, the passage and the things `for share`, and calls `section_floor()`, for each of the 6,000 rows, though none of what it reads has changed.
  - `tally_claims_changed` (`db/migrations/0021_counts.sql:315`) runs once, over 6,000 old and 6,000 new rows, and calls `tally_claim_keys` (`0021_counts.sql:87`) for each. That function is `language sql immutable` but carries `set search_path`, and Postgres does not inline a SQL function that has a `SET` clause. So it runs as 12,000 separate function calls.
- So the 3 s measures mostly the database's triggers on the runner's processor, which the builder cannot change and the test does not name. The assertion at `:197` mixes the service's work with trigger cost; it goes red on a busy runner and would stay green if the service got 800 ms slower on a quiet one.

**The fix.**
1. Measure the trigger cost of these same rows in the same run, under the same role. Before each decide, on `h.pool`: `begin; set local role hq_app; select set_config('hq.brain', $1, true); update claim set state = state where brain_id = $1 and id in (<the group's 6,000 claims>); rollback;`. Three times, keep the fastest: that is `floor`, what the two triggers (and any other on `claim`) cost for these rows now. `set state = state` fires `claim_level` for every row and makes `tally_claims_changed` walk both transition tables, as the decide does; it writes no tally rows, so `floor` is a little below the true trigger cost, which only makes the assertion below stricter. Rolled back, it leaves nothing behind (`noDrift` still checks that).
2. Assert the service's own work: `took - floor` (fastest decide against the `floor` of the same Brain) under a budget you set from measurement: run the file 20 times with a heavy run beside it, take the worst `took - floor`, and set the budget at about twice that. Write the numbers in the comment. If the worst is above 800 ms, find where it goes first (`QUEUE_TIMES=1`: the `queue_item` updates and their tally triggers are the likely rest) and make a query cheaper in `queue.ts` if you can without changing behaviour.
3. Keep `statements < 25`, `closed === 3000`, the 3,000 superseded and `noDrift`. Add: the claim update touches exactly 6,000 rows and each `queue_item` of the group is updated once (count with the wrapper or `returning`).
4. Print, on one line: the whole time, `floor`, and `took - floor` for each of the three.
5. The whole-time 3 s becomes a named gap, not a chance red: a comment at the assertion says it returns as an assertion when the contract item below lands, and the PR body says so plainly. **Do not delete it silently; say in the PR that this assertion moved, and why.**

Red proof: a scratch change that turns the take_new step into one `update claim` per item (or adds a `pg_sleep(1)` statement to the decide) must fail the own-work budget or the statement count.

**For the contract list (put this wording in the PR body):**
> **Triggers on `claim` cost about 2 s for a write of 6,000 rows** (seen by T9b in `queue-scale.test.ts`). (1) `claim_level` fires on every update of `claim`. Make it `before insert or update of brain_id, record_id, passage_id, about_id, to_id, section_code, sensitivity_stated, sensitivity on claim`. Every path that recomputes a level already writes `set sensitivity = sensitivity` (0002:388, :407, :423; 0022:193), so it stays covered, and a change of state or trust no longer re-reads record, passage and things for each row. (2) `tally_claim_keys` is `language sql immutable` but has `set search_path`, which stops Postgres from inlining it; it reads no table, so drop the `SET` clause and let it inline. (3) In `tally_claims_changed`, join old and new on `id` and compute keys only for rows whose `state`, `trust`, `kind`, `section_code`, `change_kind`, `record_id` or `about_id` changed. Check each with `explain analyze` before and after. Acceptance: `queue-scale.test.ts` holds the whole decide of 3,000 under 3 s as an assertion again; `noDrift` and the level tests stay green; a new probe shows a state change leaves `sensitivity` as it was and a record's level change still moves its facts.

### 2. The 100 KB phone-form time units (PR 202, SW4b): 217 ms against 200 once

**Where.** `services/access/test/finders.test.ts:333-386`, the `DENSE` list and `grows()`. Commit `df68239` added five phone units (`x(90)   5`, `x90   5`, `x(+90) 5`, `x(0090) 5`, `x90 - 5`) under the limits already there: `large < 200` (`:383`), `small < 10`, `ratio < 300`.

**Diagnosis.**
- The comment at `:326-330` says the 200 ms allows "about 4 times" the measure. That was measured on the line of an @ before every short address (35 to 50 ms). The new phone units were never measured against it: if they cost 100 to 150 ms, the margin is not 4 times but less than 2, which is why one busy moment on the runner reached 217.
- The absolute 200 ms is wall-clock of pure CPU work in the `shared` vitest project, beside every other test file. It measures the runner as much as the code. The `ratio < 300` already guards growth (linear against n^1.46 and up), and it is computed from times taken in turn, so load falls on both.
- What the 200 ms guards that the ratio does not: a constant factor (the walk staying linear but getting 5 times slower).

**The fix.**
1. Measure first: print `small`, `large` and `ratio` for each of the 20 units, 20 runs of the file with a heavy run beside it. Paste the table (unit, best and worst `large`).
2. If one phone unit is far slower than the others, read why in `src/model/finders.ts` (a head tried at every `9`, a space run re-walked): a real constant-factor fault is fixed in code, with the Python twin in `services/record` kept in step, and that is the fix.
3. Replace the absolute `large < 200` by a bound measured against the same machine in the same moment: inside `grows()`, time a reference line of 100 KB of plain Örnek prose with no digits and no `@` (`findIdentifiers` over it), interleaved with the short and long lines, best of five. Assert `large / reference < K`, with K about twice the worst seen over the 20 runs, the numbers in the comment. Keep `small < 10` only if your table shows it never comes within half of 10; otherwise give it the same reference form at 2,000 characters.
4. Keep `ratio < 300` as it is.

Red proof: a scratch change that runs the walk twice (or three times) in `findIdentifiers` must fail the new constant-factor bound for every unit. Paste it.

Not yours: the Python limits in `services/record/tests/test_pii_touching.py` (not seen red). Say in the PR whether its phone units sit within half of their limits.

### 3. `services/access/test/share-unit.test.ts:136`, "every pair of kinds, glued in both orders": hit the 5 s timeout once

**Diagnosis.** It is a correctness test, not a speed test, but it runs inside vitest's default 5 s. It builds every pair of 79 single-value samples (`eval/pii/samples.ornek.json`: 28 phone, 14 IBAN, 14 card, 9 T.C., 7 e-mail, 7 plate), so 6,241 calls of `scrub()`, each up to `MAX_PASSES` (8) finder walks (`src/share/scrub.ts:157`). On a loaded runner the work crosses 5 s and the test fails on time, not on a miss. The timeout is deciding a correctness test (rule 4).

**The fix.** Split it, do not shorten it: `it.each` over the 36 ordered pairs of kinds, each test checking every value of kind a glued before every value of kind b. Same 6,241 texts, each test about a sixth of a second of work alone, and a miss names its pair in the title. Keep the check that the six kinds are the six expected (a test of its own) and that the total is 6,241 (sum the pairs in a last test, or assert per pair that the count is `|a| × |b|`). Do not raise the timeout. Measure one run alone and under load and paste the slowest pair.

Red proof: drop one finder from the scrub's list in a scratch change; the pairs with that kind go red, by name.

### 4. `services/access/test/db/share-scale.test.ts:124-145`: unlock under 20 ms, 16 of 20 under load 12 (best of five, 21 to 27 ms)

**Diagnosis.** The comment at `:124` says what the 20 ms is for: the unlock is one statement on the link found by its token's hash, so **it does not grow with the Brain**. But each timed call is a whole HTTP request through the app, a transaction that runs `share_unlock()` and **commits a write** (the try count, `db/migrations/0017`, near line 395 and 402; `src/data/guest.ts:307`), so its time is mostly the in-process request and the commit's flush to disk. On a loaded machine the best of five reached 21 to 27 ms. The Brain's size is not what moved it. T9's review already noted that the check of growth was missing.

**The fix: measure "does not grow", which is what the limit means.**
1. Make a second link in a new, empty Brain (`madeBrain()` then `link()`).
2. Interleave: unlock with a wrong code on the small link, then on the big link, seven times each (both stay under the lock at 10), best of seven each. Assert `big < small * 1.5 + 2` (ms) or a form your numbers justify; write them in the comment. A lookup that scans the Brain's facts or things makes the big one hundreds of times slower and fails.
3. Count statements per unlock with a wrapper on `h.pool`, as `queue-scale.test.ts:126-157` does: the same fixed number for both links.
4. Plan: `explain` of `select 1 from share_link where token_sha256 = $1` shows an index scan, not a seq scan.
5. The absolute 20 ms: keep it on the **small** link's best of seven only if 20 runs under load show it never above 10 ms; otherwise drop it, say so in the PR, and show that (2) to (4) catch every fault the 20 ms caught.

Red proof: a scratch change to `src/data/guest.ts` that runs, inside the unlock's transaction, a count of the Brain's claims must fail (2).

### 5. `services/access/test/db/turkish-fold.test.ts:103-131`: `beforeAll` over 10 s once under load

**Diagnosis.** The setup plants two facts for each distinct word form of `TABLE` and `PLAIN` (about 100 facts), one at a time through `fact()` (`:64`), and each fact is two `asOwner` calls. `asOwner` (`test/db/support.ts:27`) opens a **new** `pg.Client`, signs in, begins, runs one statement, commits and closes. So setup is about 200 connections and sign-ins in a row, and two statement triggers for each single claim insert. Under load that crosses vitest's 10 s hook timeout. Nothing measured is wrong; the setup is slow by construction.

**The fix.** Plant all the facts of `beforeAll` in **one** `asOwner` call: one statement that inserts the passages from arrays (`unnest($2::text[], ...)`) and the claims from the passages it returned, in order, answering `(form key, claim id)` pairs that fill `stored`. Parameters only (rule 5). Same rows, same text, same `created_at`. Keep `fact()` for the tests that plant one fact. Do not raise the hook timeout. Measure `beforeAll` before and after, alone and under load, and paste both.

Red proof: the file's own header says each test fails when the fold is taken out of `src/data/answer.ts`. Take it out in a scratch change and show the reds are the same set before and after your change.

## Not yours

`db/migrations`, `docs/contracts`, `packages/contracts`, `vitest.config.ts`'s project lists (ask if you think a file should move), any file of `apps/hq`. The finders and the scrub themselves only for a real fault you show (number 2, step 2).

## Checks

- Each changed file, 20 runs in a row while a second heavy run goes beside it (`pnpm with-db pnpm --filter @hq/access exec vitest run test/db/` in another shell; for numbers 2 and 3 also `pnpm --filter @hq/access test`). Paste the count of greens and the machine's load.
- `hq-check.sh fast` passes. GitHub's check is green on the PR.

## Done means

- For each of the five, in the PR body: the cause in one or two sentences, what changed, the numbers that set each new margin, the 20-run count, and the red proof.
- No assertion dropped without being named in the PR, with what now guards the same thing.
- "For the contract list" holds the trigger item above, worded so the coordinator can paste it.
- Time limit 45 minutes. Push early. If one of the five will not yield, ship the others and report that one with what you learned.
