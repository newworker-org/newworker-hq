# Second review of PR 189, `t/W5A-one-round`: the fix round only

The fix commits read here are e0d2312, e913703, d9a51f2 and c1e232e, as `git diff 8c32c22 c1e232e`. The merge commits from main are left out. Nothing was run and nothing was changed. The PR body has no "Review fixes" section, so the fixes were read from the commit messages.

## Must-fix

None.

## Should-fix

None.

## Could

1. could: `services/access/test/db/rounds.ts`, the scale test (c1e232e). The timed run now comes after one run of the same statement on the same connection, so the 20 ms bound measures a warm run. node-postgres sends unnamed statements, so the second run is still planned again. Only the connection, the catalog cache and the shared buffers are warm. The bound is unchanged, and the plan check (`task_round`, no `Seq Scan on task`) is still the real guard. This is acceptable. If wanted, say in the comment that the first run warms the connection.

## The first review's findings

1. Should-fix 1 (two starts at once lost their card coverage) is fixed in e0d2312. Both starts in the "two starts at once" test now send card fields, `"Örnek bir"` and `"Örnek iki"`. The test checks four things:
   - the stored card parses as a `CompanyCard`;
   - the note that was kept is one of the two, read from `passage` (`startRound` writes the note's text there in the same transaction);
   - the `ours` labels are exactly `[want]`, the label sent with the kept note;
   - the note, task and audit counts stay at 1.

   If the open-round check were moved after the card write, both labels would be stored and `toEqual([want])` would fail. So the test would catch the fault it was asked to cover.
2. Could 2 (the test timed its own copy of the SQL) is fixed in e913703. `OPEN_ROUND_SQL` is exported from `research.ts`. `startRound` and the scale test both use it, and the parameters are unchanged (`brain.id`, `ROUND_WORKER`).
3. Could 3 (a misplaced comment) is fixed in d9a51f2. The comment now sits above the `update` it explains.
4. Could 4 (a stuck root round blocks every new start) was left for W5C/W6, as the first review proposed.

## What was checked

- No existing test was loosened, flipped or removed. The added test lines only add assertions. The scale test keeps its plan assertions and its 20 ms bound.
- The diff touches no file in `db/`, `docs/contracts`, `packages/contracts` or `config/`.
- The SQL still takes parameters only.
- Sample names start with "Örnek".
- `OWNER_URL` and `pg` are imported from what the other tests already use. The test's client is closed in a `finally`.

merge as it is
