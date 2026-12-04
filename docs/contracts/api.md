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
| `POST /api/brains` with `{ name, kind, state?, sector? }` | `201 { brain: BrainCard }`. `kind` is `company` or `sector`. With no `state`, a company Brain starts as `target` and a sector Brain as `sector`. A company Brain takes `target`, `prospect`, `customer` or `archived`; a sector Brain takes `sector` or `archived`. Anything else, `ours` included, is `400 bad_request`: there is one own Brain, made by the seed. The slug is made from the name, with Turkish letters folded | `400 bad_request`, `401`, `409 slug_taken` |
| `GET /api/live?after=<cursor>` | `200 { steps: LiveStep[], cursor, reset }`. The screen asks again every second with the cursor it got. With no cursor, the latest 50 steps. With a cursor, the steps after it; the steps up to 500 numbers behind it come again only when a step was saved late among them. At most 1,000 steps in one answer, oldest first. `reset: true` means the answer is the latest 50 steps, as with no cursor, and the screen replaces its whole list: the step the cursor names is gone or is another step (the database was made again or restored), or the cursor is above every step. See `events.md` | `400 bad_request`: a cursor that is not one the service makes, or `after` given twice. `401` |
| `GET /api/live/today` | `200 { day, lines }`. `day` is today in Europe/Istanbul; `lines` counts the steps written since it began. The strip asks on load and again when the day changes, and adds the new steps it sees in between | `401` |
| `GET /api/month` | `200 { month, spent_usd, cap_usd }`. `month` is `YYYY-MM`, the month the caps count (the money wrapper's month window). `spent_usd` is the sum of `run_step.cost_usd` of the steps written in that month, never `task.spent_usd` or `task.held_usd` (`events.md`, Money rule 7). `cap_usd` is the `budget` row `month`, or `null` when there is none. Money is a number, as in `LiveStep.cost_usd`. The top bar asks it on load and after each new step it sees in Live | `401` |

`person` is `{ id, name, email, role }`.

`BrainCard` is `{ id, kind, slug, name, state, sector, phase, next_meeting, claims, gaps, updated_at }`. `phase` is `Phase` or `null` (migration 0015; our own Brain is always `null`). `claims` counts live claims, `gaps` counts live claims of kind `gap`, `updated_at` is the moment the newest claim was written, in any state, or the Brain's own when it has none.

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
| `GET counts` (the frame's count line) | `200 { facts, checked, in_clash, latest_at }`. `facts`: live facts. `checked`: live facts whose trust is `checked` or `confirmed`. `in_clash`: live facts in a `clashes` tie with another live fact whose periods overlap (data.md's "in clash"). `latest_at`: when the newest fact was written, in any state, or null | none beyond the rules |

`MarkView` is `{ id, kind, reason, answer_id, claim_id, by: { id, name }, at, undone_at }`.

`AskBackView` is `{ question, choices: { n, label, thing_id }[], picked, picked_at, open }`. `open` is true while it is not tapped and is still the conversation's newest turn.

`ConversationLine` is `{ id, day, started_at, last_at, turns, title, mine }`. `title` is the question of turn 1, or `null` when it is not yours and you are not a Yönetici.

`TurnLine` is `{ answer_id, conversation_id, turn, question, asked_at, state, known, thinking, kept, flagged, changed, asked_back }`. `question` is `null` on the same rule. `known` and `thinking` are counts. `changed` is true when a fact in its packet left `live` after it was made.

`AnswerState` is `working`, `ready`, `failed` or `stopped`, from the task's state.

## Phase 3: the Map and the frame (migration 0015)

**Rules.** Each path starts with `/api/brains/:slug/`. A Brain you may not see answers `404 not_found`. Every call can answer `401`. Both are reads: no new error codes.
- **Phase.** `Phase` is `P0`, `P1`, `P2`, `P3`, `P4` or `P5`. Screen words: P0 Bulundu, P1 Görüşüldü, P2 Açıldı, P3 Yükleniyor, P4 Sınanıyor, P5 Çalışıyor. A public Brain is P0 or P1; a customer's Brain is P2 to P5. Our own Brain has `null`. A new Brain starts with the phase its state gives: target P0, prospect P1, customer P3, sector P0, archived `null`.
- **The Map needs no new knowledge table.** A section is an area, a thing is a hub, the claims whose `about_id` is a thing are its bilgi, and `relation` claims are the ties between things.
- **Ids, names and counts only.** The Map carries no claim text, and of a question only its short `label`, never its `body`.
- **Only live.** Every count counts claims in the state `live`. A thing merged into another (`merged_into` set) is left out, with its ties; its claims are not moved onto the thing it was merged into.

| Call | Success | Refusals |
|---|---|---|
| `GET map` | `200 MapReply` | none beyond the rules |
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

## Later phases

Claims, things, sources, the Queue, workers, share links and file drop get their calls when their task starts. They are added to this page first.
