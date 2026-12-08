# H3e. The sheets read on: a thing's facts and a source's text, paged; a thing's ties through `claim_to`

Written 6 Dec 2026 for the v1 lead, after contract PR 3 (PR 162, change 6). Builder: Sonnet. Size M: access service and the two sheets. One pull request; then a fresh reviewer reads only this brief and the diff.

**Start only when both are merged into `origin/main`:** contract PR 3 (`thingClaimsQuery`, `thingClaimsReply`, `recordPagesQuery`, `recordPagesReply`, `thingSheet.claims_next`, `recordSheet.record.pages_next`, `RECORD_SHEET_FIRST`, `THING_SHEET_CLAIMS` in `packages/contracts`; the indexes `claim_to`, `claim_about_live`, `passage_record_order` of migration `0025`) and H3d (`t/H3d-fact-sheet`: you both edit `services/access/src/data/sheets.ts` and the sheets on screen). If one is missing, stop and say so.

## Where and how

- `git -C /home/user/newworker-hq fetch origin`, then `git -C /home/user/newworker-hq worktree add -b t/H3e-sheets-paged /home/user/wt/H3e origin/main`, then `pnpm install --frozen-lockfile` in it. Work only there.
- Never `git stash` (all worktrees share one stash list): commit or copy instead. Commit early, once per step, plain messages that say what changed and why, ending with:
  ```
  Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>
  Claude-Session: https://claude.ai/code/session_016o35dVAdr5VaSqmBsCF456
  ```
- Never push, open a PR or merge. `git fetch` again before you finish; if `origin/main` moved, merge it and say so.
- Read this brief, the repository's `CLAUDE.md`, `design/README.md`, `docs/contracts/api.md` (C3; Phase 6 "Sheets, paged"; Phase 5 "Rules" on bounded reads), and `/mnt/project-files/hq-build/agent-rules.md`. `/mnt/project-files` is a slow network mount: read by exact path, never search it. Build from this brief alone.

## The calls (api.md, Phase 6, "Sheets, paged")

- `GET /api/brains/:slug/things/:id/claims?after=<cursor>&limit=<1..200>` → `200 { claims: ClaimRef[], next }`: the thing's live facts after the first page, in the sheet's order (kind, then newest first, then id), through `claim_about_live`. `limit` default 200. `400 bad_request` (a bad cursor or limit). `404`. `thingSheet.claims_next`: the cursor after the sheet's first 200, or null when they were all.
- `GET /api/brains/:slug/records/:id/pages?after=<cursor>&limit=<1..500>` → `200 { pages, next }`, each page as in `recordSheet`, read at the asker's level as the sheet is (`record_seen`), through `passage_record_order`. `limit` (passages) default 500. `recordSheet.pages_next`; the sheet's first page becomes at most `RECORD_SHEET_FIRST` (500) passages.
- A cursor is opaque text matching `OPAQUE_CURSOR`: base64url (no padding) of a small JSON you write and read back; a cursor that does not decode, does not parse, or fails its shape is `400 bad_request`, never a `500`.

## Steps

1. **A thing's facts** (`services/access/src/data/sheets.ts`):
   - Key `(kind, created_at, id)`, with `created_at` to the microsecond (as `data/queue.ts` writes its `ISO`). After the key: `c.kind > $k or (c.kind = $k and (c.created_at, c.id) < ($t::timestamptz, $i::uuid))`. Same `where` as `thingSheet`'s facts (live, `CLAIM_SEEN`), `order by c.kind, c.created_at desc, c.id desc`, `limit $n + 1` to know `next`.
   - `thingSheet` reads 201 to set `claims_next` (null when 200 or fewer), and still sends at most 200.
   - `thingClaims(tx, slug, id, view, after, limit)`; the thing itself is checked first as `thingSheet` checks it (`thingSeen`): a thing the asker may not see is `404`.
2. **The ties through `claim_to`** (`thingSheet`'s ties read): write it as two branches, `union all`, one on `c.about_id = $2` and one on `c.to_id = $2 and c.about_id <> $2`, each with the same conditions as today, then the order and the limit over the union. Same rows as today. Remove the comment that asks for the index.
3. **A source's text** (`recordSheet`, and `recordPages(tx, slug, id, view, after, limit)`):
   - Order `p.page nulls last, p.start_char nulls last, p.id`, as today. Key `(page, start_char, id)`, either of the first two may be null. Write the "after" condition by hand so nulls sort last: with `P` not null: `p.page > P or p.page is null or (p.page = P and S_AFTER)`; with `P` null: `p.page is null and S_AFTER`; where `S_AFTER` is, with `S` not null, `p.start_char > S or p.start_char is null or (p.start_char = S and p.id > I)`, and with `S` null, `p.start_char is null and p.id > I`. Pick the text form in code from whether each value is null; pass the values as parameters.
   - The first page: at most `RECORD_SHEET_FIRST` passages **and** still at most `RECORD_SHEET_CHARS` characters (keep the bound: stop at the passage that would pass it); `pages_next` is the key of the last passage sent, or null when none is left. `RECORD_SHEET_PASSAGES` (10,000) goes.
   - `recordPages`: the same, from the cursor, at most `limit` passages and `RECORD_SHEET_CHARS` characters. Passages are joined into pages as the sheet joins them (and their `pii` shifted as H3d does it, in code points). A page may continue across two reads: the next read's first page may have the same `page` number as the last page of the read before.
   - The record and its level are checked first as `recordSheet` checks them: `404` otherwise.
4. **The routes** (`services/access/src/routes/sheets.ts`): the two calls, each query parsed with its zod shape (`400 bad_request` on failure, including a bad cursor), each reply parsed with its shape. Register the two data functions in `services/access/src/data/index.ts` with your lines only.
5. **The screen** (`apps/hq/src/sheets/ThingSheet.tsx`, `SourceSheet.tsx`, `sheets/words.ts`; the two client calls in `apps/hq/src/api/client.ts`, your lines only):
   - Thing sheet: when `claims_next` is set, a button "Daha fazla bilgi göster" under the facts; a press reads the next page and adds its facts in order; the button stays while `next` is set. While it reads: the button disabled and "Yükleniyor."; on a failure: "Okunamadı. Yeniden deneyin." on the button's line.
   - Source sheet: the same with "Metnin devamını göster". When the first new page has the same `page` number as the last shown one, its text joins that page (with `"\n\n"` and its spans shifted, in code points) instead of a second page with the same number.
   - Nothing reads on by itself (no scroll trigger).
6. **Tests**
   - `services/access/test/db/sheets-paged.test.ts` (new; its own Brain; Örnek data planted in bulk with `insert ... select generate_series`, then `analyze` the planted tables):
     - A thing with 450 live facts over three kinds: the sheet sends 200 and a cursor; two more reads give 200 and 50, `next` null; together all 450, each once, in the sheet's order; facts above the asker's level are left out of every page.
     - A record with 1,300 passages including pages with null `page` and passages with null `start_char`: the sheet sends 500 passages and a cursor; reading on gives every passage once, in order, the nulls last; a page cut between two reads is checked on screen (the screen test below).
     - The character bound: passages of 1,000 characters stop the first page at 200 and `pages_next` is set.
     - Bad cursors (`"x"`, a cursor of another shape, base64 of non-JSON), `limit` 0 and over the top: `400 bad_request`.
     - Ties: the same rows as before the change (a fixed Örnek case), and with 20,000 relation claims planted and `analyze claim`, `EXPLAIN (format json)` of the ties read names `claim_to`; of the facts page names `claim_about_live`; of the passages page names `passage_record_order`.
     - No wall-time bound, no fixed sleeps.
   - `apps/hq/src/sheets/sheets.test.tsx` (add; `fetch` mocked with Örnek data parsed through the contract shapes): the thing sheet's button reads on and adds facts, and leaves when `next` is null; the source sheet joins a page cut across two reads; a failed read shows its line. `look.test.ts` still passes.

## Do not

- Touch `db/migrations`, `docs/contracts`, `packages/contracts`, `db/probes`, `services/record`. If you need one, stop and report it.
- Change `claimSheet` or `replaceClaim`, or the fields H3d added.
- Read a list without a bound or a key.
- Write a bare `filter`, `blur` or `shadow` anywhere in `apps/hq/src` (a variable, a comment, a string): Tailwind scans source text and emits CSS that `look.test.ts` refuses. Screen words in plain Turkish. Sample names start with "Örnek".
- Build SQL from text: the "after" condition picks between fixed text forms; every value is a parameter.

## Checks

- `pnpm with-db pnpm --filter @hq/access test:db` and `pnpm --filter @hq/app test`, pasted.
- `pnpm check` pasted whole. Locally pgvector 0.6.0 makes two `meaning-index-script` tests fail and stops the check before the leak probes: copy `/mnt/project-files/hq-build/check-db-local.ts` into the worktree's `scripts/` (never commit it), run it, and paste that too. CI is the judge.
- Report: one line per file, the checks with what they printed, what you did not do, and anything this brief did not expect.
