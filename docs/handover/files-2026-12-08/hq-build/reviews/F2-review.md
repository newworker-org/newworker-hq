# F2 review: reading in page ranges

Reviewer: a fresh Opus reviewer who did not write the code, 6 Dec 2026. Branch `t/F2-page-ranges`, 6 commits (dae82ad to 857573b) on `origin/main`. I read the brief, the F1 seams, intake.md ("A long document"), data.md ("A page-range task", `passage.part`), 0022 policy `task_ingest_part`, probe p457, and the whole diff.

## What I ran

- `uv run --locked ruff check .`, `ruff format --check .` and `mypy`: all clean.
- `uv run --locked pytest -q` (unit tests): 1164 passed.
- `pytest -q tests_db` on a scratch database of my own (migrated, seeded, with logins): 112 passed, including all 13 tests of `test_db_ranges.py`.
- `pnpm exec vitest run infra/record`: 10 passed.
- `wrangler deploy --dry-run` on `infra/record/wrangler.jsonc`, both for the top level and for `--env staging`: both pass.
- Two probe tests of my own, outside the repository (in `/tmp`, not committed): a fetched 60-page PDF (finding 1 below), and a join slowed to 2 s with the beat set to 0.2 s (finding 4 below, 6 runs).

## Findings

### 1. Must fix: a fetched PDF over 50 pages can never be read
`services/record/src/record_service/runner.py:357` and `:376` (`_fetch` hands over to `_parse` with the **fetcher** task), then `:578` and `:631` (`_first_read`/`_split`), and `db.py:642` (`write_split`).

**Why.** After a fetch, the fetcher task itself goes on into `_parse`. A fetched PDF (up to 30 MiB, `config/fetch.yaml`) is counted, and over 50 pages it is split. `write_split` then inserts part tasks whose `parent_id` is the **fetcher** task. Policy `task_ingest_part` requires a parent with `worker = 'parser'`, so the database refuses the insert with a row-level security error. That goes to `_after_error`, the task is retried, and after its tries are spent the record ends `failed`. Before F2 the runner read the same file whole.

**Reproduced.** I put a 60-page PDF on the test site and ran one fetcher task. The record stayed `received`, the task went back to `queued` with "The runner ran into an error. It will try again.", and no part task was made.

**Fix.** Split only when `task.worker == 'parser'`. A fetcher task reads a long PDF whole, as before; its size is capped at 30 MiB. If esad wants fetched PDFs split too, that is a contract change (the policy's parent rule), so report it rather than build it. Add a test to `test_db_fetch.py`: a 60-page PDF from the site is read whole and ends `parsed`.

### 2. Should fix: reading a long PDF again after it failed does nothing, and its record stays `failed`
`db.py:673` (`write_split` accepts any state in `READABLE`, which includes `failed`), `db.py:782` (a part not `queued` ends `done` with nothing written), `db.py:813` (the join runs only when the record is still `received`).

**Why.** `READABLE = ("received", "failed")`, and a failed record is read again by design (`test_a_failed_record_with_no_passages_is_read_again`). Take a long PDF whose parts all failed, so the record is `failed`. A new first task splits it again. The `record_part` rows already exist and stay at rest (`on conflict do nothing`), so every new part task ends `done` with nothing written. The join never runs anyway, because the record is `failed`, not `received`. The record stays `failed` while the first task's handover says "Split into N page ranges."

**Fix.** Choose one rule and test it:
- (a) When the record is `failed` and has parts, `write_split` sets the record back to `received`, sets its failed and `needs_ocr` parts back to `queued` (reason, `text_key` and `chars` cleared), then queues their tasks.
- (b) `write_split` refuses to split a record that already has parts, and ends with a plain handover.

(a) fits "read again". Either way, the join test should accept the state that the new first task leaves.

### 3. Should fix: a join that cannot finish loops for ever and leaves the record `received`
`runner.py:866` (`_fail_part`), `_after_error` (`runner.py:262`), `joining.py` (`PartTextChanged`, `storage.local_copy`).

**Why.** The join runs inside the last part's transaction. If the joiner raises, everything rolls back. That happens when a part's stored text is missing or unreadable, when R2 is down, or with `PartTextChanged`, whose docstring calls it "Our own fault ... tried again". In the normal path the part is retried and then goes through `_fail_part`. `_fail_part` joins again, raises again, and `_after_error` catches it ("could not hand it back either"). The task is left `running` with its lease. When the lease runs out, the task is taken again with `attempts > max`, `_fail` runs, the join fails again, and so on every 60 s, for ever. For a lasting fault (a part text deleted, a size that does not match) the record never leaves `received`. That breaks intake.md's promise: "the record never stays `received`, and the batch settles" (p457's runtime side).

**Fix.** Make the dying path end even when the join fails. If the joiner raises inside `_fail_part`, then in a second transaction:
- end the task `failed`,
- set its part `failed`/`timeout`,
- set the record `failed` with `meta.reason = 'other'` (or mark as `failed` each parsed part whose text could not be read, then join without it).

Add a test where one parsed part's text is deleted from the store before the last part rests.

### 4. Should fix: the beat can report a lost lease after a successful part write
`runner.py:829` (`keep_and_write` runs under `_under_beat`), with `db.py:787` (`_end_ours` takes the task's row lock before the join).

**Why.** `write_part` updates the task row (`_end_ours`) first, then streams the join while it holds the transaction. A beat that falls in that window blocks on the task row. When the transaction commits, the beat's `update ... where state = 'running'` matches nothing. `_why_not_ours` then answers "the task was set to done while it was being read" and `lost` is set. If this happens before `asyncio.wait` sees the job finish, `_under_beat` raises `LeaseLost` although everything was written. Then:
- a "stopped" step is added to a task that is done,
- the "read", "joined" and "queued" steps are never written,
- the log says "Nothing was written."

The data is right; Live and the step log are wrong. In 6 local runs with a 2 s join and a 0.2 s beat, the write finished first every time: the race depends on round trips, so on Neon it is more likely than here. `_parse` already avoids this for whole files by cancelling the beat before `_write`.

**Fix.** Do as `_parse` does. Run `keep_text` under the beat, cancel the beat, then call `write_part` directly; `_end_ours` already checks the lease token inside the transaction. Do the same in `_fail_part`.

### 5. Should fix: no limit on the total text of a split file
`reader/formats/pdf.py:680` (`max_chars`, 60,000,000, now checked for each range), `joining.py` (no total).

**Why.** A whole read stopped at 60 M characters. A split file is checked only for each 50-page range, so a 5,000-page PDF can join into up to 100 × 60 M characters. The joined text goes to the Reader and the sheets, which were built for the old cap. Disk is 8 GB on standard-1.

**Fix.** In `join_texts`, stop when the total passes `max_chars`. The record then ends `failed` with reason `too_large`, or it is cut with a `cut` note, which esad should choose. Pass the limit in from the settings and test it with a small limit.

### 6. Should fix: the scale run was not built
Brief, "Tests and which archive set": a local-only test, skipped unless `HQ_ARCHIVE_DIR` is set, with the `scale` 300-page PDF and the `large` 600-page `long_pdf`, three `Runner`s at once, and the runner's peak RSS under 512 MiB. No test in `tests/` or `tests_db/` reads `HQ_ARCHIVE_DIR`, and nothing measures RSS.

**Why.** "Done means" names a 600-page PDF read as 12 parts by three runners. The memory promise for the 929 MiB scan (the runner never holds the file or the joined text) is untested. The code looks right: pypdf gets a stream, not a path; the hash streams; `join_texts` and `put_file` stream. But the brief asks for numbers.

**Fix.** Add the skipped test. Report pages, parts, the seconds from the first task to the join, and the peak RSS.

### 7. Should fix: a cached raw copy is not checked before it is reused
`runner.py:1082` (`RawCache.get`).

**Why.** The cached `Copy` is returned without checking that its file still exists. `clear_stale_folders` uses the glob `hq-read-*`, which also matches `hq-read-raw-*`. On a laptop (`stale_after` = 360 s, not 0) it removes any such folder older than 6 minutes when a runner starts. A second local runner that starts would therefore delete the first runner's cached copy. The next range would then be read from a path that no longer exists, and the part would fail for good. Production is safe, because each container has one runner.

**Fix.** On reuse, `if not self._copy.path.exists(): await self.drop()`, then download again. Alternatively, touch the folder on each reuse.

### 8. Note: the part's `_after_error` give-up is coded `timeout`
`runner.py:877`.

`words == "the runner ran into an error"` maps to `timeout`. intake.md says `timeout` "when it only ran out of tries". An error of our own that repeats is closer to `other`. This is defensible, so leave it or change it on the lead's word.

### 9. Note: benign skips get `run_step.reason = 'other'`
`db.py` `add_step`.

A step that is `skipped` with words such as "the page range was read already, nothing written again" gets the code `other`. That is noise in any "problems" view built from `run_step.reason`. Pass an explicit `reason=None` for these, or map these words to no code.

### 10. Note: the test harness clears tasks in the whole database
`tests_db/db_support.py:207`.

Every harness start sets every `queued` or `running` parser and fetcher task in the database to `done`. Under `scripts/check-db.ts` this is safe, because the record tests run on their own scratch database. Pointed at a shared local database, it ends other people's running tasks, which matters because others run tests on the same database at the same time.

It does not hide a product bug that I could find. What it hides is that split tests leave part tasks queued, which a later test's `run_once` would then take. A cleaner fix is to scope the cleanup to Brains the tests made (`brain.name like 'Örnek %'`), or to drain each test's own tasks at its end.

### 11. Note: `stand()` is quadratic
`reader/passages.py:187`.

For each passage, `stand()` builds `starts` again and scans `pages`. That costs passages × pages for a whole read. It is fine for PDFs of 50 pages or fewer. It can be slow for a workbook or deck with thousands of sheets or slides, and for a PDF whose count failed and which is therefore read whole. Build `starts` and a page-number index once, in `assemble`.

### 12. Note: the join holds the record's row lock while it streams
`db.py:991`.

This is as the brief intends: the second part waits, then joins nothing. The cost is that any write by the access service to that record row waits for the whole join, which is about seconds for 600 pages. Acceptable; just know it is there.

### 13. Note: the cost paragraph in `docs/deploy.md`
The dollar figures (about 26 dollars a month for one container that never sleeps) are worked out from the per-second prices, not read from the page. They also leave out vCPU, which Cloudflare bills on use. My web fetch of the pricing page was refused, so I could not check the prices. The cron keeps all three containers up through working hours, even with no parts waiting, so the cost is three times one container. Say that plainly. An idea for later, not this task: wake runners 2 and 3 only when part tasks wait.

### 14. Note: `HQ_RECORD_WORKERS` comes in through the Durable Object's request URL
`infra/record/host.ts`.

`RecordRunner.fetch` reads `?workers=` from its request. Only the cron calls it, and the Worker has no `fetch` handler, so nothing outside can reach it. A bad value would make the container fail to start, and `settings.py` refuses it loudly. Fine.

## What is right

- The seal holds. Every new query goes through `Data._work(brain)` and names `brain_id`; `SET LOCAL ROLE` and `set_config(..., true)` are kept; SQL takes parameters only, with no string building.
- The part tasks are exactly the shape of policy `task_ingest_part`, inserted with `on conflict do nothing` and no conflict target.
- The order of locks is the record, then the part, then the task, in both `write_split` and `write_part`. `take_task` uses `skip locked`, so a task locked during the join is never taken.
- The join is a real latch on the record's row. Passages are written only for a part that was `queued`. A runner that lost its lease writes nothing, because `_end_ours` runs before any write. The Reader's parent is the first task. `part` is cleared after the join, as data.md says.
- The hash of a parts upload is checked against the claim header, against duplicates (with a savepoint on the unique key) and with no claim (one log line). The R2 body streams to the file, and the time limit grows with the file's size.
- `page`, `page_last` and `page_char` are computed and checked on the wire. Page numbers within a range keep their place in the whole file.
- The three Durable Objects are kept with `allSettled`, and only `runner` fetches, so each site's pace stays in one process. `standard-1` with 3 instances passes the dry run.

## Verdict

**Changes needed.** Finding 1 is a regression: fetched PDFs over 50 pages used to be read and now always fail. Fix it before merging. Findings 2 and 3 break intake.md's promise that the record always leaves `received` and settles, on paths that do occur: reading again, and a stored text that is missing. Fix them in this branch. Findings 4 to 7 are small. Finding 6 is a missing deliverable of the brief. The core design is sound and well tested for the happy path, the dead part and two runners at once: the latch, the seal, the policy's shape and the hash check.
