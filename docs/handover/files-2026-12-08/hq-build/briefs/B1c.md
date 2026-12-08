# B1c. The phase calls: read the ticks, tick by hand, move a phase

Written 6 Dec 2026 for the v1 lead (hand-over 5, phase two). Builder: Sonnet. Size S. Repository: newworker-org/newworker-hq. Worktree `/home/user/wt/B1c`, branch `t/B1c-phase-calls`, from `main` (9d1c474 or later; PRs 141 to 144 may have merged: merge `main` again before you finish). Read this brief, the repository's `CLAUDE.md`, `docs/contracts/` and `/mnt/project-files/hq-build/agent-rules.md`. Build from this brief alone.

## Why

B1b drew the phases in the Brain bar (six squares, the gate's list, "elle" ticks, "Sonraki faz", the picker, the confirm window with what is missing), but the service had no call, so the screen shows only the squares and the name (B1b review, point 3). G5 fixed the three calls in the contract. B1c builds them in the access service and plugs the screen into them. Phases are seen and changed only by newworker; the screen already hides them in Onlar.

## The contract you build to (approved in G5; do not change it)

- `docs/contracts/api.md`, Phase 5, "Phases" (paths under `/api/brains/:slug/`):
  - `GET phase` → `200 { phase, items, moves }`: the items of the **current phase's** gate, each `{ id, auto, exam, tick: { by: { id, name } | null, at, source } | null }`, `tick` the latest tick (an untick clears it), `by` null when the system ticked it; `moves` the newest 20, newest first, `{ id, at, from, to, missing, by, note }`. Read through `phase_event_item` and `phase_event_moves`. P5 has no gate: `items` empty. Our own Brain: `404`.
  - `POST phase/ticks` with `{ item, on, note? }` → `200 { item }`: one `tick` row (`on: true`) or `untick` row (`on: false`), by the person. Only an `auto: false` item. `400 bad_request` (unknown item, auto item, `on` not a boolean, note over 500). `404`. `409 brain_archived`.
  - `POST phase/move` with `{ to, note? }` → `200 { phase, missing }`: sets `brain.phase` and writes one `move` row **in the same piece of work**, with the items of every gate it crosses that have no tick. Skips and moves backwards are allowed; backwards leaves none missing. `400 bad_request` (the same phase, not a phase, note over 500). `404`. `409 brain_archived`.
  - Phase 5 rules: every write can answer `403 cross_site` (the app's same-origin guard already does this), `401` when not signed in.
  - "A system tick is written by the access service with no person and a `source` (`{ code, id }`)." Which job writes which tick is the lead's call (below).
- `docs/contracts/data.md`, "Phases, steps and the reads of contract PR 2": `phase_event` (`kind` tick, untick, move; `item`; `from_phase`, `to_phase`; `missing`; `person_id`; `source`; `note` ≤ 500). Only added: `hq_app` has select and insert, never update or delete. A trigger refuses a row for our own Brain (`23514`). `brain.phase`: `hq_app` may update `phase` (0015).
- `packages/contracts`: `PHASE_GATES`, `PHASE_GATE_ITEMS`, `PHASE_NOTE_MAX`, `PHASES` (`values.ts`); `phaseReply`, `phaseItem`, `phaseMove`, `phaseSource`, `tickBody`, `tickReply`, `moveBody`, `moveReply`, `PHASE_MOVES_SHOWN` (`api.ts`). `tickBody` already refuses an auto item and an unknown one.

Do not touch `db/migrations`, `docs/contracts`, `packages/contracts`. If you need a change there, stop and report it.

## What exists (paths)

- Nothing in `services/access/` reads or writes `phase_event`. `brain.phase` is read by `src/data/brains.ts` (`brainCompanyCard`, `GET card`) and set at birth (`PHASE_OF_STATE`).
- Routes: `services/access/src/routes/api.ts` (`slugOf`, `notFound`, `badRequest`, the `small` body limit, `GET card` and the research routes as patterns). Data: `src/data/index.ts` (the one data module; `work`, `inBrainOf`), `src/data/tx.ts`.
- Screen: `apps/hq/src/frame/PhasePanel.tsx` (`PhaseSource = { ticks, tick?, move? }`, `PhaseSourceProvider`, `PhaseBits`; the full panel appears only when the source has both `tick` and `move`), `apps/hq/src/frame/phases.ts` (`GATES` with the words, `Ticks = Record<id, { by: "system" | "hand"; note }>`, `missingFor`), `apps/hq/src/frame/BrainBar.tsx` (`<PhaseBits brain={brain} />`, no source, not in Onlar), `apps/hq/src/api/client.ts` (`api.card` as a pattern), `apps/hq/src/api/queries.ts` (`cardQuery`). Tests: `apps/hq/src/frame/phase.test.tsx`, `gates.test.ts`, `apps/hq/src/api/client.test.ts`.
- DB tests: `services/access/test/db/support.ts` (`harness`, `addPerson`, `asOwner`, `brainRow`, `unique`); route tests like `test/db/brains.test.ts`, `server.test.ts`. No model is called anywhere in this task.

## Exact changes

### The service

1. **`src/data/phases.ts`** (wired into `Data` in `src/data/index.ts`; each function one piece of work through `inBrainOf`, so the Brain is named and the seal holds):
   - `phaseView(tx, slug)` → `null` when no such Brain, when it is our own Brain, or when its `phase` is null (an archived Brain from before 0015 has none; answer 404 and say so in your report); else `{ phase, items, moves }`:
     - items: `PHASE_GATES[phase]` (none for P5). Their latest events in one keyed read: `select distinct on (item) item, kind, at, person_id, source from phase_event where brain_id = $1 and kind <> 'move' and item = any($2::text[]) order by item, at desc, id desc` (`phase_event_item`). `tick` is set only when the latest is a `tick`; `by` joins `person (id, name)`, null for a system tick.
     - moves: `where brain_id = $1 and kind = 'move' order by at desc, id desc limit 20` (`phase_event_moves`), `by` joined likewise.
   - `tickItem(tx, slug, personId, { item, on, note })` → `not_found | archived | { item }`. Lock the Brain row (`select phase, state, kind from brain where id = $1 for update`). `state = 'archived'` → `archived`. Read the item's latest event; **if it already is what was asked (ticked and `on`, or not ticked and `!on`), write nothing** and answer the item as it stands (a double click is not two rows). Else insert one `tick` or `untick` row with `person_id` and `note`. An item of any phase's gate may be ticked, not only the current one (a skip reads earlier gates).
   - `movePhase(tx, slug, personId, { to, note })` → `not_found | archived | same | { phase, missing }`. Lock the Brain row as above; `to = phase` → `same`. Forward: `missing` = every item of the gates of the phases from the current one up to, not including, `to` (`PHASES` order) whose latest event is not a `tick` (one keyed read as in `phaseView`, item order as in `PHASE_GATES`). Backward: `missing = []`. Then `update brain set phase = $2 where id = $1` and insert the `move` row (`from_phase`, `to_phase`, `missing`, `person_id`, `note`), same piece of work. `state` is not changed (data.md: nothing reads phase in its place).
   - `systemTick(tx, brainId, item, source: { code, id })`: for an `auto: true` item only (throw otherwise); writes a `tick` with `person_id` null and `source`, unless its latest event is already a tick. No route calls it. It is the one function later jobs call (below).
2. **Routes** in `src/routes/api.ts`, in the Phase 5 part, signed-in only, with the `small` body limit on the two writes:
   - `GET /brains/:slug/phase` → `phaseReply.parse(...)`, or `404`.
   - `POST /brains/:slug/phase/ticks`: body through `tickBody.safeParse` (a body that is not JSON is `400 bad_request`) → `tickReply.parse({ item })`; `404`; `409 { error: "brain_archived" }`.
   - `POST /brains/:slug/phase/move`: `moveBody.safeParse`; `same` → `400 bad_request`; `404`; `409 brain_archived`; else `moveReply.parse(...)`.
   Moments as ISO text, as the other replies do.

### The screen (`apps/hq/`)

3. `src/api/client.ts`: `phase(slug)` (GET, `phaseReply`), `tick(slug, body)` (POST `phase/ticks`, `tickReply`), `move(slug, body)` (POST `phase/move`, `moveReply`), with the same slug guard as `card`.
4. `src/api/queries.ts`: `phaseQuery(slug)` (key `["brains", slug, "phase"]`), read from the service in development too (no sample).
5. `src/frame/PhasePanel.tsx`: a hook `usePhaseSource(brain)` that builds a `PhaseSource` from `phaseQuery`: `ticks` from the items with a tick, `{ by: tick.by ? "hand" : "system", note }` where `note` is `elle · <name> · <d MMM>` or `sistem · <d MMM>` (Turkish month, as the screen writes dates elsewhere); `tick(item, on)` posts and then refetches the phase; `move(to)` posts `{ to }` and then invalidates `["brains"]` (the bar's phase comes from the Brain's card), the card query and the phase query. While the phase read has failed or not arrived, the source has no `tick` and no `move`, so the bar shows only the squares and the name, as today. A failed write leaves the box as the service says after the refetch; no new error design.
6. `src/frame/BrainBar.tsx`: pass `source={usePhaseSource(brain)}` to `PhaseBits` (still never in Onlar, still nothing when `phase` is null).
7. Update the comments in `PhasePanel.tsx` and `phases.ts` that say the service has no call. Keep `GATES` words; `gates.test.ts` still holds ids and flags equal to `PHASE_GATES`.

## Tests

- Service, DB (`services/access/test/db/phases.test.ts`; no money, so a file of its own is fine), made-up "Örnek" Brains and people:
  - `GET phase` of a P0 Brain with no events: three items, no ticks, no moves. After a hand tick: the item has `by` the person; after an untick: `tick` null again; a system tick (`systemTick`) shows `by: null` and its `source`. P5: `items` empty. Shapes through `phaseReply`.
  - Our own Brain: 404 on all three calls. An unknown slug: 404. A Brain with `phase` null: 404.
  - Ticks: an auto item, an unknown item, `on: "yes"`, a 501-character note, a body that is not JSON → 400; archived → 409; the same tick twice → one row; `hq_app` never updates or deletes a row (count rows before and after).
  - Move: P0 → P1 with one hand item ticked lists the two others as `missing` in the reply and in the row; P0 → P3 lists the unticked items of P0, P1 and P2 in gate order; P3 → P1 has `missing` empty; P2 → P2 is 400; `to: "P9"` is 400; archived → 409; `brain.phase` and the move row change together (make the insert fail, by a note the check refuses through a direct call to `movePhase`, and see the phase unchanged).
  - Two moves at the same moment on one Brain: both answer, two move rows, and the second's `from` is the first's `to` (the row lock).
  - The seal: a request on Brain A never reads Brain B's events (plant B's tick on the same item id; A's item stays unticked).
  - **At scale**: one Brain with 10,000 tick and untick rows over its items and 2,000 moves, beside 50 other Brains with the same: `GET phase` reads at most the gate's items plus 20 moves (show with `explain (analyze)` that it uses `phase_event_item` and `phase_event_moves`). Print its time in your report.
- Screen (`apps/hq`, Vitest and Testing Library, `fetch` mocked as `client.test.ts` does): the client builds the three paths and refuses a bad slug; with the phase read answering, the bar shows the "Sıradaki" button and the panel; an "elle" box posts `{ item, on }`; "Yine de geç" posts `{ to }` and refetches the Brain list; with the phase read failing, only the squares and the name. The existing `phase.test.tsx` cases keep passing.

## Checks to run

`pnpm typecheck`, `pnpm --filter @hq/access test`, `pnpm with-db pnpm --filter @hq/access test:db`, `pnpm --filter @hq/app test`, then `pnpm check` in full. Known: on the local pgvector 0.6.0 two `meaning-index-script` tests fail and `pnpm check` stops before the leak probes; that is expected and not yours. Then run past them with `/mnt/project-files/hq-build/check-db-local.ts` (copy it into the worktree's `scripts/`, never commit it) and paste its end. Paste what each printed. This task does not touch `src/model/`; the measure guard in `test/db/model.test.ts` must pass unchanged.

## Not to do

- No caller of `systemTick` in this task. Who writes each auto tick is the lead's call; the plain list for the board: `p0-dis-beyin` when the prospect's edition is approved and frozen (W6); `p0-not` when a meeting record is kept (B7); `p1-hesap` when the customer's accounts are opened (no job yet); `p2-paket` when the first file of the Brain is read (B2b); `p3-yukleme` when a drop is settled and frozen (B2b); `p3-sorular` when 10 Ask questions have answers (lead to define the count's source); `p4-sinav` when the Brain's exam run passes (B9). Put this list in your report, not in code.
- No "missing items follow the Brain as open items" (B1b's words): the contract has only `missing` on the move row. No Bekleyen item for them.
- No change to `brain.state`, to the share link, or to Onlar. No new design: the panel, confirm window and words are B1b's.
- No role check beyond "signed in": the contract gives none. If a customer role can sign in today, say so in your report.
- No SQL outside `src/data/`; parameters only.

## Contract needs

None. Two things to report for the coordinator, no change needed to build: `GET phase` answers `404` for a company Brain whose `phase` is null (an archived one from before 0015), which api.md names only for our own Brain; and a repeated tick or untick writes no second row (api.md says "one row"; the reply is the same).

## Shared with T7

`services/access/src/routes/api.ts` and `src/data/index.ts` (both add to them). Merge `main` before you finish and keep both sides.

## Done means

The three calls answer as the contract says, ticks and moves are rows of `phase_event` written in one piece of work with the phase, the bar's phase panel works against the service, the checks pass except the known two. Commit with plain messages ending:

```
Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_016o35dXTDZWm6yzhMNTas4X
```

Report: files in one line each, the at-scale time, anything the task did not expect.
