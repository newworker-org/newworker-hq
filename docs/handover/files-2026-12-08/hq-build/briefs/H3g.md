# H3g. A duplicate line says `seen`; the browser's hash claim travels in `record.meta.sha256_claim`

Written 6 Dec 2026 for the v1 lead, after contract PR 3 (PR 162, change 4 and change 22, from A3's "Contract need 5"). Builder: Sonnet. Size S: access service and record service (they never call each other: the access service writes a key on the record, the record service reads it). One pull request; then a fresh reviewer reads only this brief and the diff.

**Start when** contract PR 3 (`t/G6-contract-3`) is merged into `origin/main` (`git show origin/main:docs/contracts/data.md | grep -n sha256_claim`). Runs beside the other H briefs: nothing else of theirs edits `services/access/src/data/uploads.ts` or `services/record/src/record_service/runner.py`. The screen already shows a `seen` reason once B2bB (`t/B2bB-review-screen`) is merged (`apps/hq/src/review/Files.tsx` shows `reasonWords("seen")`); say in your report whether it is.

## Where and how

- `git -C /home/user/newworker-hq fetch origin`, then `git -C /home/user/newworker-hq worktree add -b t/H3g-seen-and-claim /home/user/wt/H3g origin/main`, then `pnpm install --frozen-lockfile` and `uv sync --project services/record` in it. Work only there.
- Never `git stash` (all worktrees share one stash list): commit or copy instead. Commit early, once per step, plain messages that say what changed and why, ending with:
  ```
  Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>
  Claude-Session: https://claude.ai/code/session_016o35dVAdr5VaSqmBsCF456
  ```
- Never push, open a PR or merge. `git fetch` again before you finish; if `origin/main` moved, merge it and say so.
- Read this brief, the repository's `CLAUDE.md`, `docs/contracts/api.md` (`GET files`, `FileLine.reason`; `POST uploads/:id/finish`), `docs/contracts/data.md` ("Keys in `record.meta`", the row `sha256_claim`), `docs/contracts/intake.md` ("Where the files are kept", the `up/<upload id>` row), and `/mnt/project-files/hq-build/agent-rules.md`. `/mnt/project-files` is a slow network mount: read by exact path, never search it. Build from this brief alone.

## The rules

- `FileLine.reason`: "the upload's when it was refused, `seen` for a file the Brain already had, else the record's `meta.reason`".
- `record.meta.sha256_claim`: the hash the browser sent for a parts upload (64 small hex letters), written by the access service at `finish`, in the same piece of work that makes the record. The record service compares the hash it computes with it, and reads the R2 metadata (`x-amz-meta-sha256`) only for a record that has no such key. Never written to `record.sha256`.

## Steps

1. **The seen line** (`services/access/src/data/uploads.ts`, `dropLines`, the upload branch's select only): `case when u.state = 'seen' then 'seen' else coalesce(u.reason, r.meta ->> 'reason') end as reason`. Update the comment above it ("nothing else of it ... reason") to say the line carries the reason `seen`. The `problems` and `waiting` filters do not change (a seen line is neither).
2. **The claim, written** (`services/access/src/data/uploads.ts`, `keepFinished` only): `meta` becomes `{ file_name: u.name, sha256_claim: u.sha256 }` when `u.sha256` matches `/^[0-9a-f]{64}$/`, else `{ file_name: u.name }` as today. `record.sha256` stays null. Nothing else in the function.
3. **The claim, read** (`services/record/src/record_service/runner.py`): one helper `_claim_of(record, copy) -> str | None`: `record.meta.get("sha256_claim")` when it is a string of 64 small hex letters, else `copy.claim` (the R2 header, as today). Every place in `_first_read` (and the part path, if it reads `copy.claim`) that returns or passes `copy.claim` uses `_claim_of(record, copy)` instead. The check against the computed hash (`_write`, `hash_mismatch`) does not change. Update the docstrings that say the claim comes from the stored object.
4. **Tests**
   - `services/access/test/db/upload.test.ts` (add; Örnek files): a drop with one kept file and one `seen` file: `GET files?batch=` gives the seen line `reason: "seen"`, the kept line no reason; `filter=problems` leaves the seen line out. A parts upload finished: the record's `meta.sha256_claim` equals the hash sent at `POST uploads`, `record.sha256` is null; a one-call `POST files` record has no `sha256_claim`.
   - `services/record/tests/` (a unit test of `_claim_of`): the meta key wins over the header; a bad key (not hex, 63 letters, upper case, not a string) falls back to the header; neither gives None.
   - `services/record/tests_db/` (add to the test that covers a parts file and `hash_mismatch`, with its fake store): a record with `meta.sha256_claim` equal to the file's hash and no R2 header gets its `sha256` written; one with a different claim fails with `hash_mismatch` and `sha256` stays empty.
   - No fixed sleeps; nothing depends on the machine's speed.

## Do not

- Touch `db/migrations`, `docs/contracts`, `packages/contracts`, `db/probes`, or `apps/`. If you need one, stop and report it.
- Write the claim to `record.sha256`, trust it to name a stored file, or drop the R2 header path (records made before this task have no key).
- Change the seen, never-load or storage rules, `routes/api.ts` (H2 edits the upload handlers), or any other function in `uploads.ts`.
- Build SQL from text.

## Checks

- `pnpm with-db pnpm --filter @hq/access test:db`; `cd services/record && uv run pytest && uv run ruff check . && uv run mypy`; `pnpm with-db bash -c "cd services/record && uv run pytest tests_db"`; each pasted.
- `pnpm check` pasted whole. Locally pgvector 0.6.0 makes two `meaning-index-script` tests fail and stops the check before the leak probes: copy `/mnt/project-files/hq-build/check-db-local.ts` into the worktree's `scripts/` (never commit it), run it, and paste that too. CI is the judge.
- Report: one line per file, the checks with what they printed, whether B2bB was merged, what you did not do, and anything this brief did not expect.
