# Contract 5: what the HQ screen asks the access service

The screen (`apps/hq`) talks only to the access service, under `/api`. Both sides use the shapes in `packages/contracts/src/api.ts`. A change here goes through the coordinator, like every contract.

## Rules

- JSON in, JSON out. Dates are text: a day is `YYYY-MM-DD`, a moment is ISO 8601.
- The session is a cookie the browser sends by itself. The screen never holds a token.
- Every answer that is not a success has the same shape: `{ "error": "<code>" }`, with an optional `message` for a person. Codes are fixed words in `snake_case`. The screen decides what to show from the code, never from the message.
- A Brain is named by its `slug` in an address, never by its id. A slug is small letters a to z, digits, and single dashes between them.
- No sign-in can arrive in two more ways than `401 not_signed_in`: a `401` with any other body, or a redirect to another site (Cloudflare's sign-in page). The screen treats both as `not_signed_in`.
- A Brain the person may not see answers `404 not_found`, the same as one that does not exist.
- A call that changes something (every method but `GET`, `HEAD` and `OPTIONS`) must come from the HQ's own pages. `Sec-Fetch-Site` must be `same-origin`; `same-site`, `cross-site` and `none` are refused. When a browser does not send it, `Origin` must be the service's own. A call with neither is refused. Every refusal is `403 cross_site`, and it comes before the sign-in check. Every such call can answer it, so the table below does not repeat it.
- A fault in the service answers `500 server_error`, with no details. The details go to the service's log.
- In phase 1 a person with the role `guest` cannot sign in: `403 not_on_the_list`. Guests read only through a share link. Nothing in phase 1 limits what a signed-in person sees, so a guest let in would see every Brain.
- An e-mail address is kept and compared with A to Z in small letters and no spaces. The database refuses any other form, so there is one person per address.

## Phase 1

| Call | Success | Refusals |
|---|---|---|
| `GET /api/health` | `200 { ok: true }` | none. No sign-in needed |
| `GET /api/me` | `200 { person, own_brain }`. `own_brain` is `{ slug, name }` of the one Brain of kind `own`, or `null`. Home then reads only `GET /api/brains/:slug` | `401 not_signed_in`: no valid session and no valid Cloudflare Access token. `403 not_on_the_list`: Cloudflare let the address in, but it is not a person in the HQ, the person is switched off, or the person is a `guest` |
| `POST /api/sign-out` | `200 { next }`. The HQ session is ended. `next` is an address the screen must go to right after, or empty. In production it is Cloudflare's own sign-out address, because Cloudflare keeps a session of its own | none but `403 cross_site` |
| `GET /api/brains` | `200 { brains: BrainCard[] }`, our own Brain first, then by name in Turkish order. Archived Brains are listed too, with their state | `401` |
| `GET /api/brains/:slug` | `200 { brain: BrainCard, summary, sections: SectionCount[] }` | `401`, `404 not_found` |
| `POST /api/brains` with `{ name, kind, state?, sector? }` | `201 { brain: BrainCard }`. `kind` is `company` or `sector`. With no `state`, a company Brain starts as `target` and a sector Brain as `sector`. A company Brain takes `target`, `prospect` or `customer`; a sector Brain takes `sector` (since 0037 a Brain is archived with `POST archive`, never made archived). Anything else, `ours` included, is `400 bad_request`: there is one own Brain, made by the seed. The slug is made from the name, with Turkish letters folded | `400 bad_request`, `401`, `409 slug_taken` |
| `GET /api/live?after=<cursor>` | `200 { steps: LiveStep[], cursor, reset }`. The screen asks again every second with the cursor it got. With no cursor, the latest 50 steps. With a cursor, the steps after it; the steps up to 500 numbers behind it come again only when a step was saved late among them. At most 1,000 steps in one answer, oldest first. `reset: true` means the answer is the latest 50 steps, as with no cursor, and the screen replaces its whole list: the step the cursor names is gone or is another step (the database was made again or restored), or the cursor is above every step. See `events.md` | `400 bad_request`: a cursor that is not one the service makes, or `after` given twice. `401` |
| `GET /api/live/today` | `200 { day, lines }`. `day` is today in Europe/Istanbul; `lines` counts the steps written since it began. The strip asks on load and again when the day changes, and adds the new steps it sees in between | `401` |
| `GET /api/month` | `200 { month, spent_usd, cap_usd }`. `month` is `YYYY-MM`, the month the caps count (the money wrapper's month window). `spent_usd` is the sum of `run_step.cost_usd` of the steps written in that month, never `task.spent_usd` or `task.held_usd` (`events.md`, Money rule 7). `cap_usd` is the `budget` row `month`, or `null` when there is none. Money is a number, as in `LiveStep.cost_usd`. Since v1 Analiz reads it: the top bar and the strip no longer show money (`events.md`, Money rule 7) | `401` |

`person` is `{ id, name, email, role }`.

`BrainCard` is `{ id, kind, slug, name, state, sector, phase, next_meeting, claims, gaps, updated_at }` and, since contract PR 3, optional: `holes` (the number the Map's `total.holes` gives, worked out the same way; A3) and `hold_level3` (change 17). `phase` is `Phase` or `null` (migration 0015; our own Brain is always `null`). `claims` counts live claims, `gaps` counts live claims of kind `gap`, `updated_at` is the moment the newest claim was written, in any state, or the Brain's own when it has none.

**Beyinler's columns (contract line C1, his yes of 10 Dec 2026, ledger W30).** In `GET /api/brains`, each `BrainCard` gains, all optional: `files` (the files in the Brain's drops, in any state, failed and unreadable ones too: the sum of its drops' `files` counts in `tally_sum`); `waiting` (its open Bekleyen items, `queue:open`: the number `GET /api/queue?brain=` totals); `next_step: { item, owner, since } | null` (the first item of its phase's gate, in `PHASE_GATES` order, whose newest tick or untick is not a tick; `owner` from `PHASE_GATE_OWNER`: `us` bizde, `them` onlarda, `team` ekipte; `since` the Brain's newest `phase_event`, or when it was made; null for our own Brain, a Brain with no phase, P5 and a gate all ticked); `health: { word, rule } | null` (`HEALTH_WORDS`: iyi, izle, zayif; **null until page 7's health rules are written**: the field is fixed so the screen builds to it). One statement per Brain, inside its Brain, whatever its phase. `GET /api/brains/:slug` does not send them.

`SectionCount` is `{ code, name, color, us_only, pos, claims }`.

`LiveStep` is one `run_step` row without `message` and `call_id`, plus the Brain's `slug` and `name`. It carries `seq`, the step's number. `cursor` is text the screen only sends back and never reads: `<seq>.<count>.<task_id>.<n>`, or `0` when there is no step. `seq` is the highest step number sent; `count` is how many steps had numbers from `seq - 500` (not included) up to `seq`; `task_id.n` names the step at `seq`. A cursor of digits only, from an older screen, is still taken. An answer may hold steps the screen already has, because the service sends the range behind the cursor again when its count changed: the screen drops them by `seq`.

## Phase 2: Ask and the frame (migration 0013)

**Rules.**
- **New error codes.** The screen decides from the code, never the message.
  - `503 model_down`: asking waits; reading still works.
  - `429 budget_reached`: a cap is spent (HTTP 402 is "reserved").
  - `403 not_allowed`: the person may not do this to this row.
  - `400 wrong_choice`: the tapped number is not a choice of that question back.
  - `409 already_tapped`: the question back was answered already.
  - `409 not_a_question_back`: the turn does not ask back, is still working, or a newer turn has passed it.
- **Only turns.** Every Ask call reads only answers that belong to a conversation. Any other answer id answers `404 not_found`.
- **Question text.** A question's text, and a question back with its choices, go only to its asker and a "Yönetici" (in wave 2, the role `founder`). Others see that a question was asked, never its words. Search finds only their own questions.
- **`asked_as`** is built by the service: level 4 and every area of the Brain's kind, for every signed-in person, until wave 5.
- **The measure guard.** A first turn sends the Answerer exactly what the exam sends, the same task input. Its test is the engine line's. A question back never happens on the exam path: an answer without a conversation cannot hold one.
- **No stop.** Ask has no "Durdur" and no stop call (Muhammed, 3 Dec, 11:49 AM). An answer that hangs ends by the time limit on the call. A task can still end `stopped` when the money wrapper refuses its next call (a cap reached); the screen shows that like a failure.
- **"Today"** on screen is the day in Europe/Istanbul. The month for money stays the money wrapper's window (`/api/month`), because the caps count in it.

**Calls.** Each path starts with `/api/brains/:slug/`. A Brain you may not see answers `404 not_found`. Every write can answer `403 cross_site`. Every call can answer `401`.

| Call | Success | Refusals |
|---|---|---|
| `POST ask` with `{ question, conversation_id? }` | `202 { task_id, answer_id, conversation_id, turn }`. Without `conversation_id`, a new conversation starts at turn 1. The panel, the Ask page and "Git" send the same body | `400 bad_request` (empty, or over 2,000 characters). `404` (the conversation is not in this Brain). `403 not_allowed` (someone else's conversation). `503 model_down`. `429 budget_reached` |
| `GET answers/:answer_id` | `200 { answer: AnswerReply }`. The screen asks about once a second until `state` is no longer `working`. A question back comes with `ask_back` set | `404` (not in this Brain, or not a turn). `403 not_allowed` (someone else's question, and you are not a Yönetici) |
| `POST answers/:answer_id/pick` with `{ n }` (0 is "hepsi", 1 to 5 a choice) | `200 { ask_back: AskBackView }`. The tap is stored, nothing else: no turn is added and no task is queued. What follows a tap is the engine's (batch 3b) | `400 bad_request` (`n` not a whole number from 0 to 5). `400 wrong_choice` (no such choice on this turn). `409 already_tapped`. `409 not_a_question_back` (no question back, still working, or not the newest turn). `404` (the answer is not in this Brain, or not a turn). `403 not_allowed` (not the conversation's starter) |
| `GET tasks/:task_id/steps?after=<n>` | `200 { state, steps: AskStep[] }`: the steps after number `n`, oldest first, at most 200 | `400`. `404` (the task is not in this Brain) |
| `POST marks` with `{ kind: "keep", answer_id }` or `{ kind: "flag", reason, answer_id?, claim_id? }` | `201 { mark: MarkView }`. A keep of an answer that is already kept answers `200` with the existing mark | `400` (also: a keep of a question back). `404` (the answer or fact is not in this Brain, or the answer is not a turn) |
| `POST marks/:mark_id/undo` | `201 { mark: MarkView }`, with `undone_at` set. A mark already undone answers `200` with the same shape | `404`. `403 not_allowed` (not your mark, and you are not a Yönetici) |
| `GET conversations?before=<moment>&limit=<1..50>` | `200 { conversations: ConversationLine[], next, total }`, newest first. The screen groups them by `day` | `400` |
| `GET conversations/:id/turns?before_turn=<n>&limit=<1..50>` | `200 { conversation: ConversationLine, turns: TurnLine[], older }`, newest first. The screen then reads the newest 10 answers whole, by id | `400`. `404`. `403 not_allowed` |
| `GET answers?q=&filter=<kept\|flagged\|thinking>&before=<moment>&limit=<1..50>` | `200 { answers: TurnLine[], next }`. Serves search on question text (wildcards escaped) and the lists "Kaydedilenler", "İşaretli" and "Yorumlu". Turns only | `400` (`q` under 2 or over 200 characters) |
| `GET starters` | `200 { starters: Starter[], empty }`: at most 5. `empty` is true when the Brain has no source yet. "Most used" counts the facts of turns only | none beyond the rules |
| `GET counts` (the frame's count line) | `200 { facts, checked, in_clash, latest_at }`. `facts`: live facts. `checked`: live facts whose trust is `checked` or `confirmed`. `in_clash`: live facts in a `clashes` tie with another live fact whose periods overlap, unless a `settled` tie joins the same two facts in either direction (data.md's "in clash"; contract PR 2). `latest_at`: when the newest fact was written, in any state, or null. Since contract PR 2 `facts`, `checked` and the claims and gaps of a `BrainCard` are read from `tally_sum` (`facts:live`, `facts:checked`, `gaps:live`), never counted on load; `in_clash` stays worked out. Since contract PR 3, optional, sent by the job that next touches this call: `spot_right` and `spot_wrong`, the Brain's `tally_sum` rows `spot:right` and `spot:wrong` | none beyond the rules |

`MarkView` is `{ id, kind, reason, answer_id, claim_id, by: { id, name }, at, undone_at }`.

`AskBackView` is `{ question, choices: { n, label, thing_id }[], picked, picked_at, open }`. `open` is true while it is not tapped and is still the conversation's newest turn.

`ConversationLine` is `{ id, day, started_at, last_at, turns, title, mine }`. `title` is the question of turn 1, or `null` when it is not yours and you are not a Yönetici.

`TurnLine` is `{ answer_id, conversation_id, turn, question, asked_at, state, known, thinking, kept, flagged, changed, asked_back }`. `question` is `null` on the same rule. `known` and `thinking` are counts. `changed` is true when a fact in its packet left `live` after it was made.

`AnswerState` is `working`, `ready`, `failed` or `stopped`, from the task's state.

## Phase 3: the Map and the frame (migration 0015)

**Rules.** Each path starts with `/api/brains/:slug/`. A Brain you may not see answers `404 not_found`. Every call can answer `401`. Both are reads: no new error codes.
- **Phase.** `Phase` is `P0`, `P1`, `P2`, `P3`, `P4` or `P5`. Screen words: P0 Bulundu, P1 Görüşüldü, P2 Açıldı, P3 Yükleniyor, P4 Sınanıyor, P5 Çalışıyor. A public Brain is P0 or P1; a customer's Brain is P2 to P5. Our own Brain has `null`. A new Brain starts with the phase its state gives: target P0, prospect P1, customer P3, sector P0.
- **The Map needs no new knowledge table.** A section is an area, a thing is a hub, the claims whose `about_id` is a thing are its bilgi, and `relation` claims are the ties between things.
- **Ids, names and counts only.** The Map carries no claim text, and of a question only its short `label`, never its `body`.
- **Only live.** Every count counts claims in the state `live`. A thing merged into another (`merged_into` set) is left out, with its ties; its claims are not moved onto the thing it was merged into.

| Call | Success | Refusals |
|---|---|---|
| `GET map?per_area=<1..200>` | `200 MapReply`. `per_area` (contract PR 3, default 100) caps the things listed in each section; see "The Map at scale" below | `400 bad_request` (contract PR 3: `per_area` is not a whole number from 1 to 200). Otherwise none beyond the rules |
| `GET card` | `200 { phase, card }`. `phase` is `Phase` or `null`. `card` is `CompanyCard` or `null`: `null` when none is stored, and also when the stored one does not have the shape below. That case goes to the service's log and is never a `500` | none beyond the rules |

`MapReply` is:

```
{
  brain:    { slug, name, kind, phase },
  sections: { code, name, color, pos, us_only, claims, holes }[],
  things:   { id, name, section_code, kind, claims, latest_at }[],
  ties:     { a, b, n }[],
  holes:    { section_code, question_code, label }[],
  total:    { claims, ties, holes }
}
```

- `sections`: the areas of the Brain's kind, by `pos`. `claims` counts the section's live claims (as `SectionCount`); `holes` counts its holes.
- `things`: the hubs, most claims first. `claims` counts live claims whose `about_id` is the thing (a `relation` claim counts on its first end). `latest_at` is when the newest of them was written, or `null`.
- `ties`: live `relation` claims between two different things that are not merged, one row per unordered pair, with `a < b` and `n` the number of such claims.
- `holes`: the `question` rows of the Brain's kind that no live claim of the Brain answers (no live claim carries that `question_code`), in section and question order.
- `total`: `claims` is every live claim of the Brain (the sum of the sections), `ties` is the sum of `n`, `holes` is the number of holes.
- **The Map at scale (contract PR 3, from A1; every new field is optional, sent by the job that builds the read).** The client caps the drawing, not the reply: at 100,000 things the read would still send every thing and tie (about 10 MB). So `GET map?per_area=<1..200>` (default 100): `things` holds at most `per_area` things of each section, most claims first (then name, then id). Each `sections[]` entry gains `things` (every thing of the section that is not merged, listed or not) and `rest: { things, claims }` (the things left out and their summed live claims; `{ 0, 0 }` when none). `ties` lists only pairs whose two ends are both in `things`; a tie with an end left out is summed into `rest_ties: { a, section_code, n }[]`, where `a` is the listed end (or `rest:<code>` when both ends are left out) and `section_code` is the left-out end's section. `total` counts every live claim, tie and hole of the Brain, listed or not: `total.ties` is the sum of `n` over every tie, not over the list. The share page's `map` follows the same rule.

`CompanyCard` is the company card of the research standard, section 7, as kept in `brain.card`:

```
FieldState  = 'found' | 'ours' | 'confirmed'        // screen: Bulundu, Bizden, Onaylı
CardField   = { label: string, value: string | null, state: FieldState | null }
CompanyCard = {
  title:  string | null,                            // legal title
  tags:   string[],
  groups: { key: 'who' | 'shape' | 'what' | 'run', fields: CardField[] }[],   // Kim, Biçim, Ne yapar, Nasıl çalışır
  voice:  CardField | null,                         // their own words
  for_us: { label: string, value: string }[]        // "Bizim için": the Biz view only, hidden in the Onlar view
}
```

## Phase 4: v1 (migrations 0016 to 0018)

The v1 contracts, C2 to C12, approved by esad on 5 Dec 2026. The shapes are in `packages/contracts/src/api.ts`. The data rules they rest on are in `data.md` ("Areas, groups and things", "Reports and outputs", "Team messages", "What a share link reads").

**Rules.**
- Each path starts with `/api/brains/:slug/` unless it says otherwise. A Brain you may not see answers `404 not_found`. Every call can answer `401`, and every write `403 cross_site`.
- **New error codes.** `413 too_large` (a file over 50 MiB in one call, or over 2 GiB in parts). `403 wrong_code` and `423 locked` (a share link's code). `409 already_decided` (a Queue item that is not open). `409 brain_archived` (a call that would work in an archived Brain).
- **An archived Brain** (C12) is read only: every write below that names it answers `409 brain_archived`, except the archive call itself, which answers `200` again.
- **Ids come back, not content.** A call that starts work answers `202` with the id of its task. The screen follows it through `GET /api/tasks/:id`, as it follows an Ask turn today.
- **Money (C10).** Money fields (`cost_usd`, `spent_usd`, `cap_usd`, a task's `budget_usd`, a team's money per week) go only to the roles `founder` and `engineer`. Any other role gets `null` in them, and every share link gets `null` or nothing. In v1 only these two roles can sign in (a `guest` cannot, `not_on_the_list`), so the rule is written now for the day customers come. A test holds it. Money shows in a task's trace (folded) and in Analiz; there is no running money in the top bar or the strip (`events.md`, Money rule 7). `GET /api/month` stays and is read by Analiz.

### Upload from the screen (C2)

| Call | Success | Refusals |
|---|---|---|
| `POST files` (multipart, **one file per call**) with the file, `batch_id` (a uuid made by the screen), `path` (the folder path, may be empty) and `last_modified` (the file's own time, milliseconds since 1970), and optionally `doc_kind` (`transcript`) | `201 { id, state }`: the file is kept and its `parser` task is queued (`intake.md`). `200 { skipped: "seen" }` when a file with the same hash is already in the Brain (no new row, no new task). A drop has no limit on its files | `400 bad_request` (no file, a bad `batch_id`, a bad `last_modified`, an unknown `doc_kind`, a file name with a control character, NUL or `/`; contract PR 3). `409 storage_full` (contract PR 3: the file would take the Brain past its allowance; "Storage" in Phase 6). `400 never_load` (the path or the name is on the never-load list, with `message` naming the listed folder; contract PR 2, change 11, was `bad_request`; task F1 changes the handler). `413 too_large` (over 50 MiB: send it in parts, "Drops and uploads". The body is a form, so its `Content-Length` also holds the form's envelope: refused from `Content-Length` only above `MAX_UPLOAD_BYTES` plus 256 KiB, before the body is read, and then the file's own size is checked again, so a file of exactly 50 MiB is accepted). `411 length_required` (no `Content-Length`). `404`. `409 brain_archived` |
| `GET files?batch=<id>&after=<cursor>&limit=<1..500>&filter=<all\|waiting\|problems>` | `200 { files: FileLine[], next? }` of that batch, oldest first, at most `limit` (default 500, contract PR 2) with `next` when there are more. `filter` (default `all`): `problems` are the refused, failed, skipped and `needs_ocr` lines, and a file read with a page range missing (a record with `meta.reason` set, whatever its state: its `reason` is shown as the problem), `waiting` the `needs_you` ones, each first in its order. `FileLine` is `{ id, name, state, doc_kind, claims, needs_you }` and, all optional (contract PR 2, sent by F1 and B2b): `upload_id`, `reason` (a `REASON_CODES` code: the upload's when it was refused, `seen` for a file the Brain already had (contract PR 3), else the record's `meta.reason`), `summary` (one line on what the file holds, `record.summary`), `bytes`, `pages`. The lines come from `upload` joined to its record (`upload_batch`), or from `record_batch` for a drop made before F1. The counts of the panel come from `GET batches/:id`, never from the lines. `state` is the record's state; screen words: Geldi (`received`), Okundu (`parsed`), Ayrıldı (`sorted`), Anlaşıldı (`read`). `claims` counts the facts written from it. `needs_you` is true while its `sort` item waits in Bekleyen, **or while any of its facts waits** (an open `clash` or `approve` item whose `record_id` is the file; contract PR 2, served by the index `queue_open_record`) | `400 bad_request` (`batch` not a uuid). `404` |

`last_modified` feeds `record.file_date`. The Sorter (`workers/sorter.yaml`, job `sort`) labels the file; one it is unsure of waits as `needs_you` with a `sort` item.

### The sheets behind a dot, and the fix by hand (C3)

| Call | Success | Refusals |
|---|---|---|
| `GET things/:id` | `200 { thing: ThingSheet }`: the thing (name, `type_key`, the type's label, area, kind), its live bilgi by kind (the first 200; since contract PR 3 `claims_next` goes on from there, "Sheets, paged" in Phase 6), its ties (the other end, the relation; read through `claim_to` since contract PR 3), the open questions of its area, and its latest report (`ReportView` or `null`) | `404` (not in this Brain). A person thing is read only at the asker's level: below level 3 the call answers `404` |
| `GET map/things/:id/facts?after=<cursor>&limit=<1..500>` (contract line C2, 10 Dec 2026) | `200 { facts: MapFact[], next }`: the thing's live facts, compact, for the Map's dots, newest first (`created_at`, then id; `claim_about_live` finds them and they are sorted), read at the asker's level and areas as `GET things/:id` reads them. `MapFact` is `{ id, kind, trust, source: { kind, origin } \| null, learned_at, flags }`: `source` is the record's kind and origin (null for a fact with no record, or a record removed or above the asker's level, as `GET claims/:id`), `learned_at` is when the Brain learned it (`created_at`), `flags` any of `MAP_FACT_FLAGS`: `clash` (an open `clash` item names it), `hand` (a person's fix), `replaced` (a live newer fact the asker may see replaces it, as the sheet's `replaced_by`), `old` (its `true_to` is before today), `waiting` (another open Bekleyen item names it). No sentence and no words of a source: the quick card opens `GET claims/:id`. `limit` default 500. Since C2, `GET map`'s `things[]` also carry `checked` (optional): its live facts whose trust is `checked` or `confirmed`, for the Güven view at rest | `400 bad_request` (a bad cursor or limit). `404` (no such thing in this Brain, or one the asker may not see) |
| `GET claims/:id` | `200 { claim: ClaimSheet }`: the bilgi, its trust, when it was true, its passage (with `page`, and since contract PR 2 `page_last`, and since contract PR 3 `pii`: the spans of personal data, offsets into the passage's `body`) and the text around it, its source (id, title, kind), the Checker's verdict, and the marks on it. Since contract PR 3, all optional, sent by the job that next touches the sheets: `origin` (`hand` is a person's fix, shown as Elle düzeltildi, so the mark survives a reload), `replaces` (the fact this one stands in for, or null), `replaced_by` (the newest fact whose `replaces` is this one, read through `claim_replaced_by`, or null) and `about` (`{ id, name }` of the thing it is about, or null). Since C3 (optional): `mine`, true when the asker wrote the fact, so the screen does not offer Onayla (it would answer `409 own_fact`; Yanlış stays open to the writer) | `404` |
| `GET records/:id` | `200 { record: RecordSheet }`: title, address or path, date, kind, state, the bilgi that rest on it, and its text in pages (each page may carry `page_last` since contract PR 2, and `pii` since contract PR 3: the spans of personal data, offsets into that page's `text`). The text is read at the asker's level (`record_seen`, `data.md`) | `404` |
| `POST claims/:id/replace` with `{ body, short?, true_from?, true_to? }` | `201 { claim }`: a new claim with `origin = hand` that `replaces` the old one, which becomes `superseded` (rule 2: nothing is deleted). The new claim keeps the old one's kind, area, thing and source | `400 bad_request` (empty `body`, `short` over 48 characters, `true_to` before `true_from`). `404`. A claim that is not `live` cannot be replaced: `400 bad_request`. `409 brain_archived` |
| `POST claims/:id/acts` (contract line C3, 10 Dec 2026; migration 0043) with `{ act: 'confirm' }`, `{ act: 'wrong', reason: 'misread' \| 'source_wrong' }`, `{ act: 'wrong', reason: 'no_longer_true', true_to }`, `{ act: 'close', true_to }` or `{ act: 'move', thing_id }` | `201 { act: ClaimAct }`. One act on a live fact the asker may see, kept in `claim_act` with the values it changed, and one `audit` line (`claim.<act>`). Onayla: `trust` becomes `confirmed`, `confirmed_by` the asker. Yanlış `misread` or `source_wrong`: the fact becomes `rejected`, `retired_reason` `wrong_misread` or `wrong_source` (Düzelt takes a live fact only: to fix the words instead, use Düzelt before Yanlış, or Geri al first). Yanlış `no_longer_true` and Eski: `true_to` set, `date_basis = stated`, the fact stays live (the Map's `old`). Taşı: `about_id` becomes another thing of the Brain the asker may see, not merged; the area does not change. `ClaimAct` is `{ id, act, reason, true_to, from_thing, to_thing, by, at, undone, undoable }`: `from_thing` and `to_thing` are `{ id, name }`, or null (none, or a thing the asker may not see), `by` is `{ id, name }`, `undone` is `{ by, at }` or null, `undoable` is true for the one act Geri al may take back now | `400 bad_request` (a bad shape; a `true_to` before `true_from` or after today). `404` (no such fact the asker may see, or no such thing to move it to). `409 brain_archived`. `409 own_fact` (an agent wrote the fact, or the call did not come through the asker's own sign-in session; since 0047 a person confirms a fact they wrote by their own press, and the database holds the same rule). `409 not_live`. `409 in_queue` (Onayla or Yanlış on a fact an open Bekleyen item names: decide it there). `409 no_change` (already confirmed, the same day, the same thing) |
| `POST claims/:id/acts/:act_id/undo` (C3) | `200 { act: ClaimAct }` with `undone` filled. Geri al: only the newest act on the fact that is not undone (acts are ordered by the moment they were written, after the fact's lock), and only while the fact still holds what that act wrote (for Onayla: still live, confirmed by the same person at the same moment). Onayla and Yanlış are not taken back while an open Bekleyen item names the fact. The values it changed go back; a `claim_act_undo` row and an `audit` line (`claim.undo`) are written | `404`. `409 brain_archived`. `409 not_undoable` |
| `GET claims/:id/acts` (C3) | `200 { acts: ClaimAct[] }`: the fact's Geçmişi, newest first, at most 50 | `404` |
| `GET claims/:id/rests` (contract line C4, 10 Dec 2026; no migration) | `200 { rests: ClaimRests }`, read at the asker's level and areas: `answers: { used, seen, mine }` (answers that used it, answers that only saw it, and the asker's own last five that used it with their question: question words only for one's own); `reports` (the latest edition of each report, when that edition saw it, at most 20: `{ id, scope, scope_key, edition, room, written_at, used, frozen, lines }`, `lines` counts the body's lines that name it); `outputs` (at most 20: `{ id, title, version, state, used }`); `card_fields` (`{ group, label }` of the company card fields whose `claims` name it and that stand as found or confirmed; a `who` field only from level 3); `facts` (live facts tied to it with `rests_on`, at most 20: `{ id, short }`); `hidden` (reports, outputs and facts above the asker's level or areas: counted, never shown); `fix: { answers, reports, outputs, card_fields, facts, items }`: what a fix (Düzelt, Yanlış, Eski) would touch, as counts. A frozen report edition and a sent deck are not counted (the next edition reads the new fact); `items` counts open Bekleyen items that name it | `404` (no such fact the asker may see) |

### Reports (C4)

| Call | Success | Refusals |
|---|---|---|
| `GET reports?scope=<brain\|group\|thing>&key=<key>` | `200 { latest: ReportView \| null, editions: ReportEdition[] }`. `latest` is the newest edition of that scope and key that is not a room edition. `editions` lists every edition, newest first: `{ id, edition, room, frozen, written_at, written_by }`. `key` is empty for `brain`, a type's key for `group`, a thing's id for `thing` | `400 bad_request` (a scope with a key it cannot have). `404` |
| `GET reports/:id` | `200 { report: ReportView }` | `404` |

`ReportView` is `{ id, scope, scope_key, edition, room, frozen, written_at, written_by, body }` (contract PR 3: there is no `lines`; `api.ts` never had it), where `body` is `{ lead, notable[], people[], changed[], gaps[], next[] }` (each line `{ text, claims }`). The facts behind a line are its `claims`, each opened with `GET claims/:id`. A report is read only when its level is at most the asker's level (`data.md`, "Reports and outputs"); one above answers `404`. The report is written by the `reporter` worker (job `report`), again when 20 new live bilgi land in its scope, or on a person's ask (the call below). Every rewrite is a new edition; old ones stay.

| Call | Success | Refusals |
|---|---|---|
| `POST reports` with `{ scope, key? }` | `202 { task_id }`: the `reporter` writes the next edition | `400 bad_request`. `404`. `429 budget_reached`. `409 brain_archived` |

### Research rounds (C5)

| Call | Success | Refusals |
|---|---|---|
| `POST research` with `{ depth, note?, card?, make_deck? }` | `202 { task_id }`. `depth` is `light`, `standard` or `deep` (screen: Hafif, Standart, Derin). `note` is optional instructions: the service keeps them as a `record` of kind `note`, origin `typed`, and the round's task input holds only its id (`{ depth, note_record_id, make_deck }`). `card` holds the optional card fields; they go into `brain.card` as `ours` (Bizden) before the round starts. `make_deck` is allowed with `standard` or `deep` only. The round is a parent `task` of kind `research` for the worker `research-plan`, and the round's cap is the root's `budget_usd`, set from the budget row `run:<depth>` when the round starts, so every task below it (by `parent_id`) counts against that one cap (`events.md`, Money rule 3; contract PR 2) | `400 bad_request` (a bad depth, `make_deck` with `light`, a card that does not have the shape). `404`. `409 brain_archived`. `409 card_unreadable` (contract PR 2, W4: the Brain already holds a company card that fails `CompanyCard`; a stored card that cannot be read is never replaced, so nothing of it is lost; a person repairs it first). `429 budget_reached` (the month has no room for the round's cap) |
| `GET research` | `200 { rounds: ResearchRound[] }`: the newest 20 rounds, newest first, read through the index `task_round (brain_id, created_at desc) where worker = 'research-plan' and parent_id is null` (contract PR 2: a round is a root task of that worker; the older `task_brain` would walk every fetcher, reader and sorter task to find 20 rounds). `ResearchRound` is `{ task_id, depth, state, started_at, questions_asked, questions_answered, pages_read, new_claims, gaps_left, make_deck, cost_usd }`. `cost_usd` is `null` for a role that may not see money. Each count comes from the round's newest `checked` step and is never counted on load: `gaps_left` is the Brain's holes plus its open live `gap` facts at that check; `pages_read` counts the round's placeholder records that were fetched and read; `new_claims` counts live facts written by the round's tasks | `404` |

| Depth | Screen | Questions in a round | Cap |
|---|---|---|---|
| `light` | Hafif | 6 | 3 dollars |
| `standard` | Standart | 14 | 12 dollars |
| `deep` | Derin | 24 | 40 dollars |

The caps are the `run:light`, `run:standard` and `run:deep` rows of `budget`. Search runs in the access service as a priced tool (`worker.md`, `events.md`). What a later round knows is read from the tables (open questions are the Brain's holes and its `gap` facts; pages read or tried are its `web` records; searches made are its `lookup` records). No new table.

### Teams and their window (C6)

| Call | Success | Refusals |
|---|---|---|
| `GET /api/teams` | `200 { teams: TeamLine[] }`. `TeamLine` is `{ key, mark, name, working, waiting_for_person, stopped }`: the number of its tasks working now, waiting for a person, and stopped. Since contract PR 3 (A3), optional, sent by the job that builds the read: `running` (state `running` and `lease_until > now()`: a runner holds it) and `queued` (state `queued` or `waiting`, no open item, not held). `working` keeps its meaning for old screens; the rail says "N çalışıyor · M sırada" | none beyond the rules |
| `GET /api/brains/:slug/teams` | `200 { teams: BrainTeamLine[] }` (contract line CA1, 10 Dec): the teams this Brain has, in file order, for the İş ver menu. `BrainTeamLine` is `{ key, mark, name, starts, open_jobs }`. `starts` is the team's `starts_on`, as the file writes it: the jobs the team can start. `open_jobs` counts this Brain's open jobs whose first task's worker is one of the team's steps; open as `GET /api/jobs` judges it (a step of the job is open). Which Brains have a team: its `brains` in the file (see "The file" below). **Contract list 6, A2-R1** adds, optional in the shape: `line` (the file's one line on what the team does, or null), `steps` (`TeamStepView[]` in file order: `{ id, worker, planned, service, next, loop, branch, gate }`, as the file writes them; `next` is `{ to, when }` with `when` null when it always goes there, or null for the next in the list), `waiting` (this team's jobs in this Brain with a step that waits for a person now), `oldest_waiting` (`{ job_id, since }` of the one that has waited longest, or null) and `last_job_at` (when its newest job here started, or null). Whether a team is paused comes with thread A1's A1.3 | `404 not_found`: no such Brain. `503 teams_not_loaded` |
| `GET /api/brains/:slug/teams/:key/jobs?before=<moment>&limit=<1..50>` | **Contract list 6, A2-R2.** `200 { jobs: JobLine[], next }`: one team's jobs in this Brain (by the worker of each job's first task, as `open_jobs` counts), finished ones too, newest first. `JobLine` is the line of `GET /api/jobs`. `next` is the `before` of the next page, null at the end. Money fields follow the money rule | `400 bad_request` (a bad `before` or `limit`). `404 not_found`: no such Brain or team. `503 teams_not_loaded` |
| `GET /api/teams/:team/tasks?state=&before=<moment>` | `200 { tasks: TaskLine[], next }`, newest first, 50 a page (the İşler tab). `TaskLine` is `{ id, worker, kind, state, brain: { slug, name } \| null, started_at, ended_at, cost_usd }` | `400 bad_request`. `404` (no such team) |
| `GET /api/tasks/:id` | `200 { task: TaskTrace }`: one task and its trace. Built with contract list 6 (A2.2): `steps` are the task's log lines (`run_step`), at most 500; `station` is the id of the first team step that names the worker, else the worker; `reason` is kept only when it is one of the stop codes. `TaskTrace` is `{ id, worker, kind, state, handover, brain, steps: TraceStep[] }`; a `TraceStep` is `{ n, station, verb, state, target, ms, claims, cost_usd, at }`, in order, with the stops (`skipped`, `blocked`, `failed`) and their reason. `station` is the worker's place in its team's flow. Money fields follow the money rule above | `404` |
| `GET /api/brains/:slug/teams/:team/messages?before=<moment>&limit=<1..50>` | `200 { messages: TeamMessageView[], next }`, newest first (the Sohbet tab). `{ id, team, by: { id, name } \| null, body, task_id, at }`; `by` is `null` when the team speaks | `400`. `404` |
| `POST /api/brains/:slug/teams/:team/messages` with `{ body, confirm? }` | `201 { message }`. A message that only asks about the team's work is answered by the team (a second message, `by: null`). A message that would start a task answers `200 { confirm: { depth, cap_usd } }` and starts nothing until it comes again with `confirm: true`; then `201 { message, task_id }` | `400 bad_request` (empty, or over 2,000 characters). `404`. `409 brain_archived`. `429 budget_reached` |
| `GET /api/workers/:worker/card` | **Contract list 6, A2-R3.** `200 { card: { worker, name, does, reads, writes, cap_usd, tools } }`: the agent card of a step in plain fields, from its current card (`does`, `reads`, `writes`, `tools` as the card writes them; `cap_usd` is its `budget.usd`, null for a role that does not see money) | `404` (no such worker, or no current card) |
| `GET /api/workers/:worker/cards` | `200 { cards: CardVersion[] }`, newest first: `{ n, status, created_at, created_by, card }` | `404` |
| `POST /api/workers/:worker/cards` with `{ card }` | `201 { card: CardVersion }`: a new version with status `waiting`. It runs only after a person approves it in Bekleyen | `400 bad_request` (the card does not pass the card check). `404` |
| `POST /api/workers/:worker/test` with `{ card_n }` | `202 { task_id }`: runs that version on **every active gold case of that worker** (`gold_case_worker`), Brain by Brain, each run kept as an `exam_run` whose `snapshot` names the case ids. **A version goes `current` only when it passes all of them** (T4); a version that fails one stays `waiting` and the run says which cases it missed. | `400`. `404`. `429 budget_reached` |
| `POST /api/workers/:worker/pause`, `POST /api/workers/:worker/resume` | `200 { paused }`: the `worker_switch` | `404` |
| `GET /api/teams/:team/analysis?weeks=12` | `200 { weeks: AnalysisWeek[] }`: per week the quality (the share of runs that ended well), where it goes wrong (stops by station and reason) and the money (`null` for a role that may not see money). `weeks` is 1 to 52 | `400`. `404` |

**The team rules (contract PR 2; they stood in a page of their own, `docs/teams.md`, until then).**

| Rule | What it says |
|---|---|
| The three counts | `GET /api/teams` counts a team's tasks in three buckets. A task is in at most one. **working**: `task.state` is `queued`, `running` or `waiting`, and no open `queue_item` names the task (`waiting` is not a person: it is a record-service follow-up that waits for the loop to give it budget, `data.md`, "Where its money comes from"). **waiting for a person**: the task is not `stopped` and not `failed`, and an open `queue_item` (a Bekleyen item) has its `task_id`; this is the only way to wait for a person. **stopped**: `task.state` is `stopped`. `done` and `failed` tasks are in none of the three, except a `done` task that still has an open item (it waits for a person) |
| The `state` filter | `GET /api/teams/:team/tasks?state=` takes a stored task state (`queued`, `running`, `waiting`, `done`, `failed`, `stopped`: it matches `task.state` exactly) or one of the three count names (`working`, `waiting_for_person`, `stopped`: it matches the bucket above, so `working` also returns `waiting` tasks). Anything else is `400 bad_request`. Left out: every task of the team |
| Order and `before` | Newest first by `started_at` (the task's `created_at`), then by id. `before` is a moment in milliseconds (an ISO string such as `2026-12-05T10:00:00.123Z`) and means strictly older, compared in whole milliseconds. `next` in a reply is a moment of the same form, to be sent back as `before`; it is `null` when the page was not full |
| Paging in groups | Tasks made in one transaction share `created_at`. A page is never cut inside such a group: when a page is full, the trailing rows that share the last row's millisecond are left for the next page, and `next` is the last kept row's moment. If all rows of a full page share one millisecond, the whole group is returned, so a page may be longer than `limit`. A page may also be shorter than `limit` and still have a `next`. `limit` is 1 to 50, default 50 |
| `started_at`, `ended_at` | `started_at` is when the task was made (`task.created_at`). `ended_at` is `null` while the task is `queued`, `running` or `waiting`. For `done`, `failed` and `stopped` it is the moment of the task's last step (`max(run_step.at)`), or `started_at` when it has no step |
| Money | `cost_usd` is the sum of the task's steps. It is `null` for every role that may not see money: only `founder` and `engineer` do, a guest never |
| The file | `config/teams.yaml` is the one source. Node reads it from disk and checks every worker against the cards of `workers/`. The Worker has it bundled as a text module (the `rules` entry of `services/access/wrangler.jsonc`) and checks shape and edges only; the cards check is made by `loadConfig` in `pnpm check`. A team's `brains` (CA1; ruling P34, each Brain owns its teams) is `all` or a list of Brain slugs; left out, the team is our own Brain's only. `beyin` has `all`. The file also holds `stuck_minutes` (CA3): after how many minutes with no move an open job is stuck. It is a stand-in until the loop is timed, the same as the app's 10. A worker that is a step of more than one team (`checker` is in three, `reader` and `matcher` in two) counts in each of them. Edges: `next` points on (a step id, or `{to, when}` when conditional), never back or at itself; only `loop` goes back, with a limit; `service: record` is for `parser` and `fetcher` only; a `gate.item` is one of the Queue item kinds |

A team is a file, `config/teams.yaml`: `key`, `mark` (two letters), `name`, its cards in flow order, edges (`next`, `loop` with its limit, `branch`, `gate`) and `starts_on`. **Per-team caps:** a `budget` row `team:<key>` (dollars a month) is checked as a fourth cap (`events.md`, Money rule 3). A call that would pass it answers `429 budget_reached`.

### Jobs (contract yes of 10 Dec, lines 22 and 23; migration 0040)

A job is a first task and every task below it (`data.md`, "Jobs and the wait for a person"). Every signed-in person may call these routes, as the team reads; money fields follow the money rule. The id of a job is the id of its first task. "İşi bitir" is the only stop a person has on a job (page 4, ruling P30): no other route here stops anything.

| Call | Success | Refusals |
|---|---|---|
| `GET /api/jobs/:id` | `200 { job: JobView }`. `JobView` is `{ id, worker, kind, brain: { slug, name } \| null, started_by: { id, name } \| null, state, wait, stop_reason, ended_by, started_at, ended_at, cost_usd, steps: JobStep[], more, notes }`. `state` is one of `JOB_STATES`, worked out from the steps: `person` when a step waits for a person, else `running` when a runner holds a step, else `queued` while a step is queued or waits for its money; once nothing is open, the first task's own state. `wait` is the oldest waiting step `{ step_id, reason, since, until, item_id }`, or null. `started_by` is null when the job started by itself. `at` says where an open job stands, `{ step_id, worker, state, since, done, total }`: its newest open step, how many tasks of that worker in the job are done of how many, and `since`, the last time the job moved (its newest log line or newest task); null once it ended. A job whose `since` is old is stuck: the limit per step lives in config, the read only tells the truth. `steps` are first made first, at most `JOB_STEPS_MAX` (500), `more` says there were more; a `JobStep` is `{ id, parent_id, worker, kind, state, wait_reason, stop_reason, started_at, ended_at, last: { verb, at } \| null, cost_usd }`. `notes` oldest first, `{ id, by: { id, name }, body, at }`. Money fields follow the money rule (null for a role that may not see money) | `404` (not the first task of a job, or not an id) |
| `GET /api/jobs` | `200 { jobs: JobLine[] }`: the open jobs of the person who asks and every open job with a step that waits for a person, newest first, at most 20 (`OPEN_JOBS_MAX`). A `JobLine` is a `JobView` without `steps`, `more` and `notes` (the left strip). Since 0042 (C6) it also holds the person's upload jobs of the last 7 days (`UPLOAD_JOB_DAYS`) whose state is `queued`, `running` or `person` | none beyond the rules |
| `GET /api/queues` | `200 { queues: QueueWait[] }`, per worker with something waiting, by name: `{ worker, queued, queued_since, money, money_since, person, person_since }`: tasks queued and due (the oldest `wake_at`), waiting for their money (the oldest made), waiting for a person (the oldest `wait_since`). So a queue that sits is seen. With `?brain=<slug>` (CA2) only that Brain's tasks are counted (`task.brain_id`); without it, every Brain. `stuck` (optional): how many open jobs are stuck, by the one rule of `POST /api/jobs/:id/retry` (a queued job is not stuck), in that Brain or in all | `400 bad_request`: `brain` is not a slug, or given twice. `404 not_found`: no such Brain |
| `POST /api/jobs/:id/notes` with `{ body }` | `201 { note }`. A job keeps at most `JOB_NOTES_MAX` (50) notes. Each run of a step of the job reads them once (A1.2): they go on top of the first message of every model call the run makes, one a line (a note's own line breaks become spaces), numbered, oldest first, under one fixed line, at most 8,000 characters (the oldest are left out, and one line says how many); a step that calls no model reads them with `tools.notes()`. A note written while a step runs reaches its next run. A call at the batch door carries only the notes written before its step was made, so the request built again to take its reply is the same. One audit line `job.note` (no words) | `400 bad_request` (empty, or over 2,000 characters). `404` (no such job, or a job with no Brain). `409 job_ended` (no step open). `409 too_many_requests` (the job holds 50 notes) |
| `POST /api/jobs/:id/retry` | "Tekrar dene" (CA3). `200 { job: { id, put_back } }`. Only a stuck job, by the app's rule (a queued job waits its turn, it is not stuck): the job is open, no step waits for a person, a step is `running` with a live lease (a runner holds it), and nothing in the job moved (`at.since`) for `stuck_minutes` (config/teams.yaml). A queued job, one waiting for its money and one whose lease ran out are not stuck: the loop takes a lapsed lease again by itself. Only the running steps with a live lease and fewer than 3 takes (`MAX_TAKES`) go back: queued, no lease, due now, their takes kept. The old runner then writes nothing more, because each of its writes names the take it holds. Nothing else is touched: a running step with no lease (held by a run started by hand), a step at its take limit, a sleeping queued step, a step waiting for money or a person. `put_back` is how many steps went back. One log line on the newest step put back (kind `action`, verb `retried`) moves the job, so a second press is refused. One audit line `job.retry` with the person and `{ put_back }` | `404` (no such job, or not an id). `409 job_ended` (nothing open, or an upload job). `409 not_stuck` (not stuck by the rule above, or just pressed). `409 held` (a runner is writing that step right now, or every stuck step is at its take limit). `503 teams_not_loaded` |
| `POST /api/jobs/:id/end` | `200 { job: { id, state: "stopped", stopped } }`: every open step (queued, running, waiting, person) stops with `stop_reason = 'ended'` and `ended_by` the person. A running step keeps its lease and finishes the step it is on; its end keeps `stopped`, and it starts no follow-up (an ended job never reopens). What was made is kept. One audit line `job.end` with `{ stopped }` | `404`. `409 job_ended` |

**An upload job and a job's result (contract line C6, migration 0042).** `JobView` and `JobLine` gain `result: { kind, id } | null` (optional): what the job made, once known. `kind` is one of `JOB_RESULT_KINDS`: `batch` (open it with `GET brains/:slug/batches/:id`, "Bu yükleme Beyne ne kattı"), `report` (`GET reports/:id`), `output` (the deck). An upload job names its drop from the start; a research round names its whole-Brain edition once its close has written it. A drop's job (`kind = upload`, `data.md`) has no steps of its own, so its `state` comes from the drop's counts: `queued` while no file was sent yet and the drop is under an hour old (`UPLOAD_EMPTY_MINUTES`; after it, a drop no file reached is `done`), `running` while a file is still on the way or being read (`upload:sending`, `file:received`, `file:parsed` or `file:sorted` above 0), `person` once every file is at rest and one waits for a person (`file:needs_you` above 0), else `done`. It gains `upload: { files, at_rest, needs_you, problems }` (optional, only on an upload job): `files` is `upload:sent`; `at_rest` the files no longer moving; `needs_you` is `file:needs_you`; `problems` the refused, aborted and failed uploads and the failed and unreadable files. Its `at` is null. Its `steps` hold one line, its own first task (`done`), and its `ended_at` is when the drop was made: the drop's own times are in `GET batches/:id`. `files` counts every file started, refused and aborted ones too, so `problems` is a part of `files`, not beside it. `GET /api/jobs` looks through the person's 200 newest drops of the 7 days for open ones. A note and "İşi bitir" on an upload job answer `409 job_ended`: a drop is stopped by aborting its files.

**The wait, in the loop.** A step the loop holds may wait for a person (`waitForPerson`: state `person`, no lease, 7 days by default, the take given back when it was the only one). When a person decides the Bekleyen item the step waits on (`POST /api/queue/:id/decide`, the single-item path), the step goes back to `queued`, due now, and the loop takes it again; it reads the Brain again and repeats nothing it already wrote. Once a minute the loop stops the steps whose wait ran out (`stop_reason = 'wait_expired'`, at most 500 a sweep). A waiting step counts as `waiting_for_person` in `GET /api/teams`, and keeps a research round open. Archiving a Brain stops its waiting steps too (`stop_reason = 'brain'`). How long a wait lasts is the Brain's `brain.person_wait_days` (0049; 1 to 90, default 7). A step that ran out is "Durdu": its handover says how many days it waited, one log line (`note`, verb `wait_expired`) says so in its job, and the item it waited on closes (`dismissed`, decision `expired`) once no other step waits on it.

**A step asks (A1.1, 0049; R10).** A handler ends its run with `wait`: a question (`{ reason: "question", question }`, the one shape `questionPayload`: the question, 2 to 6 choices `{ key, label }`, the agent's `pick` among them and its reason `why`) or an approval of what it made (`{ reason: "approve", title, what }`). The loop raises the run's events first (no follow-up is lost), writes one Bekleyen item (kind `question`, or `approve` with `payload.step_ask`) naming the task, puts the step to wait on it and writes one log line (`note`, verb `waits`, target `queue_item:<id>`). A question of another shape fails the step. A `question` item is decided with `{ decision: "choose", choice: <key> }`: the choice is kept as `payload.chosen` and the step goes on. When the loop takes the step again, its handler runs anew: it reads the Brain again through its tools and the answers through `tools.answers()` (its questions, approvals and caps, decided, oldest first), and repeats nothing it already wrote. A Bekleyen line of kind `question` carries `question: { question, choices, pick, why, chosen }`.

**A cap (A1.1).** When the money wrapper refuses a call over a cap a person can raise from the card (`RAISABLE_CAPS`: the step's own cap `task.budget_usd`, a research round's cap on its root), the step waits for a person on the `spend` item (reason `cap`) instead of stopping, and its run ends with `state: "person"`; the round's tasks not begun go on, and a refusal by the same round's cap waits on the same item. Any other cap (the card's, a named run's, the Brain's month, the month) stops the step with `stop_reason = 'cap'`. A Bekleyen line of kind `spend` carries `cap: { cap, raisable, waiting }`. Deciding the card: "Sınırı yükselt" is `{ decision: "approve", cap_usd }`, a number above the cap reached (at most `SPEND_CAP_MAX_USD`), taken only from a person who sees money (`403 not_allowed` otherwise); it becomes the cap (the step's `budget_usd`, or the round root's), one audit line `job.cap_raised` (`{ item, cap, from_usd, to_usd }`), and the waiting steps go on from the step that stopped. Approve with no number is refused while steps wait on a cap a number lifts (`400`), and a number on a card no number lifts is refused (`400`). "Bitir" is `dismiss`: the waiting steps stop with `stop_reason = 'cap'` and keep what they made; on a round's card the round's tasks not begun stop too.

**Why a job waits (A1.2).** `JobView` and `JobLine` gain `why: { step_id, reason, since, until } | null` (optional), set while the job is `queued` or `person`, null while a step runs and once it ended. `reason` is one of `JOB_WHY_REASONS`: `person` (a step waits for a person; `until` is its `wait_until`), `money` (a follow-up waits for its money: task state `waiting`, never a person), the reason of the loop's wait note on the step written after its last work (`model_down`, `cap`, `no_room`, `held_back`, `paused`), `later` (the step asked to come back; `until` is its `wake_at`), else `turn` (due, waiting its turn). `since` is when the wait began: `wait_since` for a person, else the step's newest log line that is not a wait note, or its start. A wait note counts only for twice the loop's spacing of them (10 minutes), as the cause may have passed; the loop writes one on one task a Brain, so other steps waiting for the same cause say `turn`. With several open steps, the one that has waited longest names the job's. An upload job has no `why` (null): its `upload` counts say where its drop stands.

### Bekleyen, the Queue (C7)

| Call | Success | Refusals |
|---|---|---|
| `GET /api/queue?state=open&brain=<slug>&kind=<kind>&before=<moment>&before_id=<id>&limit=<1..50>` | `200 { items: QueueLine[], next, next_id }`: the open items across the Brains, newest first by the key `(created_at, id)` (contract PR 2). A page ends with `next` (the last item's `created_at`) and `next_id` (its id); the next call sends both as `before` and `before_id` and starts after that item, so items that share a millisecond are never skipped. `before` alone (no `before_id`) starts before that moment. `state` is `open` only in v1. `brain` (optional) names one Brain, for the Onlar view. `kind` (optional) is a queue item kind. `limit` is 1 to 50, default 50. Served by `queue_open (created_at) where state = 'open'` and `queue_open_brain (brain_id, created_at desc, id desc) where state = 'open'` (ties on `created_at` are put in order by id). `QueueLine` is `{ id, kind, title, state, created_at, brain: { slug, name } \| null, points_at: { type, id } \| null, group_id?, other_claim_ids? }`. `other_claim_ids` (contract PR 3, optional, at most 5 ids): copied from `payload.other_claim_ids` of a `clash` or `approve` item of the Sorter, left out on other kinds. `queueReply` also has `total` (contract PR 3, optional): the number of open items the same query pages through, `before` left aside. With `brain`, it is read from `tally_sum`: `queue:open`, or `queue:open:<kind>` with `kind`. Without `brain`, it is the sum of those rows over every Brain, read Brain by Brain in one piece of work (each read names its Brain), plus the open items with no Brain, counted through `queue_open_unbrained`. `points_at.type` is `claim`, `record`, `task`, `report`, `output`, `brain_type`, `worker_card`, `thing_match`, and since contract PR 2 `clash_group` and `change_set`. `group_id` is the clash group of a `clash` item (part 3), left out when none | `400 bad_request` |
| `POST /api/queue/:id/decide` with `{ decision, reason?, note? }` | `200 { item }`: closes it (`done` or `dismissed`), writes who and when, keeps the decision word in `queue_item.decision` and the reason in `queue_item.reason`, and does what the kind means (the table below). Old kinds as before: approve a group (`brain_type` turns `approved`, with `approved_by`; `dismiss` turns it `dismissed`, contract PR 2), a card version (`worker_card` turns `current`), meeting bilgi (`proposed` turns `live`), a deck (`output` turns `approved`), a room report (the report is frozen, and may then be given to a link), a file's Brain (`sort`) | `400 bad_request` (a decision the kind does not take; a reason missing where it is needed, or given where none belongs). `404`. `409 already_decided`. `403 not_allowed` (the writer of a thing is never its approver, `data.md`). **A `note`** on one item is accepted and not kept (contract PR 3): `queue_item` is not sealed and holds no words a person typed. A note on a clash group is kept in `clash_group.note`, which is sealed |

**What a decision does to a fact (contract PR 2).** `DECISIONS_OF` in `values.ts` lists the decisions of every kind.

| Item kind | Decisions | What it does to the fact |
|---|---|---|
| `approve` (a waiting fact) | `approve`, `dismiss` | approve: `live`, `trust = 'confirmed'`, `confirmed_by` the person. dismiss: `rejected`, `retired_reason` = the reason code |
| `clash` | `keep_old`, `take_new`, `both_true`, or one of those through its group ("Clash groups", Phase 5) | keep_old: the new fact `rejected` (`retired_reason` `keep_old`), the older one confirmed. take_new: the new fact live and confirmed, each older fact it clashes with in the item's payload `superseded` (`retired_reason` `take_new`). both_true: both live and confirmed, and a `settled` tie from the new fact to each older one |
| `score` (spot check) | `right`, `wrong` | right: confirmed. wrong: `rejected` with the reason |
| `proposal` | `approve`, `dismiss` | the `brain_type` turns `approved` or `dismissed` |
| every other kind | `approve`, `dismiss` | as above |

`reason` is one of `REJECT_REASONS` (`misread`, `outdated`, `wrong_thing`, `keep_private`, `not_needed`; screen: yanlış okundu, eski, yanlış şeye bağlı, gizli kalmalı, gereksiz). It is required on `dismiss` of a fact item and on `wrong`, and refused elsewhere. `queue_item.decision` has no check in the database, because rows written before contract PR 2 may hold other words; the service holds the lists. `queue_decided` serves the count by week (T5).

### Toplantı (C8)

| Call | Success | Refusals |
|---|---|---|
| `POST meetings` with `{ title, day, text }` | `202 { task_id, record_id }`: the text is kept as a `record` of kind `meeting`, origin `typed`, level 2, and the `debriefer` (job `meet`) starts. It writes `need`, `ask`, `promise`, `objection` and `decision` with their passages as `proposed`, and one `approve` item in Bekleyen takes them in one go | `400 bad_request` (empty `text`, over 200,000 characters, a bad `day`). `404`. `409 brain_archived` |

A transcript **file** goes through "Upload from the screen" with `doc_kind = transcript`.

### The share link with a code, and the prospect's page (C11)

| Call | Success | Refusals |
|---|---|---|
| `POST links` with `{ report_id, sections?, days? }` | `201 { link: LinkView, path, code }`. The report must be a frozen room edition of this Brain. The service makes the token and a code, keeps only their hashes (`token_sha256`, `code_sha256`), and returns the code **once**. `path` is `/p/<token>`. `sections` defaults to every section that is not ours only; `days` defaults to 5 | `400 bad_request`. `404`. `409 brain_archived` |
| `POST /api/links/:id/extend` ("5 gün uzat") | `200 { expires_at }`: five days further, same address, same code (the database function `share_extend`, which writes an `audit` line) | `404`. `409 already_decided` (revoked) |
| `POST /api/p/:token/unlock` with `{ code }` (no sign-in) | `200 { ok: true }` | `403 wrong_code` (one try is counted; ten lock the link). `423 locked`. `404` (the token is wrong, expired, revoked, or its Brain is archived) |
| `GET /api/p/:token/page` with the code in the header `X-Share-Code` (no sign-in) | `200 { report, map, card }`. `report` is the link's own frozen room edition (`share_room_report()`), or `null`. `map` is a Map read made for the link: the things that are not people, level 2 or lower, under the share account. `card` is `{ title, tags, groups }` with the groups `shape`, `what` and `run` only (`share_card()`): never `who`, never `for_us`. Every open writes a `share_open` line. Money fields are `null`; there are none | `404`. `423 locked`. `403 wrong_code` |

**The lock holds only if every guest request counts.** Every guest request, the unlock call and the page call alike, runs `share_unlock()` first, in a transaction of its own that commits also when the answer is `wrong`. A wrong code on the page call counts a try, like the unlock call. The answer of `share_unlock()` is how the handler tells the three refusals apart: `none` is `404`, `locked` is `423`, `wrong` is `403`. Only on `ok` does the request go on to read, in its own transaction. A handler that reads without asking first lets a guess go uncounted.

The prospect's page `/p/<token>` asks for the code, then shows the report, the Map and the card. It is read only. The code is checked **inside** the database (`data.md`, "What a share link reads"), so a request that is wrong in any part reads nothing.

### Archive a Brain (C12)

| Call | Success | Refusals |
|---|---|---|
| `POST archive` | `200 { brain: BrainCard }`: sets `life = archived` (migration 0037; before it, `state = archived`), keeps its `state` and `phase`, stops its queued and waiting tasks (`stopped`, with the reason `brain archived` in `handover`), and its links stop reading at once. Calling it again answers `200` with the same card | `404`. `403 not_allowed` (our own Brain cannot be archived) |
| `POST pause` (0037, Duraklat) | `200 { brain: BrainCard }` with `life = paused`. The loop takes none of its tasks; they stay queued and run again on resume. It can still be read and asked, and its links still read. One audit line `brain.pause`. Our own Brain may pause. Calling it again answers `200` and writes nothing | `404`. `409 not_allowed` (the Brain is archived or to be deleted) |
| `POST resume` (0037) | `200 { brain: BrainCard }` with `life = active`. One audit line `brain.resume`. Again: `200`, nothing written | `404`. `409 not_allowed` (the Brain is not paused) |
| `POST unarchive` (0037) | `200 { brain: BrainCard }` with `life = active`; its stopped tasks stay stopped. One audit line `brain.unarchive`. Again: `200`, nothing written | `404`. `409 not_allowed` (the Brain is not archived) |

**A Brain's life (migration 0037).** `BrainCard.life` is `active`, `paused`, `archived` or `to_be_deleted`. A closed Brain (archived or to be deleted) is read only, and every write that names it answers `409 brain_archived`. `state` no longer takes `archived`: it says only what the Brain is (ours, target, prospect, customer, sector). The moves the database allows: active and paused both ways, active or paused to archived, archived to active, archived and to be deleted both ways. Our own Brain is only ever active or paused. No call moves a Brain to `to_be_deleted` yet (the danger zone, a later task).

Destroy and Copy out stay out of v1.

## Phase 5: contract PR 2 (migrations 0019 to 0023)

Contract PR 2, written by task G5 and approved by esad on 6 Dec 2026. The shapes are in `packages/contracts/src/api.ts`. The tables and rules are in `data.md`, `intake.md`, `worker.md` and `events.md`. Where a call belongs to a job that is not built yet, the call is fixed here so that job builds to it and needs no contract change of its own.

**Rules.**
- Each path starts with `/api/brains/:slug/` unless it says otherwise. A Brain you may not see answers `404 not_found`. Every call can answer `401`, every write `403 cross_site` and, in an archived Brain, `409 brain_archived`. The table of each section lists only what is more.
- **Every list read is bounded and keyed.** It has a `limit` and a key to go on from (`before`, `after`, or an opaque cursor), never an offset, and the index that serves it is named. A cursor is text the screen only sends back and never reads. A bad cursor is `400 bad_request`.
- **Counts come from `tally_sum`** (`data.md`, part 4 of this contract), never from counting a Brain's or a drop's rows on load.
- **Fields added to a reply that already exists are optional**, so a screen or a service built before this contract still parses it. Every such field names the job that sends it.

### Sırada: tasks that wait

| Call | Success | Refusals |
|---|---|---|
| `GET /api/tasks?state=<queued\|waiting>&brain=<slug>&after=<cursor>&limit=<1..50>` | `200 { tasks: TaskLine[], next }`: tasks waiting for their turn, next first (`wake_at`, then id). `brain` (optional) names one Brain. `limit` is 1 to 50, default 50. `next` is an opaque text to send back as `after`, or `null` when the page was not full. `queued` is served by `task_due (wake_at) where state in ('queued', 'running')`, `waiting` by `task_waiting (wake_at, id) where state = 'waiting'`. `TaskLine` is as in C6. `cost_usd` follows the money rule | `400 bad_request`: any other state, a bad cursor, a bad limit. `404` (no such Brain) |

### Phases

A company Brain's phase (`P0` to `P5`, migration 0015) has a gate for each phase: items that must be ticked before the Brain leaves it. The ids and flags are `PHASE_GATES` in `packages/contracts` (`auto`: the system ticks it from a fact or a row and says which; the others take a hand tick; `exam` marks the exam gate). The words stay on the screen. Ticks and moves are rows of `phase_event` (`data.md`), only added. A Brain with no phase (our own Brain, a sector Brain) answers `404 not_found` to every call below (contract PR 3).

| Call | Success | Refusals |
|---|---|---|
| `GET phase` | `200 { phase, items, moves }`. `items` are the items of the current phase's gate: `{ id, auto, exam, tick: { by: { id, name } \| null, at, source } \| null }`, `tick` being the latest tick (an untick clears it) and `by` empty when the system ticked it. `moves` are the newest 20 moves, newest first: `{ id, at, from, to, missing, by, note }`. Read through the indexes `phase_event_item` and `phase_event_moves`. P5 has no gate: `items` is empty | `404` (our own Brain too) |
| `POST phase/ticks` with `{ item, on, note? }` | `200 { item }`: one `tick` row (`on: true`) or one `untick` row (`on: false`), by the person. Only an item with `auto: false` takes a hand tick. A tick on an item already ticked, or an untick on one not ticked, writes nothing and answers `200` with the item as it stands (contract PR 3, as `tickItem` does it) | `400 bad_request` (an unknown item, an auto item, `on` not a boolean, a note over 500 characters). `404`. `409 brain_archived` |
| `POST phase/move` with `{ to, note? }` | `200 { phase, missing }`: sets `brain.phase` and writes one `move` row in the same piece of work, with the items of every gate it crosses that have no tick (`missing`). A skip and a move backwards are allowed; a move backwards leaves none missing | `400 bad_request` (the same phase, not a phase, a note over 500 characters). `404`. `409 brain_archived` |

A system tick is written by the access service with no person and a `source` (`{ code, id }`: which fact or row the system saw). Which job writes them is the lead's call, and the handlers are a job of their own after this contract (B1c).

### Groups

| Call | Success | Refusals |
|---|---|---|
| `GET groups` | `200 { groups: GroupLine[] }`: the Brain's types that have at least one thing, most facts first, then most things, at most 50 rows (the screen shows 8 and puts the rest under Diğer, and shows a group from 3 things). `GroupLine` is `{ key, label, plural, area, source: 'core' \| 'pack' \| 'own', things, claims }`. The counts come from `tally_sum` (`group:<type key>:things` and `group:<type key>:facts`), never from counting on load. Our own Brain and a sector Brain answer `{ groups: [] }` | `404` |
| `GET groups/:key/things?after=<cursor>&limit=<1..100>` | `200 { things: { id, name, claims }[], next }`, by name then id, the unmerged things of that type. Served by `thing_type_name (brain_id, type_key, name, id) where type_key is not null and merged_into is null`. `limit` default 100. `next` is an opaque text to send back as `after`, or `null` when the page was not full. Our own Brain and a sector Brain answer `{ things: [], next: null }` | `400 bad_request` (a bad cursor or limit). `404` (no such type in this Brain) |

### Clash groups

The clashes between the same pair of files are decided once. A `clash` item belongs to the group of its pair: the record of its fact and the record of the first fact in its payload's `other_claim_ids`. The Sorter finds or makes the open group in the same write. B3 is built without it; B3's follow-up or B8 adds the one column to its write.

| Call | Success | Refusals |
|---|---|---|
| `GET clash-groups/:id` | `200 { group: { id, records: [{ id, title }, { id, title }], state, decision, open, created_at }, items: QueueLine[] }`. `open` is the count of its open items (`queue_open_group`, or `tally`); a group's items, open or decided, are read by `queue_group_items (group_id, created_at, id) where group_id is not null`, `items` the first 10 | `404` |
| `GET clash-groups/:id/items?after=<cursor>&limit=<1..100>` | `200 { items: QueueLine[], next }`: the rest of its items, keyed by `(created_at, id)` through `queue_group_items`, `limit` default 100 | `400 bad_request`. `404` |
| `POST clash-groups/:id/decide` with `{ decision, note?, except?: uuid[] }` | `200 { group, closed }`: in one piece of work, every open item of the group that is not in `except` is decided as the table above says, with the decision as each item's `decision`, and the group is `decided`. `except` has at most 100 item ids, each decided on its own later. `decision` is `keep_old`, `take_new` or `both_true` | `409 already_decided`. `400 bad_request` (a bad decision, a note over 2,000 characters, more than 100 in `except`). `404`. `409 brain_archived` |

"Güvenli olanları onayla" needs no call: facts that are live as onaysız are already live.

### Drops and uploads (contract PR 2, change 19; tasks F1, B2b)

A drop has no limit on its files. A file over 50 MiB, up to 2 GiB, goes in parts (`intake.md`, "Big files"). Every body and reply has its shape in `api.ts`: `batchBody`, `batchView`, `batchRead`, `seenBody`, `uploadStartBody`, `uploadView`, `partReply`, `uploadFinishReply`, `partsMissing`. `UploadView` is `{ id, batch_id, name, bytes, state, reason, part_bytes, parts, done: int[], record_id }`. New error codes: `400 never_load`, `409 upload_closed`, `409 parts_missing`, `411 length_required` (a one-call or part upload with no `Content-Length`).

| Call | Success | Refusals |
|---|---|---|
| `POST batches` with `{ batch_id, hint?, files?, bytes?, pages? }` | `201 { batch }`, or `200 { batch }` when it exists. `hint` ("Bu yükleme ne?") is a hint for the Sorter, at most 200 characters, never an instruction. `files`, `bytes` and `pages` are the preflight's estimate | `400 bad_request`. `404`. `409 brain_archived` |
| `GET batches?before=<moment>&limit=<1..50>` | `200 { batches }`: the Brain's drops, newest first (`batch_brain`), `limit` default 20 | `400 bad_request`. `404` |
| `GET batches/:id` | `200 { batch, settled, counts, summary }`. `counts` is the batch's `tally_sum` rows as `{ key: n }`, at most `TALLY_ROWS_MAX` (100; about 80 keys exist today): one keyed read, whatever the drop's size. `settled` is true when every file of the batch is **at rest**: `upload:sending` is 0, and `file:received`, `file:parsed` and `file:sorted` are all 0 (`sorted` means waiting for the Reader). The only resting states of a file are `read`, `needs_you`, `needs_ocr`, `skipped` and `failed`. Worked out from the counts. `settled` does not wait for facts that still go through the Checker and the Sorter: the summary written when a batch is first `settled` is an edition "şimdiye kadar", and B2b freezes it only when the batch's Sorter tasks are done. `summary` is the newest report of scope `batch` (change 17), or null | `404` |
| `POST files/seen` with `{ sha256: string[] }` (1 to `SEEN_MAX_HASHES`, 1,000) | `200 { seen: { sha256, record_id }[] }`: which of these files the Brain already has, for the preflight's "zaten Beyinde". Read through `record_brain_id_sha256_key`. It reads only hashes the server computed: a record of a parts upload has no `sha256` until the record service has checked it (`intake.md`, "Where files are kept"), so a claimed hash never answers `seen` | `400 bad_request` (none, over 1,000, a hash that is not 64 small hex letters). `404` |
| `POST uploads` with `{ batch_id, name, path, bytes, last_modified, sha256, doc_kind? }` | `201 { upload: UploadView }` (state `sending`, the R2 upload started), or `200 { skipped: "seen", record_id }` (an `upload` row in `seen`; only when a record of the Brain already has that hash as a hash the server computed). The `sha256` sent is kept on the `upload` row as a claim and is not written to the record | `400 bad_request` (the batch must exist; a name with a control character, NUL or `/`, or over 255 characters; a path over 1,000). `400 never_load` (the path or name is on the never-load list; an `upload` row in `refused`). `413 too_large` (`bytes` over `MAX_FILE_BYTES`; the body is small JSON, so this is checked on the number). `404`. `409 brain_archived`. `409 storage_full` (contract PR 3: the file would take the Brain past its allowance; "Storage" in Phase 6) |
| `PUT uploads/:id/parts/:n` with the raw bytes of part `n` | `200 { n, bytes }`. Every part but the last is exactly `UPLOAD_PART_BYTES` (8 MiB); the last is the rest. Sent again, it replaces. Each part streams through the Worker into R2 (R2's `uploadPart` needs a stream of known length, so the size is checked **from the `Content-Length` header before a byte is read**) | `400 bad_request` (`n` outside 1 to the upload's `parts`; a `Content-Length` smaller than `UPLOAD_PART_BYTES` for a part that is not the last, or smaller than the rest for the last part; a body that ends shorter or longer than its `Content-Length`, in which case no `upload_part` row is written). `411 length_required` (no `Content-Length`). `413 too_large` (`Content-Length` larger than `UPLOAD_PART_BYTES`, or for the last part larger than the rest; nothing was read). `409 upload_closed` (the upload is not `sending`). `404` |
| `GET uploads/:id` | `200 { upload: UploadView }`. `done` lists the parts kept: the resume after a lost connection | `404` |
| `POST uploads/:id/finish` | `201 { id, state }` (the record kept with its `sha256` empty until the record service has checked it, and its parser task queued, as C2), or `200 { skipped: "seen", record_id }` (a record with that computed hash arrived meanwhile: the parts upload is aborted). A file whose true hash turns out to be one already in the Brain ends `skipped` with the reason `duplicate` (`intake.md`) | `409 parts_missing` with `{ missing: int[] }` (at most 100 listed). `409 upload_closed`. `404` |
| `POST uploads/:id/abort` | `200 { upload }`, and `200` again when it is already aborted | `409 upload_closed` (the upload is kept, seen, refused or failed; contract PR 3). `404` |

- An upload still `sending` after `UPLOAD_ABORT_DAYS` (7) is aborted by the access service (state `aborted`), as R2 drops its parts then. The index `upload_open` serves the sweep.
- From F1 on, the one-call `POST files` writes an `upload` row too (`how = one_call`, in the same piece of work as the record; or `seen`; or `refused` with `never_load`), so every file of a drop has one line. Until then the batch read falls back to records.
- **Where the files are kept:** `brains/<brain id>/up/<upload id>` for a parts upload (`intake.md`).
- **What a screen may show of a drop** is the `tally` rows of its batch: `files`, `file:<state>`, `bytes`, `pages`, `facts`, `facts:live`, `facts:proposed`, `change:<kind>`, `area:<code>`, `spot`, `spot:right`, `spot:wrong`, `upload:sent`, `upload:sending`, `upload:kept`, `upload:seen`, `upload:refused:<reason>`, `upload:aborted`, `upload:failed` and `pii` (`data.md`, "Counts kept as work lands"). The kind `unread` of the review is the sum of the batch's refused uploads and its records `skipped`, `failed` and `needs_ocr`.
- **The batch summary** is a `report` of scope `batch`, its `scope_key` the batch's id (never a room edition). Its body: `lead` is the first of three to five sentences, `notable` the rest, and `changed` holds at most 10 lines (contract PR 3): the most important updates of the drop, ranked as `config/review.yaml` says, each with its facts. The other lists stay empty. Every sentence has its facts, so its level is worked out as for every report. Each new edition while the drop runs is "şimdiye kadar"; an edition is frozen only when the batch is `settled` and the batch's Sorter tasks are done (`settled` does not wait for them, see `GET batches/:id`). The `reporter` (job `report`) writes it as a map then a reduce: a sum for each group, then a sum of the sums. B2b builds it.

### Grades, gold cases, change sets (contract PR 2, changes 14, 16 and 24; tasks T7, T4, B10)

Every shape is in `api.ts`. New error code: `409 too_late` (an undo after its 30 days). Fields added to replies that already exist are optional: `TaskTrace.task.grade` (`{ total, passed, scores }`), `AnalysisWeek.graded` and `passed`, and `replaces` (the id of the file a new one stands in for) on `uploadFields` and `uploadStartBody`. The decide call of the Queue (C7) takes `fix` (`{ body, short? }`, what the worker should have written) only where a reason is needed, on `dismiss` of a fact item or on `wrong` (`decideBodyFor`); anywhere else it is `400 bad_request`. **A final output reaches Bekleyen only after its grade is written** (W6, B7, S2): a report or deck whose grade is not there yet is not an item.

| Call | Success | Refusals |
|---|---|---|
| `GET grades?worker=&before=&limit=<1..50>` | `200 { grades }`: newest first (`grade_brain`). A grade is `{ id, task_id, report_id, output_id, worker, card_n, total, passed, scores, created_at }`; `scores` is `[{ key, score: 0\|1\|2, why }]` | `400`. `404` |
| `GET gold?worker=&before=&limit=<1..50>` | `200 { cases }`: the rejections kept as test cases, newest first (`gold_case_worker`) | `400`. `404` |
| `POST gold/:id/retire` | `200 { case }`. A retired case stays and is no longer tested | `404` |
| `POST changes` with `{ instruction, area? }` | `202 { task_id }`: the person's words kept as a typed note, and the Düzeltici's task | `400`. `409 brain_archived`. `409 too_many_fixes` (contract PR 3: the Brain has 2 fixes being prepared, or 20 started in the last 24 hours: `config/duzeltici.yaml`; `message` says which. It stays 409: this contract lists no 429) |
| `GET changes?state=&before=&limit=<1..50>` | `200 { sets }`, newest first (`change_set_brain`) | `400`. `404` |
| `GET changes/:id` | `200 { set, by_action, examples }`: counts by action and the first 10 lines | `404` |
| `GET changes/:id/lines?after=<n>&limit=<1..200>` | `200 { lines, next }`, keyed by the line's number | `400`. `404` |
| `POST changes/:id/approve` | `202 { task_id }`: the set goes `approved`, then `applying`, and a task applies it in pages of `CHANGE_PAGE` (500) lines, each page one piece of work (`data.md`, "Change sets"). Who approved and when are kept (`decided_by`, `decided_at`). Reply shape `taskStarted` | `404`. `409 already_decided` (the set is not `proposed`, or a person already decided it). `409 brain_archived`. `403 cross_site` |
| `POST changes/:id/dismiss` | `200 { set }` with the set `dismissed`. Nothing was applied, so nothing is put back; its waiting new facts become `rejected`. Reply shape `changeDismissReply` | `404`. `409 already_decided`. `409 brain_archived` |
| `POST changes/:id/undo` | `202 { task_id }`: the set goes `undoing`, and a task puts every line back in pages of 500. A set is undone once. Reply shape `taskStarted` | `404`. `409 already_decided` (the set is not `applied`, or it was undone already). `409 too_late` (after `undo_until`, 30 days from `applied_at`). `409 brain_archived` |
| `POST files/:id/remove` | `202 { change_set_id, task_id }`: applied at once, with no proposal | `404`. `409` (the file is already removed or a set is busy) |
| `POST files/:id/resort` with `{ hint }` | `202 { task_id }`: the Sorter reads the file again with the hint | `400`. `404` |

- A set is applied and undone in pages of 500 lines, each page one piece of work. A fix has at most 2,000 lines.
- A `fix` proposal is approved in Bekleyen, not on a page of its own: it is a `queue_item` of kind `approve` with `payload { change_set_id }` and `points_at.type = 'change_set'`. `POST /api/queue/:id/decide` with `approve` does what `POST changes/:id/approve` does (and `dismiss`, what `POST changes/:id/dismiss` does), in one piece of work with closing the item. A `remove_file` is applied at once by the person's own action and has no item.
- A set is approved once and undone once. An undo is taken for 30 days after it was applied (`undo_until`); after that, `409 too_late`.

## Phase 6: contract PR 3 (migrations 0024 to 0027)

Contract PR 3, written by task G6. The owner's written yes: esad, 6 Dec 2026, 3:57 PM Istanbul, "ok for storage, personal data and wordings". The shapes are in `packages/contracts/src/api.ts`. Where a call belongs to a job that is not built yet, the call is fixed here so that job builds to it and needs no contract change of its own.

**Rules.** The same as Phase 5.
- Each path starts with `/api/brains/:slug/` unless it says otherwise. A Brain you may not see answers `404 not_found`. Every call can answer `401`, every write `403 cross_site` and, in an archived Brain, `409 brain_archived`. The table of each section lists only what is more.
- Every list read is bounded and keyed, and names its index. A bad cursor or limit is `400 bad_request`.
- Counts come from `tally_sum` (`data.md`, "Counts kept as work lands"), never from counting rows on load.
- Fields added to a reply that already exists are optional, so a screen or a service built before this contract still parses it. Every such field names the job that sends it.
- **New error codes** in this phase: `409 too_many_fixes` (`POST changes`, above) and, from change 20, `409 storage_full`.

### Sheets and personal data (change 5)

The fact sheet says who wrote it and what it replaced, and the sheets carry the spans of personal data. The new fields of `GET claims/:id` and `GET records/:id` are named in their rows (Phase 4, C3). A passage with a span is level 3 or more: a person below level 3 never gets it, and a person at level 3 or more sees it whole with its spans marked (`data.md`, "Contract PR 3").

### Sheets, paged (change 6)

The thing sheet reads at most 200 live facts and the source sheet at most 10,000 passages today, with no way to read on. Both get a way, keyed and bounded.

| Call | Success | Refusals |
|---|---|---|
| `GET things/:id/claims?after=<cursor>&limit=<1..200>` | `200 { claims: ClaimRef[], next }`: the thing's live facts after the first page, in the sheet's order (kind, then newest first, then id), through `claim_about_live`. `thingSheet` gains `claims_next` (optional: an opaque text, or null when the first page held them all). The sheet's first page stays at most 200 (`THING_SHEET_CLAIMS`). `limit` default 200 | `400 bad_request` (a bad cursor or limit). `404` |
| `GET records/:id/pages?after=<cursor>&limit=<1..500>` | `200 { pages, next }`, each page as in `recordSheet`, read at the asker's level as the sheet is (`record_seen`), through `passage_record_order`. `recordSheet` gains `pages_next` (optional). The sheet's first page becomes at most `RECORD_SHEET_FIRST` (500) passages, sent by the job that builds the paging. `limit` default 500 | `400 bad_request`. `404` |

### Personal data and the model (change 17)

| Call | Success | Refusals |
|---|---|---|
| `POST privacy` with `{ hold_level3 }` (a boolean) | `200 { hold_level3 }`: sets the Brain's switch (`brain.hold_level3`) and writes one `audit` line, `brain.hold_level3`, with `{ on }` only. Setting what is already set writes the line again and answers `200` | `400 bad_request`. `403 not_allowed` (only a person of level 4 may set it; turning it off sends level 3 text to a provider again). `404`. `409 brain_archived` |

`BrainCard` gains `hold_level3` (optional, sent by the switch's job). The rules the switch sets are in `events.md`, "Personal data and the model". A step it skips has the reason `held_back`.

### Storage (change 20)

Storage: 50 GB a Brain (`STORAGE_ALLOWANCE_BYTES`), a warning from 80%, new files refused when full (`409 storage_full`). The count is `tally_sum` `storage:bytes` (`data.md`, "Contract PR 3").

| Call | Success | Refusals |
|---|---|---|
| `GET storage` | `200 { used_bytes, allowance_bytes, level }`: `used_bytes` from `tally_sum` (`storage:bytes`); `allowance_bytes` is `STORAGE_ALLOWANCE_BYTES`; `level` is `warn` from 80% of the allowance, `full` from 100%, else `ok`. The upload panel shows the warning | `404` |

`POST files` and `POST uploads` refuse a file when `used_bytes + bytes > STORAGE_ALLOWANCE_BYTES`: `409 storage_full`, checked on the file's `bytes` against `used_bytes` before anything is stored. A file that exactly fills the allowance is taken, and `level` then reads `full`. **Removing a file frees no space:** a removed file keeps its stored copy and keeps counting until the Brain is erased, so a full Brain takes no new file short of erasure, and the screen never promises "remove files to make room". Files already on the way are not counted until they are kept, so a drop may pass the allowance by what is in flight. Pages a worker fetches are counted and never refused. The handlers and the screen line are the storage job's.

## Phase 7: contract PR 4 (C13)

Contract PR 4, written by task C13. The owner's yes: esad, 8 Dec 2026, "yes on the contracts". The shapes are in `packages/contracts/src/api.ts`. The rules of Phase 5 hold. Every field added to a reply that exists is optional; the job named sends it. The database part (migrations 0028 to 0030) is its own pull request and is in `data.md`.

**New error codes.** `409 room_report_stale` (W6 need 6) and `429 too_many_requests` (S4 need 2, on `/api/p/*` only).

| Call | Success | Refusals |
|---|---|---|
| `POST files/:id/level` with `{ level }` (1 to 4) (SL1b) | `200 { level, level_by: "hand" }`. In one statement it writes `record.sensitivity`, `sorted_by = 'hand'` and `sort_conf = null`, on an `upload`, `import` or `share_link` record that is not removed, and writes one `audit` line `file.level` with `{ from, to }` only. The database moves the file's passages and facts at once. A level a person set is never changed by the model. Shapes `fileLevelBody`, `fileLevelReply` | `400 bad_request`. `403 not_allowed` (lowering needs a person of level 4; raising is open to any signed-in person; until wave 5 every signed-in person is 4). `404`. `409 brain_archived` |
| `GET links` (S4 need 1) | `200 { links: LinkView[] }`: the Brain's links, newest first, at most 20, without hashes (`linksReply`) | `404` |
| `POST /api/links/:id/revoke` (S4 need 1) | `200 { link }` (`revokeReply`): `revoked_at` is set once, and one `audit` line `share_link.revoke`. The link stops reading from the next statement | `404`. `409 already_decided` (already revoked) |
| `GET /api/p/:token/claims/:id` with the code in `X-Share-Code` (S4 need 6) | `200 { short, body, record: { title, url, doc_date } \| null }` (`sharedClaimReply`): one fact named in a line of the body that `share_room_report()` returns (the guest has no right on `report_claim`), read by the guest account under the row rules of "What a share link reads". It runs `share_unlock()` first, as every guest request does | `404` (not a fact of the link's report, or not one the link may read). `423 locked`. `403 wrong_code`. `429 too_many_requests` |
| `GET find?q=&limit=<1..8>` (Git search) | `200 { things: { id, name, section_code }[], records: { id, title }[] }` (`findReply`), at most `limit` of each, read at the asker's level: case-insensitive in Turkish (`lower` under `tr-TR`), anywhere in a thing's `name` and `aliases` and a record's `title`; merged things and removed records left out; things before records, most bilgi first. `q` is 2 to 200 characters, wildcards escaped | `400 bad_request`. `404` |

**Fields added to replies that exist.**
- `FileLine` (SL1b): `level` (1 to 4, the record's `sensitivity`) and `level_by` (`rule`, `model`, `hand`, or null while unsorted: `record.sorted_by`). The upload review shows the level with a control to change it.
- `QueueLine`: `headline`, `group` and `match: { noun, a: { name, source }, b: { name, source } }`, the parts that are packed into `title` today, split by U+001F. `title` stays for old screens. No part above the reader's level is sent: each of `headline`, `group`, `match.a` and `match.b` (name and source) is sent only when its level is at most the reader's, else it is left out (a source is null). A part's level is the level of what it names: a name, a headline or a group takes the highest level of the item's facts and things it is drawn from (`claim.sensitivity`, `thing.sensitivity`), and a source takes its record's `sensitivity`; a part whose level cannot be found counts as 4.
- `claimSheet.claim.created_at`: when the Brain learned the fact (the date a clash with no file falls back on).
- `changesBody.claim_id`: the fact a person started a fix from (today a `[bilgi:<id>]` first line). `changeSetView.title`: a short title for the set.
- `LiveStep.cost_usd` and its token fields are `null` for a role that may not see money (money rule C10); the service sends null, not only the screen hiding them. `LiveStep.file`: `{ id, name }` of the record the step worked on, only when its level is at most the reader's, else null. The live read names no Brain beyond `brain_slug` and `brain_name`.
- `batchView.made_by`: `{ id, name }` of the person who made the drop, or null. So "my drop" means the person's drop, not this browser's.
- `POST research` answers `202 { task_id, already_open? }` (`researchStarted`, W5C): `already_open` is true when the Brain already had an open round, and `task_id` is that round's root. No second round is started: the call locks the Brain's row (`select … for update`) before it looks for an open round.
- `ResearchRound.close`: `{ state, report_id }` of the round's `research-close` task and the edition it asked for, or null (W6 need 4).
- `CardField.claims`: the facts a card value rests on, at most 5, written by `research-close` (W6 need 1). A value with none is not written. Since contract line C4 (10 Dec 2026) the close writes it: a found value names the facts its kept part cited (refs), and a value written with no refs drops an older list. A share link's card never carries it (the access service takes it off).
- `prospectPage.expires_at` (S4 need 4): the end of the link's own open link, read by the guest account through `share_expires_at()` (C13b, migration 0031), never through the access service's pool. `prospectPage.questions: { code, body }[]` (S4 need 5): the questions of the shown sections that no fact this link may read answers, read by the guest account, in section and question order, at most 50. The guest account already reads `question` of the shown sections.

**New Bekleyen items (C7).**

| Item | Decisions | What it does |
|---|---|---|
| `approve` with `points_at.type = 'report'` and `payload { report_id }` (`roomReportPayload`; W6 need 6) | `approve`, `dismiss` | approve: the room report is frozen (`frozen = true`), then `p0-dis-beyin` is ticked by the system. A linked fact that is no longer room-safe makes the database refuse the freeze: `409 room_report_stale`, and the item stays open. dismiss: the report stays unfrozen and is never given to a link; no reason is asked |
| `approve` with `points_at.type = 'record'` (`points_at.id` is the round's most cited record of that host) and `payload { site: <host> }` (`siteItemPayload`; R4), title "Bu site bu şirketin mi?" | `approve`, `dismiss` | approve: the card's `Web sitesi` field is written with the host and state `confirmed`, so the site's facts count as given. dismiss: nothing changes; the site stays unconfirmed and no second item is made for that host. Made by `research-close` once a round at most, for the one unconfirmed host most cited by its sample, when the card has no `Web sitesi` |

## A Brain's sections (contract yes line 15; migration 0039; tasks S3-02, S3-03)

Each Brain keeps the letters of its kind. A letter never changes, and a section is never added or taken away. A Brain may give each section its own name, colour and definition. What it does not change stays as the kind says (`section`, from `config/sections.yaml` and Kurallar). A colour is a token name: `data-1` to `data-6`. The kind's colours are token names too (a section that is ours only may be `grey-4` or `grey-5`). The shapes are `brainSectionsReply`, `brainSectionBody` and `brainSectionReply` in `packages/contracts/src/api.ts`.

| Call | Success | Refusals |
|---|---|---|
| `GET sections` | `200 { sections_version, sections }`: every section of the Brain's kind, in screen order. Each line has the letter, `us_only`, `pos`, the `name`, `color` and `definition` the Brain uses, the kind's own three in `default`, and in `own` which of the three the Brain changed | `404` |
| `PATCH sections/:code` with any of `{ name, color, definition }` | `200 { sections_version, section }`. Writes the Brain's own values. A field left out keeps what it has; `null` takes it back to the kind's. A value equal to the kind's is not kept. One `audit` line `brain.section` with `{ code, name, color, definition }`, each a boolean: was it sent. A definition that changes raises `sections_version` by one; a name or a colour does not, because it moves nothing | `400 bad_request` (a colour that is not `data-1` to `data-6`, an empty name, a name over 60 or a definition over 2000 characters, or nothing sent). `403 not_allowed` (only founder and engineer). `404` (no such Brain, or a letter its kind does not have). `409 brain_archived` |
| `POST sections/:code/reset` | `200 { sections_version, section }`: the section is as its kind says again. One `audit` line `brain.section_reset` with `{ code }`. If the definition was the Brain's own, `sections_version` goes up by one | `403 not_allowed`. `404`. `409 brain_archived` |

`GET /api/brains/:slug` (`sections`), the Map (`GET map`) and a share link's Map show the Brain's own names and colours. `color` there is now a token name, not hex. The screen did not read it.

## A Brain's package (migration 0038; sitting 3, tasks S3-10 and S3-11)

The owner's yes: contract lines 16 and 21 of 10 Dec 2026. The shapes are in `packages/contracts/src/api.ts` (`packageReply`, `packageBody`, `liftBody`, `liftReply`). The tables are in `data.md`, "A Brain's package".

A package is what a customer signed: a work allowance a month, an allowance per team, a small reserve that keeps Ask answering, storage, seats, teams and research rounds, a start and an end, and the paper it comes from. A Brain has at most one open package. A Brain with none (a prospect's) runs on the house numbers, and its storage is the default, 50 GB (`STORAGE_ALLOWANCE_BYTES`, the same number as `default_storage_bytes` in `config/packages.yaml`). Money is in dollars. A month is a UTC calendar month.

| Call | Success | Refusals |
|---|---|---|
| `GET package` | `200 { package, storage_bytes, month, lifts }`: the open package or null, the storage in force (the package's, or the default), the first day of this UTC month, and this month's lifts, oldest first | `404` |
| `PUT package` with `{ month_usd, storage_bytes, ask_reserve_usd?, per_team_usd?, seats?, teams?, rounds?, starts_on?, paper? }` (founders only) | `200`, the same reply as `GET package`. The new package is open from `starts_on` (today, UTC, when left out). It takes effect at once, so `starts_on` is today or earlier. The open one, if any, ends on that day in the same transaction. One `audit` line `package.set` with `{ package, closed }` (ids only) | `400 bad_request` (a bad field; an Ask reserve over the month; a start after today, UTC; a start on or before the open package's start). `403 not_allowed` (not a founder). `404` |
| `POST package/lifts` with `{ amount_usd, reason }` (founders only) | `201 { lift }`: a lift of the work allowance for this UTC month. The reason is one line, 1 to 500 letters. One `audit` line `package.lift` with `{ lift, month, amount_usd }` | `400 bad_request` (an amount of 0 or less, no reason). `403 not_allowed`. `404` |

**Money (C10).** `GET package` and `PUT package` send `month_usd`, `per_team_usd`, `ask_reserve_usd` and each lift's `amount_usd` only to a role that sees money (`founder`, `engineer`). Any other role gets `null` in them.

**Storage follows the package.** `GET storage` answers the package's `storage_bytes` as `allowance_bytes`, and its `level` is worked out on it. `POST files`, `POST uploads` and `POST uploads/:id/finish` refuse a file past the package's storage with `409 storage_full`, as they did at 50 GB. A Brain with no package keeps the 50 GB default.

Not built yet: the money wrapper does not read the package's month, per-team allowance, Ask reserve or lifts. Tasks wait at a limit from task S3-13 on. Seats, teams and rounds are stored and shown, not enforced.

## Later phases

Anything not listed above gets its calls when its task starts. They are added to this page first.
