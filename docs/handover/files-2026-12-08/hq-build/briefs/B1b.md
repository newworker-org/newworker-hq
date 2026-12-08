# B1b. The frame, second half: the side zone, the strip and its deck, the company card, the phases

Written 6 Dec 2026 by the v1 lead (thread "Continue the HQ v1 build"). Builder: Sonnet. Size L. Repository: newworker-org/newworker-hq. Builds on B1a: your branch starts from `t/B1a-frame` (which sits on the G1 branch).

## Why

esad wants the frame of preview 4 in the real app, "the most practical and smooth design", with no more design rounds. B1a built the bar, the picker, the tabs by scope, the counts and the rail. B1b builds the rest of the frame so every later screen (upload, sheets, Bekleyen, team window) has its place.

## Read first

1. `/mnt/project-files/hq-preview-4/brief-4.md`: sections 0, 1 (the five zones, pinned and tucked edges), 2 (motion), 3 (the strip and deck), the company card, and the phase checklist. The built preview `/mnt/project-files/hq-preview-4/hq-preview-4.html` (open it in Playwright and look; sample data, not code to copy) and `NOTES.md`.
2. What B1a did: `git log t/B1a-frame` and its report in `/mnt/project-files/hq-build/board.md` (row B1a); shots in `/mnt/project-files/hq-build/shots/B1a/`.
3. `apps/hq/src/shell/` (Strip, SidePanel, layout), `apps/hq/src/frame/` (BrainBar, CompanyWindow), `design/README.md`, the repository's `CLAUDE.md` (rule 8: only `--nw-*` tokens, no radius, no shadows, no gradients; motion answers a touch or news).

`/mnt/project-files` is a slow network mount: read by exact path, never search or grep it.

## esad's rulings that bind this task (5 Dec 2026)

- Five zones, each its own purpose: top where am I, left mine (the rail, done), middle the work, right ask and detail, bottom what is happening now. At rest only top, middle and the strip show.
- "side screens could be pinned and retractable": the right side and the bottom are pinned (take room) or tucked (a thin handle; a short rest of the pointer on the edge slides it over the middle, nothing moves; a click pins). Kept in `localStorage`.
- The strip is one live line; pulled up it is the deck with three tabs: **Şimdi** (working now), **Sırada** (queued next), **Sorunlar** (failed or stopped, each with its reason). The verb for pinning anything is **Sabitle**.
- The company card is small and always on screen inside a company Brain (name, phase, card fields: found by research, ours "Bizden", confirmed); a click opens the existing CompanyWindow.
- **Phases are seen and changed only by newworker.** Never in a customer's view (Onlar) and never on a public Brain. The checklist ticks what the system can see; the rest is ticked by hand with the mark "elle". A full list shows "ready"; a person confirms the move. A manual "Sonraki faz" and a phase picker (backwards too, nothing deleted): the confirm window lists what is missing, the skip is written in Geçmiş, and the missing items follow the Brain as open items. The exam gate (P4 to P5) needs no second founder.
- In Biz, a customer's waiting count is grey ("onları bekliyor"). No money anywhere in the frame.
- Motion: five moves with a cause (travel, grow, count, arrive, answer), all interruptible, smooth, never snapping. Frame containers need `overflow: clip` (preview 4 lesson: `scrollIntoView` pushes the frame out of place otherwise).

## What to build (in `apps/hq/`)

1. The right side zone (Sor, the selected card's detail; the team window will dock here in T2) with pinned and tucked states.
2. The strip and the deck (Şimdi, Sırada, Sorunlar) read from what the API already gives (tasks, `run_step` through `/api/live`, queue items). Where a number or a list has no source yet, leave it out and list it in your report; never invent data.
3. The company card, small, always on screen in a company Brain.
4. The phases for newworker only: the phase squares, the checklist with system ticks and "elle" ticks, "Sonraki faz", the picker, the confirm window with what is missing. Read and write through the API the app already has for phases (S5a1, migration 0015); if a call you need is missing, stop and report it (contract change), do not add it.
5. Under 760 px wide: the side and the deck open as full-width sheets; say what you chose.

## Checks

- Component tests for the side's states, the strip and deck tabs, the card, the phase checklist (system tick, elle tick, missing items on skip, hidden in Onlar and on a public Brain).
- Screenshots at 1536x730, 1280x600 and 390x844 of: newworker Bugün with the strip; the deck open on each tab; a company Brain in Biz with the card and the phases; the same Brain in Onlar (no phases); a public Brain; the side pinned and tucked; the phase confirm window with missing items. Into `/mnt/project-files/hq-build/shots/B1b/` with a one-line list.
- `pnpm check`, pasted. Known: two meaning-index tests fail locally on pgvector 0.6.0; not yours.

## Rules

- `CLAUDE.md` holds. Do not touch `db/migrations`, `docs/contracts`, `packages/contracts`. Screen words Turkish and short; samples start with "Örnek"; never real customer data.
- Keep what works; do not rewrite B1a's parts unless this task needs it, and say why.
- Work only in your worktree on its branch. Commit locally; do not push. End each commit message with:

```
Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_016o35dWyEK2LKrJxxPJRmEV
```

## Done means

All five zones work in the real app across the four scopes, phases only in our view, the shots are in project files, `pnpm check` passes except the known two. Report: files in one line each, which lists have a source and which do not, any API call you found missing, anything the task did not expect.
