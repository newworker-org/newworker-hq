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
| `GET /api/me` | `200 { person }` | `401 not_signed_in`: no valid session and no valid Cloudflare Access token. `403 not_on_the_list`: Cloudflare let the address in, but it is not a person in the HQ, the person is switched off, or the person is a `guest` |
| `POST /api/sign-out` | `200 { next }`. The HQ session is ended. `next` is an address the screen must go to right after, or empty. In production it is Cloudflare's own sign-out address, because Cloudflare keeps a session of its own | none but `403 cross_site` |
| `GET /api/brains` | `200 { brains: BrainCard[] }`, our own Brain first, then by name in Turkish order. Archived Brains are listed too, with their state | `401` |
| `GET /api/brains/:slug` | `200 { brain: BrainCard, summary, sections: SectionCount[] }` | `401`, `404 not_found` |
| `POST /api/brains` with `{ name, kind, state?, sector? }` | `201 { brain: BrainCard }`. `kind` is `company` or `sector`. With no `state`, a company Brain starts as `target` and a sector Brain as `sector`. A company Brain takes `target`, `prospect`, `customer` or `archived`; a sector Brain takes `sector` or `archived`. Anything else, `ours` included, is `400 bad_request`: there is one own Brain, made by the seed. The slug is made from the name, with Turkish letters folded | `400 bad_request`, `401`, `409 slug_taken` |
| `GET /api/live?after=<cursor>` | `200 { steps: LiveStep[], cursor }`. The screen asks again every second with the cursor it got. With no cursor, the latest 50 steps. With a cursor, the steps after it and up to 500 numbers behind it. At most 1,000 steps in one answer, oldest first. A cursor above every step there is (a database made again) is answered like no cursor. See `events.md` | `400 bad_request`: a cursor that is not 1 to 18 digits, or `after` given twice. `401` |
| `GET /api/month` | `200 { month, spent_usd, cap_usd }`. `month` is `YYYY-MM`, the month the caps count (the money wrapper's month window). `spent_usd` is the sum of `run_step.cost_usd` of the steps written in that month, never `task.spent_usd` or `task.held_usd` (`events.md`, Money rule 7). `cap_usd` is the `budget` row `month`, or `null` when there is none. Money is a number, as in `LiveStep.cost_usd`. The top bar asks it on load and after each new step it sees in Live | `401` |

`person` is `{ id, name, email, role }`.

`BrainCard` is `{ id, kind, slug, name, state, sector, next_meeting, claims, gaps, updated_at }`. `claims` counts live claims, `gaps` counts live claims of kind `gap`, `updated_at` is the moment the newest claim was written, in any state, or the Brain's own when it has none.

`SectionCount` is `{ code, name, color, us_only, pos, claims }`.

`LiveStep` is one `run_step` row without `message` and `call_id`, plus the Brain's `slug` and `name`. It carries `seq`, the step's number. `cursor` is the highest `seq` sent so far, as text. An answer may hold steps the screen already has, because the service reads a short way behind the cursor: the screen drops them by `seq`.

## Later phases

Claims, things, sources, the Queue, workers, share links and file drop get their calls when their task starts. They are added to this page first.
