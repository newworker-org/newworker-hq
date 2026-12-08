# H3d. The fact sheet says who wrote it and what it replaced; personal data is marked on both sheets

Written 6 Dec 2026 for the v1 lead, after contract PR 3 (PR 162, change 5 and its masking words; A2's "Contract need 2"). Builder: Sonnet. Size M: access service and the sheets. One pull request; then a fresh reviewer reads only this brief and the diff.

**Start only when all are merged into `origin/main`:** contract PR 3 (`claimSheet.claim.origin`, `replaces`, `replaced_by`, `about`, `claimSheet.claim.passage.pii`, `recordSheet.record.pages[].pii` in `packages/contracts/src/api.ts`; the index `claim_replaced_by` of migration `0025`), A2 (`t/A2-clash-compare`) and A4 (`t/A4-turkish-true`): both edit `apps/hq/src/sheets/FactSheet.tsx` and `sheets/words.ts`. If one is missing, stop and say so. H3e (sheets paged) waits for this task: you both edit `services/access/src/data/sheets.ts`.

## Where and how

- `git -C /home/user/newworker-hq fetch origin`, then `git -C /home/user/newworker-hq worktree add -b t/H3d-fact-sheet /home/user/wt/H3d origin/main`, then `pnpm install --frozen-lockfile` in it. Work only there.
- Never `git stash` (all worktrees share one stash list): commit or copy instead. Commit early, once per step, plain messages that say what changed and why, ending with:
  ```
  Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>
  Claude-Session: https://claude.ai/code/session_016o35dVAdr5VaSqmBsCF456
  ```
- Never push, open a PR or merge. `git fetch` again before you finish; if `origin/main` moved, merge it and say so.
- Read this brief, the repository's `CLAUDE.md`, `design/README.md`, `docs/contracts/api.md` (C3 "The sheets behind a dot"; Phase 6 "Sheets and personal data"), `docs/contracts/data.md` ("Personal data", "Levels"), and `/mnt/project-files/hq-build/agent-rules.md`. `/mnt/project-files` is a slow network mount: read by exact path, never search it. Build from this brief alone.

## Why

The "Elle düzeltildi" mark comes only from the reply of `POST claims/:id/replace`, so it is lost on reload (A2 step 6). The sheet cannot show the fact a fix replaced or the newer one that replaced it. And the contract now says plainly: a passage with personal data is level 3 or more, a person below level 3 never gets it, and a person at level 3 or more sees it whole with its spans marked. A screen line says who may see it ("yalnızca 3. düzey ve üstü görür"), never that it is hidden.

## Steps

1. **The fact sheet read** (`services/access/src/data/sheets.ts`, `claimSheet` only):
   - Select `c.origin`, `c.replaces::text`.
   - `replaced_by`: the newest claim of the Brain whose `replaces` is this claim and that the asker may see (the same `CLAIM_SEEN` condition), `order by created_at desc, id desc limit 1`, served by `claim_replaced_by`. Null when none.
   - `replaces` is sent only when the asker may see that older claim (same condition); else null. Never send an id the asker may not open.
   - `about`: `{ id, name }` of the thing the claim is about when the asker may see it (the rule `thingSheet` uses: `thingSeen`, level, area, person kinds from level 3), else null.
   - The passage gains `pii` (its `passage.pii` spans, as stored) when the passage is shown; left out when the column is empty.
   - All parameters. One statement each, no loop.
2. **The source sheet read** (`services/access/src/data/sheets.ts`, `recordSheet` only): read `p.pii` with each passage. When passages are joined into a page's `text` (`"\n\n"` between them), shift each passage's spans by where that passage starts in the page text. **Offsets are code points** (the record service counts Python string indexes, which are code points), so the shift is the code-point length of what comes before (`Array.from(...).length`), never `string.length`. A page with no span leaves `pii` out. Do not change the passage limits or order (H3e pages them).
3. **The screen** (`apps/hq/src/sheets/FactSheet.tsx`, `SourceSheet.tsx`, `sheets/words.ts`, `sheets/parts.tsx` if the mark is shared; new `sheets/pii.ts` for the pure part):
   - `markSpans(text, spans)` in `sheets/pii.ts`: splits a text into plain and marked pieces by **code-point** offsets (`Array.from(text)`), clamping spans to the text and skipping bad ones (start ≥ end, overlap). Pure, tested.
   - Fact sheet: the passage's spans are shown marked (a `<mark>` styled with tokens only: a grey underline or a grey ground, no new colour, no yellow). When the passage has a span, one line under it: "Kişisel veri içerir: yalnızca 3. düzey ve üstü görür."
   - Source sheet: each page's spans marked the same way, and the same line once at the top of the text when any page has a span.
   - Trust word: when `origin` is `hand`, the trust word is "Elle düzeltildi" (A2 left `TRUST_WORD` as it is; put the rule where A2 shows the word after a fix, so a reload shows the same).
   - `replaces` set: a line "Önceki hâli" that opens that fact's sheet (the sheet's own link form). `replaced_by` set: a line "Bu bilgi düzeltildi. Yeni hâli" that opens the newer one. `about` set: the thing's name, opening its sheet, where the sheet names what a fact is about (if it already shows it, use the field and change nothing else).
   - No screen text says personal data is hidden or masked.
4. **Tests**
   - `services/access/test/db/sheets.test.ts` (add; its own Brain, Örnek data, values from the reserved space used in `services/record/tests/test_personal.py`):
     - A hand fix (`POST claims/:id/replace`), then `GET claims/:new`: `origin: "hand"`, `replaces` the old id; `GET claims/:old`: `replaced_by` the new id; two fixes in a row: `replaced_by` is the newest.
     - `replaces` and `replaced_by` are null when the other claim is above the asker's level (use the asker view the tests already build).
     - `about` set for a fact about a thing; null for a fact about none.
     - A passage with `pii` spans: the fact sheet's passage carries them; the source sheet's page carries them shifted for the second passage of a page, with a character outside the Basic Multilingual Plane in the first passage so a code-unit shift would be wrong.
     - Replies parse with `claimSheet` and `recordSheet`.
   - `apps/hq/src/sheets/pii.test.ts` (new): `markSpans` with plain text, with an emoji before a span, with an out-of-range and an overlapping span.
   - `apps/hq/src/sheets/sheets.test.tsx` (add; `fetch` mocked with Örnek data parsed through the contract shapes): marks and the level line on both sheets; "Elle düzeltildi" from `origin: "hand"` on a fresh read; the two links; no text contains "gizli" or "maskel".
   - `look.test.ts` still passes.

## Do not

- Touch `db/migrations`, `docs/contracts`, `packages/contracts`, `db/probes`, `services/record`. If you need one, stop and report it.
- Change `thingSheet`, the passage limits, or `replaceClaim` in `sheets.ts` (the tie carry-over of a hand fix is a separate fix, not this task).
- Show a span below level 3: the database never sends such a passage; do not add a path that could.
- Write a bare `filter`, `blur` or `shadow` anywhere in `apps/hq/src` (a variable, a comment, a string): Tailwind scans source text and emits CSS that `look.test.ts` refuses. Screen words in plain Turkish. Sample names start with "Örnek".
- Build SQL from text.

## Checks

- `pnpm with-db pnpm --filter @hq/access test:db` and `pnpm --filter @hq/app test`, pasted.
- `pnpm check` pasted whole. Locally pgvector 0.6.0 makes two `meaning-index-script` tests fail and stops the check before the leak probes: copy `/mnt/project-files/hq-build/check-db-local.ts` into the worktree's `scripts/` (never commit it), run it, and paste that too. CI is the judge.
- Screenshots: Playwright, `deviceScaleFactor: 1`, `pnpm dev:hq` with `page.route("/api/**")` answering Örnek data through the contract shapes (script outside the repo, never committed), at 1536x730 and 390x844: a hand-fixed fact after reload, a fact with a marked passage, a source page with marks. Into `/mnt/project-files/hq-build/shots/H3d/` with `LIST.txt`. Look at each yourself.
- Report: one line per file, the checks with what they printed, the shot list, what you did not do, and anything this brief did not expect.
