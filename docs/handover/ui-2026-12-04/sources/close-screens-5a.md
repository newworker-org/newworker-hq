# Close: screens page 5a "Build the Map and the Brain frame in the app"
Written 4 Dec 2026, 1:15 PM Istanbul, by thread cmsg_0167pzvP2kDwVnCsSdnbemZvATDHwsm1ZpRLGU8K4wvNiV. Budget used: 3 tasks, about 65 minutes, 9 helper runs (3 builders, 3 Opus-high reviews, 3 fix runs counted as builder resumes), 3 pull requests, 0 dollars.

## Pull requests (all reviewed, review fixes in; merge waits on his tap, card of 1:10 PM)
- **#122 S5a1** `t/S5a1-map-read`: migration 0015 (`brain.phase` P0-P5 from old state, null for own and archived; `brain.card` jsonb), `GET brains/:slug/map`, `GET brains/:slug/card`, `phase` on BrainCard, api.md "Phase 3", types in packages/contracts. Review pass (nits). CI green. Contracts yes 4 Dec 12:08 PM.
- **#123 S5a2** `t/S5a2-map`: `apps/hq/src/map/` (pure `place()` with one test per NOTES v2 rule; typed BrainMap, three 0.187.0, lazy; groups panel, size chart with Boşluk, dot card with Sor). Fixes after review: the rich `--nw-data-*` colours of the preview (doc-1..4 keep the old hex so Ask is unchanged), holes as outlines inside their things' balls. CI green.
- **#124 S5a3** `t/S5a3-frame`, stacked on 122 and 123 (merge those first): top bar of five places (Ekipler, Kurallar "sonraki sette"), Brain bar (menu, card drawing and company window, phase squares, live square, "Dış Beyin" + countdown, tabs per kind, health line, Biz/Onlar), Sor bar → column → Ask page on the one Ask store. Fixes after review: copy button hidden until a real view link exists, a test of the real card route, initials square, bold health numbers, Biz/Onlar left at 400 px.

## Calls (not ruled by him)
Archived Brains have no phase. A relation claim counts on its first thing. Aç not drawn (no thing page). Phase colours from data tokens (P4 white: no light-green token). "4g 12s" only from the dev sample: nothing gives the view link or its time yet. In Onlar the top bar stays ours.

## Left for the next page
- No public view link and expiry in the data (needed for the "Dış Beyin" copy and the real countdown).
- Map's dev sample has no customer-hidden area, so Onlar looks like Biz in shots; each Brain shows the same sample shape until 122 merges.
- Geçmiş keeps the key `c`. Nits of the #122 review: load-test brain insert has no phase, `things[].kind` is a plain string, `brainProblems()` only used by a test, no test that another Brain's answer leaves this hole open.
- This machine: `meaning-index-script.test.ts` fails on `main` too (pgvector without `halfvec`); `pnpm check` passes otherwise.
- Not tested on a real graphics card.

## Merged (4 Dec, 2:20 PM, on his tap "Merge all three")
#122 88a5e55, #123 aef9fcb, #124 cbdf445 (main merged into 124 first; CI green). Control thread told. The deploy needs migration 0015.
