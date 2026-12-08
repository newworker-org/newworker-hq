# H3b. The Brain card sends `holes` and `hold_level3`; Beyinler shows boşluk again

Written 6 Dec 2026 for the v1 lead, after contract PR 3 (PR 162, change 17 and change 22, from A3's "Contract need 4"). Builder: Sonnet. Size S: access service and the Beyinler table. One pull request; then a fresh reviewer reads only this brief and the diff.

**Start only when both are merged into `origin/main`:** contract PR 3 (`brainCard.holes` and `brainCard.hold_level3`, optional, in `packages/contracts/src/api.ts`; `brain.hold_level3` from migration `0026`) and H3a (`t/H3a-map-per-area`: you both edit `services/access/src/data/brains.ts`). If one is missing, stop and say so. **Step 3 (the screen) only if** A3B (the frame part of A3, which removes the GAPS column) and A4 (`t/A4-turkish-true`, which edits the same table) are both on `origin/main` when you start; otherwise do steps 1, 2 and 4 and say in your report that step 3 waits. H1c waits for this task (it reads `hold_level3` from the card).

## Where and how

- `git -C /home/user/newworker-hq fetch origin`, then `git -C /home/user/newworker-hq worktree add -b t/H3b-brain-card /home/user/wt/H3b origin/main`, then `pnpm install --frozen-lockfile` in it. Work only there.
- Never `git stash` (all worktrees share one stash list): commit or copy instead. Commit early, once per step, plain messages that say what changed and why, ending with:
  ```
  Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>
  Claude-Session: https://claude.ai/code/session_016o35dVAdr5VaSqmBsCF456
  ```
- Never push, open a PR or merge. `git fetch` again before you finish; if `origin/main` moved, merge it and say so.
- Read this brief, the repository's `CLAUDE.md`, `design/README.md`, `docs/contracts/api.md` (`BrainCard`, `MapReply`'s `holes` and `total`), and `/mnt/project-files/hq-build/agent-rules.md`. `/mnt/project-files` is a slow network mount: read by exact path, never search it. Build from this brief alone.

## Why

Beyinler's "gaps" counts live facts of kind `gap`; the Map's "boşluk" counts questions of the Brain's kind that no live fact answers. Two things, one word (audit S9). A3B removes the GAPS column; the contract now lets the card send `holes`, "the number the Map's `total.holes` gives, worked out the same way". The card also carries the switch `hold_level3`, which H1c shows.

## Steps

1. **The card** (`services/access/src/data/brains.ts`: `BRAIN_COLUMNS`, the row type, `card()`, `brainCards` and `brainPage`; nothing in `brainMap`):
   - `hold_level3` joins `BRAIN_COLUMNS` and every card built from a row carries it (`brainCards`, `brainPage`, `makeBrain`, the archive reply).
   - `holes`: a function `holeCount(tx, brainId, kind)` that counts what `brainMap`'s holes query lists (the `question` rows of the Brain's kind with no live claim of the Brain carrying that `question_code`), as one `count(*)` statement. Use the same `where` as `brainMap` so the two never drift: put the shared condition in one constant both use (a text constant with `$1`, `$2` placeholders, never values). `brainCards` and `brainPage` send `holes`; `makeBrain` and the archive reply leave it out (it is optional).
   - Each Brain's count runs inside its own `inBrain`, as `claimCounts` does today. Parameters only.
2. **No route change.** `GET /api/brains` and `GET /api/brains/:slug` already parse the card with `brainCard`; check that `holes` and `hold_level3` reach the reply.
3. **The screen** (only if A3B and A4 are merged; `apps/hq/src/places/Brains.tsx`, the table only): one column "BOŞLUK" (or the Turkish heading style A4 set for the other columns) where GAPS stood, showing `brain.holes` as a number, and on the phone "<n> boşluk". A card without `holes` (an older service) shows "–". Nothing else in the file.
4. **Tests**
   - `services/access/test/db/brain-card.test.ts` (new, or add to the Brains test that exists; its own Brains, Örnek data): a new customer Brain's `holes` equals its kind's question count; after an Örnek live fact answers one question, one less; a proposed or retired fact answers nothing; `holes` equals the Map's `total.holes` for the same Brain (`GET map`); `hold_level3` is `false` on a new Brain and `true` after `update brain set hold_level3 = true` in the test's setup; both reach `GET /api/brains` and `GET /api/brains/:slug`.
   - Step 3 only: `apps/hq/src/places/brains.test.tsx` (add): the column shows `holes`; no "gap" or "GAPS" anywhere; "–" without the field; `look.test.ts` still passes.

## Do not

- Touch `db/migrations`, `docs/contracts`, `packages/contracts`, `db/probes`, `services/record`. If you need one, stop and report it.
- Change `brainMap` or `brainMapOf` (H3a's), or write the switch (H1c's `POST privacy`; your tests set it in setup only).
- Write a bare `filter`, `blur` or `shadow` anywhere in `apps/hq/src` (a variable, a comment, a string): Tailwind scans source text and emits CSS that `look.test.ts` refuses. Screen words in plain Turkish. Sample names start with "Örnek".
- Build SQL from text.

## Checks

- `pnpm with-db pnpm --filter @hq/access test:db` and (step 3) `pnpm --filter @hq/app test`, pasted.
- `pnpm check` pasted whole. Locally pgvector 0.6.0 makes two `meaning-index-script` tests fail and stops the check before the leak probes: copy `/mnt/project-files/hq-build/check-db-local.ts` into the worktree's `scripts/` (never commit it), run it, and paste that too. CI is the judge.
- Report: one line per file, the checks with what they printed, whether step 3 was done, what you did not do, and anything this brief did not expect.
