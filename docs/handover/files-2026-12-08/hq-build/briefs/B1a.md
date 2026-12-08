# B1a. The frame in the app: the bar, the Brain picker, tabs by scope, counts, and the rail

Written 5 Dec 2026 by the v1 lead. Builder: Sonnet. Size L. Repository: newworker-org/newworker-hq. Builds on G1 (PR 127, not merged yet): your branch starts from `claude/project-thread-nipv2j`.

## Why

esad reviewed the HQ's frame in a sample-data preview (preview 4, 5 Dec 2026) and wants it built straight into the real app, with no more design rounds: "I trust you on the most practical and smooth design". B1a is the first half of the frame: where am I (the bar) and my quick reach (the rail). B1b, after you, does the side zone, the strip and deck, the company card and the phases.

## Read first

1. The preview's brief: `/mnt/project-files/hq-preview-4/brief-4.md`, sections 0, 1, 2 (motion), 4 (the shell: the bar, the tabs by scope, the dropdown, the routes) and 5 (the rail). The built preview: `/mnt/project-files/hq-preview-4/hq-preview-4.html` (open it in Playwright and look; it is sample data in plain JS, not code to copy). `/mnt/project-files/hq-preview-4/NOTES.md`.
2. The app as it is: `apps/hq/src/shell/` (Frame, rail, Strip, SidePanel, keys, layout), `apps/hq/src/frame/` (BrainBar, CompanyWindow), `apps/hq/src/router.tsx`, `apps/hq/src/places/`. The Brain frame around the Map came in PR 124 (S5a3).
3. `design/README.md` and the repository's `CLAUDE.md` (rule 8: only `--nw-*` tokens, no radius, no shadows, no gradients; motion answers a touch or news).

`/mnt/project-files` is a slow network mount: read by exact path, never search or grep it.

## What to build (in `apps/hq/`)

1. **The bar** (44 px): the mark (always opens Bugün of newworker); the scope name, which is the Brain picker (the wordmark "newworker" in our own scope, the Brain's name in any other); the tabs of the scope, with the line under the active tab travelling between tabs; on the right the counts readout, the Biz and Onlar switch, search, the account.
   - **Tabs by scope**, as in brief-4 section 4: newworker: Bugün, Beyinler, Harita, Ekipler, Geçmiş, Kurallar. A customer's Brain in Biz: Harita, Ekipler, Geçmiş, Kurallar. The same Brain in Onlar: Bugün, Beyin, Ekipler, Geçmiş, Kurallar. A public Brain: Harita, Geçmiş. A tab with no page yet opens the existing "soon" place, never a dead link.
   - **The picker**: a search field, newworker first, the others grouped by phase with what waits, at the foot "Tüm Beyinler" and "Yeni Beyin". Arrow keys and Enter. Real Brains from the API.
   - **The counts**: bilgi, bağ, boşluk and what waits, for the scope, from the API (find what the app already reads; if a number has no source yet, leave it out and list it in your report, never invent it). No money in the bar.
   - Keep today's routes working; add what brief-4 section 4 lists if the app's router needs it.
2. **The rail** (left): slim at 48 px, with the scope's teams by their two-letter mark and the person's pins (a mark shape per kind). **esad, 5 Dec 2026: when the pointer rests on the rail it expands to show the details** (220 px: each team's name, what it is doing now, what waits). It slides over the main area without moving it, and leaves 300 ms after the pointer does. It also has the Sabit (pinned) state from brief-4 section 1, kept in `localStorage`. Keyboard and touch reach it too. The rail is the person's own and stays the same inside a customer Brain. Until T1's teams file lands, read teams from a small local list with a comment pointing at `config/teams.yaml`.
3. **Under 760 px wide** there is no rail column: its contents go in the menu. The bar must fit in one or two rows on a phone; say what you chose.
4. **Not in B1a:** the side zone, strip and deck, the company card, the phases, a "/" command line (esad: "no need terminal rn"), any cost on screen.

## Checks

- Component tests for the bar, the tabs per scope (all four scopes), the picker's keys, the rail's states, and the count readout's sources.
- Screenshots at 1536x730 (esad's laptop), 1280x600 and 390x844, of: Bugün in newworker scope; a customer Brain in Biz and in Onlar; a public Brain; the picker open; the rail resting and expanded. Put them in `/mnt/project-files/hq-build/shots/B1a/` (create it) with a one-line list of what each shows, so the lead can look before review. Use the app's dev server with its sample or local data; never real customer data.
- Run `pnpm check` and paste what it printed. Known: two meaning-index tests fail locally on pgvector 0.6.0 (no `halfvec`); that is not yours.

## Rules

- `CLAUDE.md` of the repository holds. Do not touch `db/migrations`, `docs/contracts`, `packages/contracts`; if you need a change there, stop and report it.
- Screen words are Turkish, short. No real company or person names; samples start with "Örnek".
- Keep what works: do not rewrite parts of the shell that B1a does not need to change.
- Work only in the git worktree you are given, on its branch. Commit locally; do not push. End each commit message with:

```
Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_016o35dYqjB3VcXhebbFuJwG
```

## Done means

The bar, picker, tabs, counts and rail work in the real app across the four scopes, the screenshots are in project files, `pnpm check` passes except the known two. Report: files in one line each, which counts have a source and which do not, what you changed in the existing shell and why, anything the task did not expect.
