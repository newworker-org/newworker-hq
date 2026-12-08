# B1c review: the phase calls

Reviewer: a fresh Claude (Opus 5.5), 6 Dec 2026. Branch `t/B1c-phase-calls` (d667cd8) in `/home/user/wt/B1c`, against `origin/main`. Read: the brief, `CLAUDE.md`, `docs/contracts/api.md` ("Phases", sign-in rules), `db/migrations/0015`, `0019` (phase_event, its indexes, grants, trigger), and the whole diff. Nothing edited.

## What I ran

- `pnpm with-db pnpm --filter @hq/access exec vitest run test/db/phases.test.ts`: 15 passed (16.6 s), at-scale case included.
- `pnpm --filter @hq/app exec vitest run src/frame`: 5 files, 52 passed (the old `phase.test.tsx` cases and the new `phase-service.test.tsx`).
- `pnpm typecheck`: clean.
- Not run: the full `pnpm check` and `check-db-local.ts` (the builder must paste those).

## What holds

- Gates: forward `missing` is the unticked items of every gate from the current phase up to, not including, `to`, in `PHASE_GATES` order; backward is `[]`; same phase is 400; skips allowed. Matches the contract (moves are not blocked by a gate: the contract records what is missing, it does not refuse).
- One piece of work: `movePhase` locks the Brain row (`for update`), updates `brain.phase` and inserts the move row in one transaction; the test with a refused note shows the phase unchanged.
- Two moves at once are serialised by the row lock; the test shows the second's `from` is the first's `to`.
- Idempotent hand ticks: the row lock plus the latest-event read means a repeated tick or untick writes no row.
- The seal: every phase_event read and write is inside `inBrain`; the cross-Brain test passes; `hq_app` cannot update or delete (test).
- SQL: parameters only. The one text join is the constant `" for update"` (no value), inside `src/data/`.
- Roles: `api.md` (line 15, line 138) says only `founder` and `engineer` can sign in in v1 (`guest` gets `403 not_on_the_list`; there is no customer role in `PERSON_ROLES`). So "any signed-in person" is newworker staff today, which meets the ruling "phases for newworker only". No role check is needed now; see note 8.
- The lateral read (`unnest` + `cross join lateral ... limit 1`) in place of the brief's `distinct on`: same answer, and a per-item index probe on `phase_event_item` (the explain in the at-scale test shows it). Acceptable, arguably better at scale.
- Screen: no tick/move while the read is missing or failed (only squares and name); the bar's phase source is drawn only when `brain.phase && !their` (never in Onlar); move invalidates `["brains"]`, which covers the card (`["brains", slug, "card"]`) and phase keys; Turkish dates via `AYLAR`. No new styles, so no token questions.

## Findings

1. **Should fix: `409 brain_archived` cannot be reached for a real archived Brain.** `services/access/src/data/phases.ts:134-135` and `:165-166` test `phase === null` (→ `not_found`) before `state === 'archived'`. An archived Brain gets `phase = null` at birth (`PHASE_OF_STATE.archived`, and 0015's backfill), and no route changes a Brain's state later, so every archived Brain answers 404 to both writes. The 409 tests pass only because they set `state = 'archived'` with `phase = 'P0'` as the owner, a row the app never makes. Fix: in `tickItem` and `movePhase` check `state === 'archived'` before the null-phase check (keep 404 for no Brain and our own Brain); add a test with `phase null, state archived` → 409 on both writes. `GET phase` may stay 404 for it (report to the coordinator as the brief says).

2. **Should fix: `systemTick` is not serialised.** `phases.ts:196-213` reads the latest event and inserts without locking the Brain row, unlike `tickItem`. Two jobs ticking the same auto item at once (e.g. two drops settling together for `p3-yukleme`) both see "not ticked" and write two tick rows; it also writes on an archived Brain and does not check the Brain exists (only the FK and the own-Brain trigger catch those). Fix: `select state, kind from brain where id = $1 for update` first; return `false` (or throw) when archived; add a concurrent `Promise.all` test of two `systemTick` calls → one row.

3. **Should fix: no concurrent double-tick test.** The brief's "a double click is not two rows" is tested only sequentially (`phases.test.ts`, "the same tick twice is one row"). The lock makes it true, but nothing would catch its removal. Add `Promise.all([tick(on:true), tick(on:true)])` → one row.

4. **Note: the at-scale explain checks a copy of the SQL, not the real one.** `test/db/phases.test.ts` (the `plan(...)` calls near the end) restate the lateral and the moves query by hand. If `latestOf` or the moves read in `phases.ts` change, the explain still passes. Better: export the two SQL texts from `phases.ts` and explain those. The printed timing did not show in my run (vitest output quiet); the builder's report must carry it.

5. **Note: ties in `at`.** The latest event is `order by at desc, id desc`; `id` is a random uuid, so two events in the same microsecond are ordered by chance. With `clock_timestamp()` and the row lock on hand ticks this is near impossible; with finding 2 unfixed a system tick and a hand untick could tie. No change needed once 2 is fixed.

6. **Note: a failed write is silent.** `apps/hq/src/frame/PhasePanel.tsx:83,91` swallow every error (409, 401, 500). The brief allows it ("no new error design"), and the box falls back to the service's state after the refetch; but after a failed move the confirm window closes and the phase simply does not change, with no word. Worth a line for the lead; not for this job.

7. **Note: the phase is asked for on sector Brains too.** `BrainBar.tsx:129` draws `PhaseOfService` for any Brain with a phase; a sector Brain is born at `P0`, so the service answers it with the P0 gate (a prospect's edition, a meeting). The contract allows it (only our own Brain is excluded). Lead's call whether a sector Brain should show phases at all.

8. **Note: no role check, by contract.** Fine for v1 (see "Roles" above). When a customer or guest role can sign in, these three calls need a role check; `api.md` should then name it. Also no route test for `401` and `403 cross_site` on the new paths; the shared guards cover them, so this is only a note.

9. **Note for the coordinator (as the brief asked):** `GET phase` answers 404 for a company Brain whose `phase` is null (any archived Brain), which `api.md` names only for our own Brain; and a repeated tick or untick writes no second row.

## Verdict

Sound and close to the brief: gates, the single piece of work, the move race, the seal and parameters are right, and tests pass. Merge after findings 1 and 2 (small, in `phases.ts`) with their tests, and 3. The rest are notes.

Counts: 0 must fix, 3 should fix, 6 notes.
