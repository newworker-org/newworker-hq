# C13: the contract PR of 8 Dec 2026, the full list

esad's yes, 8 Dec 2026: "yes on the contracts". Gathered by the C13 builder from hand-overs 11 to 14 ("Contract needs"), the briefs they name (W6, SL1, R4, S4, SW5b) and PR 214's body. Not from T3 (dropped) and nothing about Toplantı (skipped). T6's needs are new and esad has not seen them: not in this PR (listed at the end).

Split: **C13a** (branch `t/C13-contracts`): words in `docs/contracts/` and optional zod shapes in `packages/contracts`. No behaviour, no migration. **C13b** (branch `t/C13b-contracts-db`, from main, independent of C13a): new migrations 0028 to 0030, their probes and tests, and the words for them in `data.md`.

"Rows" says whether the change touches data rows that exist.

## C13a: words and shapes (no rows)

| # | Need | Source | Smallest change | Rows |
|---|---|---|---|---|
| 1 | Queue line: `headline`, `group`, `match: { noun, a: {name, source}, b: {name, source} }` instead of packing them into `title` with U+001F | hand-over 11 | `QueueLine` gains the three as optional (api.md C7, `queueLine` in api.ts). `title` stays | no |
| 2 | `claimSheet.claim.created_at` (date fallback for a clash with no file) | hand-over 11 | optional field, api.md C3 + api.ts | no |
| 3 | `changesBody.claim_id` (today a `[bilgi:<id>]` first line); `changeSetView.title` | hand-over 11 | two optional fields, api.md + api.ts | no |
| 4 | `GET find?q=&limit=8` returning `{ things, records }` for Git search | hand-over 11 | new row in api.md, `findReply` in api.ts | no |
| 5 | `liveStep.cost_usd` and tokens `null` for a role that may not see money | hand-over 11 | api.md Phase 1 + money rule C10: the service sends `null`; api.ts makes them nullable | no |
| 6 | `LiveStep` has no file name; the live read names no Brain | hand-over 11 | `LiveStep` gains optional `file: { id, name } \| null` (the step's record, only when its level is at most the reader's); words in api.md | no |
| 7 | A batch view has no `made_by` | hand-over 11 | `batchView` gains optional `made_by: { id, name } \| null` | no |
| 8 | The 202 of `POST research` says whether a round was already open (W5C race) | hand-over 12 | `202 { task_id, already_open? }`; api.md C5 | no |
| 9 | W6 need 1: a card field has no sources | W6 foot | `CardField.claims?: uuid[]` (at most 5), written by `research-close` | no |
| 10 | W6 need 2: the close is queued by code | W6 foot | worker.md `research-close` row; events.md one line | no |
| 11 | W6 need 3: whose work `grade.task_id` names | W6 foot | data.md "Grades" wording | no |
| 12 | W6 need 4: a round's close state | W6 foot | `ResearchRound.close?: { state, report_id }` | no |
| 13 | **W6 need 5: who marks a fact `seen_by = 'room'` (the room rule; blocks W6C and every share link)** | W6 foot, Q7 pick; hand-overs 12, 14 | data.md rule 5 + "Reports and outputs": at the close `research-close` marks the live facts that are checked or confirmed, level 2 or lower, in an area not `us_only` with floor 2 or lower, not `guess`/`idea`/`objection`, resting on a record of origin `crawl` or `lookup`; a person's approval of the room edition is the check. No migration: `hq_app` already writes `seen_by`, and the database already refuses the three kinds | no (code marks rows later, under W6C) |
| 14 | W6 need 6: the approve item of a room report | W6 foot | api.md C7 row: `approve` with `payload { report_id }`, `points_at { type: 'report', id }`; new code `409 room_report_stale` in `API_ERROR_CODES` | no |
| 15 | W6 need 7: who writes the room edition | W6 foot | data.md: "written by `reporter` at the close's ask" (twice) | no |
| 16 | S4 need 7 (= W6 code rule): no person in `shape`, `what`, `run` | S4 | worker.md `research-close` row | no |
| 17 | SL1 wording: the Sorter decides a dropped file's level after the Checker | SL1 need 1 | intake.md "Sorting" + worker.md `sorter` row | no |
| 18 | **SL1b: a person sees and corrects a file's level** | SL1 need 2 | `FileLine.level?`, `FileLine.level_by?`; `POST files/:id/level` with `{ level }` → `200 { level, level_by: "hand" }`, audit `file.level { from, to }`; `fileLevelBody`, `fileLevelReply`. No migration (the columns exist; `hq_app` writes `record.sensitivity`, `sorted_by`, `sort_conf`) | no (a person's press changes a row later) |
| 19 | R4: Bekleyen item "Bu site bu şirketin mi?" | R4, hand-over 13 | api.md C7 row (`approve`, `points_at.type = 'record'`, `payload { site }`), worker.md `research-close` row; `siteItemPayload` | no |
| 20 | S4 need 1: a Brain's links and revoke | S4 | `GET links` → `{ links: LinkView[] }` (newest 20); `POST /api/links/:id/revoke` → `{ link }`, audit `share_link.revoke`; `linksReply`, `revokeReply` | no |
| 21 | S4 need 2: a code for a rate limit | S4 | `429 too_many_requests` on `/api/p/*` in `API_ERROR_CODES` | no |
| 22 | S4 need 4: until when the page is open | S4 | `prospectPage.expires_at?` | no |
| 23 | S4 need 5: closing questions with their words | S4 | `prospectPage.questions?: { code, body }[]` (at most 50). `hq_share` already reads `question` of the shown sections | no |
| 24 | S4 need 6: a guest opens a report line's source | S4 | `GET /api/p/:token/claims/:id` → `{ short, body, record: { title, url, doc_date } \| null }`; `sharedClaimReply`. Read with the rights `hq_share` already has (claim, record columns granted in 0002) | no |
| 25 | SW5b: no kept bilgi sum per thing; a drop has no boşluk count | SW5b lane 1, hand-over 13 | words only in data.md "Counts": both stated as not kept, and why (a key per thing breaks `TALLY_ROWS_MAX`; a drop's holes are the Brain's, not the drop's). The screen shows the Map's `thing.claims` and no boşluk on a drop. A kept key waits for a design | no |

## C13b: migrations (with probes and tests)

| # | Need | Source | Migration | Rows |
|---|---|---|---|---|
| 26 | Trigger cost: `claim_level` only on the columns a level reads; `tally_claim_keys` inlined (no `SET`); `tally_claims_changed` counts only changed rows. Then the 3 s whole decide is asserted again in `queue-scale.test.ts` | PR 214 body, hand-overs 12, 13 | `0028_claim_trigger_cost.sql`: re-create the trigger `claim_level` with `update of …`; `create or replace` `tally_claim_keys` without `set search_path` (the probe p75 rule "fixed search path" needs a named exception: it is `language sql immutable` and reads no table); `tally_claims_changed` joins old and new on `id` and skips rows where none of the counted columns changed | no (functions and triggers only) |
| 27 | **The wake**: the record service's end of a fetcher task sets `wake_at = now()` on that Brain's queued `research-plan` root, so a failed read does not wait 90 s | hand-over 14 | `0029_fetcher_wakes_round.sql`: an `after update of state on task` row trigger, `security definer`, when a `fetcher` task leaves `running` for `done`, `failed` or `stopped`: `update task set wake_at = now()` on its Brain's `research-plan` roots (`parent_id is null`) that are `queued` with `wake_at > now()` | no (future rows only) |
| 28 | S4 need 3: a merged thing shows twice on the prospect's Map | S4 | **Left out**: probe p28 forbids `thing.merged_into` to a share link; needs a narrow function and its own review | no |
| 29 | S4 need 8: a lock leaves no trail | S4 | `0030_share_lock_audit.sql`: `share_unlock()` writes `audit` `share_link.locked` `{ tries }` in the statement that locks | no |
| 30 (left out) | `report_level` counts only linked facts, so a label thing's level is not in it | hand-over 12 | `0031_report_label_level.sql`: a report of scope `thing` is never below its thing's level (a thing that cannot be seen counts as 4); then the reports of scope `thing` are worked out again (`set local hq.all_brains = 'on'` first; a level only rises, frozen reports may rise) | **yes**: may raise `report.sensitivity` of existing thing reports |

## Gathered, not in this PR

- **T6 needs 1 to 4** (read of the switches, follow-ups for a paused worker, an archived Brain's open items, unarchive): new, esad has not seen them. In the PR body under "Not in this PR, for esad". T6 need 5 is code, not contract.
- **Tally keys `gaps:area:<code>` and `group:<type>:gaps`** (hand-over 11): a change to the count triggers and a recount of every Brain (rows of `tally`). Too large to review beside 26 in ten minutes; its own PR (C14) on top of 0028.
- **Hand-over 10's two** (Money rule 4's third case in words, `not_judged` as a step verb) and the older lists at the foot of `board.md` (waves 3 to 5): not in the lead's list for C13.
- S4 need 9: no change (the service and Cloudflare bound `share_open`).

## Result

C13a = PR 228 (`t/C13-contracts`), C13b = PR 229 (`t/C13b-contracts-db`). Item 30 (`report_level`) and item 28 (merged_into) moved to "not in this PR". Item 5 (`LiveStep.cost_usd` nullable) needed one line in `apps/hq/src/places/Live.tsx`.
