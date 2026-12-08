# Review: G6, contract PR 3 (branch `t/G6-contract-3`, PR 162)

Reviewer: a fresh reader of the brief (`briefs/G6.md`, late additions 21 and 22 from the "Contract needs" of A1, A2 and A3) and the diff `origin/main...origin/t/G6-contract-3` (21 commits, `dfc2843`).

What holds, checked:
- Only new migrations (`0024` to `0027`), renumbered after the cut of change 1. No old migration is edited. Each starts with `set local hq.all_brains = 'on';` once. Change 1 is not in the diff: no `record_sha256_kept`, no grant on `removed_at`, no `file_back`, `keepFile` untouched, `record_brain_id_sha256_key` still named in api.md and intake.md, A3's need 1 left out too.
- Files outside the contract folders: `config/models.yaml` (one route, allowed by change 10) and the `PROBES` count in `scripts/check-db.ts`. Nothing else.
- Probes p458 to p474, `PROBES = 474`, no probe removed or renumbered. The only removed line in `seal.sql` is p80's expected list, and the new list is the old one plus `upload_replaces_same_brain` and nothing else (checked by string). The two grown assertions in `schemas.test.ts` are honest: 13 to 14 routing jobs with a new `toContain("fix")`, and `PII_KINDS` gains `card`. `api.test.ts` and `tally.test.ts` only add assertions.
- The three record triggers and `tally_counts` in 0027 are the bodies of 0021 and 0022, word for word, plus the one Brain-scope branch (checked by diff).
- Grants: `hq_app` gets `update (hold_level3)` only. `hq_ingest` and `hq_share` keep their column lists on `brain` and nothing on `upload`.
- Every field added to an existing reply is `.optional()`, with its change and its job named. The zod shapes, `tables.ts`, `checks.ts` and the pages agree. `packages/contracts` unit tests (114) and `tsc --noEmit` pass on a copy of the branch.
- **CI did not run** on this branch or on PR 161: both check runs end at once with "The job was not started because recent account payments have failed". No `pnpm check` result exists outside the builder's own machine.

## Findings

1. **must-fix**: `packages/contracts/src/api.ts` lines 61 to 89, `API_ERROR_CODES`. api.md line 365 names `409 too_many_fixes` and `409 storage_full` as the new error codes of Phase 6, but neither is in `API_ERROR_CODES`, which `apiError` (`z.enum(API_ERROR_CODES)`) checks. B10B, and later the storage job, would answer a code the contract's own shape refuses: the screen's parse of the refusal fails, and each job needs the contract change this PR was meant to make. Fix: add `// Phase 6 (contract PR 3)` then `"too_many_fixes"` and `"storage_full"` to the list, with one test that `apiError` takes both.

2. **must-fix**: `docs/contracts/events.md` line 89, "Hold back level 3". "Every model call states the highest level of the Brain text it carries, and the wrapper refuses a call whose level is 3 or more." It does not say what happens to a call that states no level, which is every call today. A builder can read a missing level as 0, so every caller that is not yet updated would send level 3 text from a held Brain. That fails open on the one thing the switch exists for. Fix: add one sentence: "A call that states no level is taken as level 4: in a held Brain it is refused (`held_back`) like any other." Add one test line under the switch's required tests: "a call with no stated level in a held Brain is not sent."

3. **should-fix**: `docs/contracts/api.md` line 384, `POST privacy`. The page does not say who may set the switch. Turning it off sends level 3 text to a provider again, so it should not be open to any signed-in person by default. Fix: name who may set it (for example "a person of level 4, else `403 not_allowed`"), as the lead decides, and add `403 not_allowed` to the refusals. One more note: "Setting what is already set writes the line again" is the builder's own rule, not the brief's. Keep it only if the lead agrees.

4. **should-fix**: `db/migrations/0025_sheet_queue_reads.sql` line 9, and 0026 and 0027. The comment says each index takes "a short write lock". A plain `create index` blocks every write to `claim` and `passage` for as long as the build takes, and the runner holds every lock until the whole migration commits. On a large `passage` table that can take minutes, not a moment. 0026 also rebuilds three checks, and `add constraint ... check` scans all of `run_step` under an exclusive lock. 0027 ends with `tally_rebuild` of every Brain in the same transaction. None of this is wrong to do, but the files must say it plainly. Fix: change the comments to "writes to claim, passage, queue_item (0025), run_step, upload, record_part (0026) and the counts (0027) wait until the migration ends; on a large Brain, run it at a quiet hour", and add the same line to `data.md`'s Contract PR 3 section.

5. **should-fix**: `db/migrations/0024_upload_replaces_name.sql` line 15, `upload_replaces_same_brain`. The key has no `on delete` rule and no index. (a) When the erase right deletes one removed record (the path of p447) that a newer upload `replaces`, the delete is refused with `23503`. Nothing on the pages tells the erase to clear `upload.replaces` first, and a replaced file is exactly the one that gets removed and then erased. (b) Every delete of a record scans all of `upload` to check the key. Fix: `on delete set null (replaces)` (PostgreSQL 15 or later; else say in `data.md` that the erase right clears `upload.replaces` before it deletes a record), plus `create index upload_replaces on upload (brain_id, replaces) where replaces is not null;`, and one probe that the erase of a replaced record passes.

6. **should-fix**: `docs/contracts/api.md` line 396, Storage. Two places a builder could get wrong. (a) "Past its allowance" should be the rule as written in code: refused when `used_bytes + bytes > STORAGE_ALLOWANCE_BYTES`, so a file that exactly fills the allowance is taken and `level` then reads `full`. (b) Removed files keep counting until the Brain is erased, so Kaldır never frees space and a full Brain takes no new file short of erasure. That follows from the brief, but the Storage section should say it in one sentence, so the screen job does not promise "remove files to make room".

7. **should-fix**: `docs/contracts/intake.md` line 70, "Personal data (F3)". The old sentence "A passage with a span is level 3 or more, so a share link and a room edition never get it" was kept, and the new one starting with the same words follows it, so the paragraph says it twice. Fix: delete the old sentence (the new one covers it).

8. **should-fix**: probe and test labels say more than they check. `db/probes/seal.sql` line 2802, p466 "the record service and a share link cannot read it" runs as `hq_ingest` only (p467 covers the share link): change the label to "the record service cannot read or set it". Line 2833, p472 "... and a copy that is set later is counted then" checks only the bytes change, and the later `storage_key` is proved only through p473's agreement: change the label, or add a probe whose expected value is 6500 after the `storage_key` update. `packages/contracts/test/db/tally.test.ts` line 282 says "the erase right deletes it" but deletes as the owner: run it as `hq_maint`, or change the words.

9. **should-fix**: the commits are not in the brief's order (2, 3, 4, 8, 9, 11, 13, 12, 14, 15, 10, 5, 6, 7, 16 ...). Each commit still holds one change, so this does no harm to the code, but the brief asked for this order. Say so in the PR body rather than rewrite the history.

Closing: merge after fixes (1 and 2 first; and only once CI has actually run `pnpm check` green, since neither branch has a CI result).

---

## PR 161: `t/ci-main-fix` (the round-cap test)

Diff: `services/access/test/db/rounds.ts` only. `fake.waitsMs = 60` becomes a `fake.during` hook that holds each sent call until `fake.sent.length >= 3` (at most 10 s), and the later `fake.waitsMs = 0` becomes `fake.during = null`. No assertion changed or was removed: still 3 ok, 1 refused with `why: "cap"` and the round named, `roundSpend <= 0.0025`, one `spend` item, a second refusal adds none. `fake` is made fresh in `beforeEach`, so a hook left behind by a failed test cannot leak into the next one.

Does it still prove the cap under a real race? Mostly. If the cap were broken, all four calls would be sent, three would be released, and `toHaveLength(3)` would fail, so a broken cap is still caught. Two faults:

1. **should-fix**: `rounds.ts` lines 539 to 542. The hook releases the holds when the three calls that pass are *sent*, not when the fourth call has been *refused*. If the round call that should be refused is the slowest to reserve, it can still reserve after the other three were released and settled at their small real cost, fit, and make four that pass on a correct cap: the same flake as before, in a narrower window. The old fixed 60 ms at least held that long, while the new hook can release sooner. Fix: release on the refusal itself. Use a gate, `let open!: () => void; const gate = new Promise<void>((r) => (open = r)); fake.during = () => Promise.race([gate, sleep(3_000)]);`, and wrap each call as `callAs(...).then((o) => { if (!o.ok) open(); return o; })`. All four reservations are then decided while both holds stand, whatever the order. A broken cap still fails: no refusal comes, the gate times out, four pass.
2. **should-fix**: same lines, the 10 s safety limit. The access tests run with vitest's default 5 s `testTimeout` (no config sets another), so if fewer than three calls are ever sent, the test dies on the timeout before the limit is reached, and the run shows a timeout instead of the failed assertion. Fix: a limit of 3 s, or give this `it` its own timeout of 15 s.

No CI result exists for this branch either (the same billing stop).

Closing: merge after fixes.
