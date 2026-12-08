# Review of T6 lane A, the three calls (branch `t/T6A-calls`, PR 224)

Read against `briefs/T6.md` lane A, `CLAUDE.md` and `design/README.md`. Diff `origin/main...origin/t/T6A-calls`, 3 commits, 10 files, all inside the lane's list plus its tests and `vitest.config.ts`. Nothing was run.

What holds:
- `data/switches.ts`, `data/archive.ts`: the statements are the brief's, parameters only (the handover goes in as `$2`), fixed audit words, no Brain words. `archiveBrain` locks the Brain, answers `{ stopped: 0 }` and writes nothing when it is already archived, does not name `phase`, touches only `queued` and `waiting` of its own Brain. Both run in `workAgain` (`data/index.ts` 819 to 831), so a deadlock with the loop is retried from the first statement.
- Double press and two people at once: the second archive waits on `for update`, then sees `archived` and writes nothing; both answer the same card. A second pause is an idempotent upsert.
- `routes/workers.ts`: the name shape is checked before any statement; `parser` and `fetcher` come from `platform.teams` steps with `service: record`; unknown names are `404`. `routes/archive.ts`: bad slug `404`, `own` `403 not_allowed`, the card read after the write and parsed through `archiveReply`. Mounted after the sign-in beside `privacyRoutes`; `cross_site` comes from `app.ts` and is tested.
- No contract file, migration, probe or `services/record` file touched. No existing test changed.
- `vitest.config.ts`, two lines: `workers-switch.test.ts` joins `OWN_DATABASE` (a pause of `reader`/`checker` holds back those workers in every Brain, so beside other files it would change their takes; this is exactly the file's own rule) and `archive-scale.test.ts` joins `ALONE` (a wall-clock budget over 225,000 planted tasks). Both are honest and needed; neither hides a test.

**Does an archive really stop a share link?** Yes, at once. Every guest request first runs `share_unlock()` in its own transaction, and the page's read goes through `share_link_id()`, `share_brain()`, `share_brain_kind()` and `share_sections()`, and the row rule `brain_share` through `share_brain()`. All five (migration 0017, 347 to 403) join `brain` and require `b.state <> 'archived'`. The guest work is `read committed` and nothing is cached in `routes/share.ts`, so the first request after the archive commits gets `none`, which the route answers `404`; a request whose unlock passed just before gets `null` from `share_brain()` in its read and also answers `none` (`data/guest.ts` 325 to 341). The archive call sets exactly that column and commits. The seal probe p85 (`db/probes/seal.sql` 317) and `test/db/share.test.ts` 407 ("its Brain archived: 404") already pin the database side with a hand-written `update`. What is missing is only the end-to-end proof through the new call (finding 1).

Findings:

1. **should-fix**, `services/access/test/db/archive.test.ts`, after line 93: the brief's test "with `GUEST_DATABASE_URL` set, a link of that Brain that unlocked before answers `404` after" is not written. Behaviour is right (see above), but nothing ties the new call to the share door: a later change to `archiveBrain` (say, a flag column instead of `state`) would pass every test in this PR and leave links reading. Smallest fix: one `it` that builds the link and harness as `test/db/share.test.ts` does (`simple()`, `page()`, guest pool from `GUEST_DATABASE_URL`, skipped as that file skips when it is unset), asserts the page `200`, calls `POST /api/brains/:slug/archive`, then asserts `unlock` and `page` `404`.

2. **should-fix**, `services/access/test/db/workers-switch.test.ts` 169 to 181: the pause budget of 20 ms is asserted in a file of `OWN_DATABASE`, which runs beside the whole suite on 4 cores. By the rule at the head of `ALONE` in `vitest.config.ts`, a budget whose measure under load comes within half of it belongs in `ALONE`. The PR does not say what the pause measured in a whole run. Smallest fix: read the printed `pause:` line from one whole `pnpm check`; if it is over 10 ms, move this one `it` into a small file listed under `ALONE` (the rest of the file stays in `OWN_DATABASE`).

No must-fix. No leak between Brains, no lost or double write, no rule of `CLAUDE.md` broken, nothing on screen in this lane.

merge after fixes
