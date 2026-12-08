# H3a. The Map at scale: `GET map?per_area=`, and the Map draws the server's rest

Written 6 Dec 2026 for the v1 lead, after contract PR 3 (PR 162, change 21, from A1's "Contract needs"). Builder: Sonnet. Size M: access service and the Map. One pull request; then a fresh reviewer reads only this brief and the diff.

**Start only when both are merged into `origin/main`:** contract PR 3 (`mapQuery`, `MAP_PER_AREA_DEFAULT` and the optional `sections[].things`, `sections[].rest`, `rest_ties` in `packages/contracts/src/api.ts`) and A1 (`t/A1-map-scale`: `apps/hq/src/map/summarise.ts`). If one is missing, stop and say so. H3b waits for this task (you both edit `services/access/src/data/brains.ts`).

## Where and how

- `git -C /home/user/newworker-hq fetch origin`, then `git -C /home/user/newworker-hq worktree add -b t/H3a-map-per-area /home/user/wt/H3a origin/main`, then `pnpm install --frozen-lockfile` in it. Work only there.
- Never `git stash` (all worktrees share one stash list): commit or copy instead. Commit early, once per step, plain messages that say what changed and why, ending with:
  ```
  Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>
  Claude-Session: https://claude.ai/code/session_016o35dVAdr5VaSqmBsCF456
  ```
- Never push, open a PR or merge. `git fetch` again before you finish; if `origin/main` moved, merge it and say so.
- Read this brief, the repository's `CLAUDE.md`, `docs/contracts/api.md` (Phase 3, `MapReply` and "The Map at scale"), and `/mnt/project-files/hq-build/agent-rules.md`. `/mnt/project-files` is a slow network mount: read by exact path, never search it. Build from this brief alone.

## The rule (api.md, "The Map at scale")

`GET map?per_area=<1..200>` (default 100; `400 bad_request` otherwise). `things` holds at most `per_area` things of each section, most claims first, then name, then id. Each `sections[]` entry gains `things` (every thing of the section that is not merged, listed or not) and `rest: { things, claims }` (the things left out and their summed live claims; `{ 0, 0 }` when none). `ties` lists only pairs whose two ends are both listed. A tie with an end left out is summed into `rest_ties: { a, section_code, n }[]`: `a` is the listed end, or `rest:<code>` when both ends are left out, and `section_code` is the left-out end's section. `total` counts every live claim, tie and hole of the Brain, listed or not.

## Steps

1. **The read** (`services/access/src/data/brains.ts`, `brainMap` and `brainMapOf` only; nothing else in the file):
   - `brainMap(tx, brainId, kind, perArea)`. Holes and section claims as today.
   - Things: one statement that ranks each thing in its section (`row_number() over (partition by t.section_code order by count(c.id) desc, t.name, t.id)`) and returns the listed ones (`rank <= $perArea`) with their claims and latest, plus, per section, the count and summed claims of all things and of the ones left out (a second grouped statement over the same ranked set is fine; never one query per thing or per section in a loop over things). A thing whose `section_code` is not among the reply's sections is left out of everything, as today.
   - Ties: one statement over the live `relation` claims between two different things that are not merged (as today), joined to the ranked set for both ends, grouped into: both listed → a pair `{ a: least, b: greatest, n }`; one listed → `{ a: <listed id>, section_code: <other's section>, n }`; both left out → `{ a: "rest:" || <the smaller of the two section codes>, section_code: <the other code>, n }` (two left-out ends in one section give `a = "rest:S"`, `section_code = S`). Sum `n` per group. Order `ties` by `a, b` and `rest_ties` by `a, section_code`.
   - `total.ties` is the sum of `n` over every tie, listed or summed. `total.claims` and `total.holes` as today.
   - Parameters only, `perArea` among them. Never join text into SQL.
2. **The call** (`services/access/src/routes/api.ts`, the `/brains/:slug/map` handler only): parse `mapQuery.safeParse(c.req.query())`; a failure is `400 bad_request`; pass `per_area` to `data.brainMap(slug, perArea)` (and the line in `services/access/src/data/index.ts`; your lines only). The reply is parsed by `mapReply` as today.
3. **The screen** (`apps/hq/src/api/client.ts`: the map call; `apps/hq/src/map/summarise.ts`):
   - The map call asks `/brains/${slug}/map?per_area=${HUBS_PER_AREA}` (A1's constant in `summarise.ts`, 50 today). Import it; do not copy the number.
   - `summarise(map)`: when the reply has `rest_ties` or any `sections[].rest`, it builds the summed view from them and does not sum again: for each section with `rest.things > 0`, one rest ball (`restId(code)`, name as A1 writes it from `rest.things`, `claims: rest.claims`, `rest: rest.things`, `latest_at: null`), placed after that section's listed things; `ties` as sent, plus each `rest_ties` entry as a tie between `a` and `restId(section_code)` (skip one whose two ends are the same ball), summed per pair and ordered as A1 orders them. Without those fields it does exactly what it does today (an older service). Keep it pure.
   - `apps/hq/src/map/sample.ts`, if the development sample needs the new fields to show a rest ball, may gain them; nothing else under `map/`.
4. **Tests**
   - `services/access/test/db/map-per-area.test.ts` (new; its own Brain, Örnek things; plant in bulk with one `insert ... select generate_series` statement per table, then `analyze` the planted tables):
     - 250 things in one section and 10 in another, with claims so the order is known: `per_area=100` lists 100 and 10; `sections[].things` 250 and 10; `rest` `{ 150, <their summed claims> }` and `{ 0, 0 }`; the listed ones are the most-claimed, ties broken by name then id.
     - Ties: listed–listed in `ties`; listed–left-out in `rest_ties` with the listed id; left-out–left-out across two sections and inside one section with `rest:<code>`; `total.ties` equals the sum over all of them and equals the reply of `per_area=200` on a Brain small enough to list everything.
     - A Brain with fewer things than `per_area` answers what it answered before this task (`rest` all zero, `rest_ties` empty), and `total` is unchanged.
     - `per_area` of `0`, `201`, `1.5` and `x`: `400 bad_request`. No `per_area`: 100.
     - A scale case: 20,000 things and 40,000 ties in one Brain answer with at most `per_area` things a section, and the reply's JSON is under 200 KB. No wall-time bound, no fixed sleeps.
   - `apps/hq/src/map/summarise.test.ts` (add): a reply with `rest` and `rest_ties` gives one rest ball per section that has a rest, with the server's counts, and its ties re-pointed; a reply without them gives today's result (the existing tests pass unchanged).

## Do not

- Touch `db/migrations`, `docs/contracts`, `packages/contracts`, `db/probes`, `services/record`. If you need one, stop and report it.
- Change `brainCards`, `brainPage`, `card()` or `makeBrain` in `brains.ts` (H3b's), or any `map/` file but `summarise.ts` and `sample.ts`.
- Write a bare `filter`, `blur` or `shadow` anywhere in `apps/hq/src` (a variable, a comment, a string): Tailwind scans source text and emits CSS that `look.test.ts` refuses. Screen words in plain Turkish. Sample names start with "Örnek".
- Build SQL from text. `routes/api.ts`, `data/index.ts` and `api/client.ts` are shared: add only your own lines.

## Not in this task

- The share page's map ("follows the same rule"): there is no share page reading the map on `main` today. When it is built, it calls `brainMap` with a `per_area`.

## Checks

- `pnpm with-db pnpm --filter @hq/access test:db` and `pnpm --filter @hq/app test`, pasted.
- `pnpm check` pasted whole. Locally pgvector 0.6.0 makes two `meaning-index-script` tests fail and stops the check before the leak probes: copy `/mnt/project-files/hq-build/check-db-local.ts` into the worktree's `scripts/` (never commit it), run it, and paste that too. CI is the judge.
- Report: one line per file, the checks with what they printed (and the reply size at 20,000 things), what you did not do, and anything this brief did not expect.
