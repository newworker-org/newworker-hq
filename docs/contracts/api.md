# Contract 5: what the HQ screen asks the access service

The screen (`apps/hq`) talks only to the access service, under `/api`. Both sides use the shapes in `packages/contracts/src/api.ts`. A change here goes through the coordinator, like every contract.

## Rules

- JSON in, JSON out. Dates are text: a day is `YYYY-MM-DD`, a moment is ISO 8601.
- The session is a cookie the browser sends by itself. The screen never holds a token.
- Every answer that is not a success has the same shape: `{ "error": "<code>" }`, with an optional `message` for a person. Codes are fixed words in `snake_case`. The screen decides what to show from the code, never from the message.
- A Brain is named by its `slug` in an address, never by its id. A slug is small letters a to z, digits, and single dashes between them.
- No sign-in can arrive in two more ways than `401 not_signed_in`: a `401` with any other body, or a redirect to another site (Cloudflare's sign-in page). The screen treats both as `not_signed_in`.
- A Brain the person may not see answers `404 not_found`, the same as one that does not exist.
- A call that changes something (every method but `GET`, `HEAD` and `OPTIONS`) and comes from another site answers `403 cross_site`. The service checks `Sec-Fetch-Site`, or `Origin` when a browser does not send it. A call with neither is refused.
- A fault in the service answers `500 server_error`, with no details. The details go to the service's log.
- In phase 1 a person with the role `guest` cannot sign in: `403 not_on_the_list`. Guests read only through a share link. Nothing in phase 1 limits what a signed-in person sees, so a guest let in would see every Brain.
- E-mail addresses are compared in small letters. The database allows one person per address, whatever the capitals.

## Phase 1

| Call | Success | Refusals |
|---|---|---|
| `GET /api/health` | `200 { ok: true }` | none. No sign-in needed |
| `GET /api/me` | `200 { person }` | `401 not_signed_in`: no valid session and no valid Cloudflare Access token. `403 not_on_the_list`: Cloudflare let the address in, but it is not a person in the HQ, or the person is switched off |
| `POST /api/sign-out` | `200 { next }`. The HQ session is ended. `next` is an address the screen must go to right after, or empty. In production it is Cloudflare's own sign-out address, because Cloudflare keeps a session of its own | none |
| `GET /api/brains` | `200 { brains: BrainCard[] }`, our own Brain first, then by name in Turkish order. Archived Brains are listed too, with their state | `401` |
| `GET /api/brains/:slug` | `200 { brain: BrainCard, summary, sections: SectionCount[] }` | `401`, `404 not_found` |
| `POST /api/brains` with `{ name, kind, state?, sector? }` | `201 { brain: BrainCard }`. `kind` is `company` or `sector`. With no `state`, a company Brain starts as `target` and a sector Brain as `sector`. `ours` is refused: there is one own Brain. The slug is made from the name, with Turkish letters folded | `400 bad_request`, `401`, `403 cross_site`, `409 slug_taken` |
| `GET /api/live?after=<cursor>` | `200 { steps: LiveStep[], cursor }`. The screen asks again every second with the cursor it got. See `events.md` | `401` |

`person` is `{ id, name, email, role }`.

`BrainCard` is `{ id, kind, slug, name, state, sector, next_meeting, claims, gaps, updated_at }`. `claims` counts live claims, `gaps` counts live claims of kind `gap`, `updated_at` is the moment the newest claim was written, in any state, or the Brain's own when it has none.

`SectionCount` is `{ code, name, color, us_only, pos, claims }`.

`LiveStep` is one `run_step` row without `message`, plus the Brain's `slug` and `name`. It carries `seq`, the step's number. `cursor` is the highest `seq` sent so far, as text. An answer may hold steps the screen already has, because the service reads a short way behind the cursor: the screen drops them by `seq`.

## Later phases

Claims, things, sources, the Queue, workers, share links and file drop get their calls when their task starts. They are added to this page first.
