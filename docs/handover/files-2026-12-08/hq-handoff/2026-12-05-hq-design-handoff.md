# Hand-over: HQ planning and design, 5 Dec 2026

From the thread "Set the HQ direction and build path" (4 to 5 Dec 2026). The person is esad, co-founder (AI side) of newworker. He retired that thread because it got long. You continue the planning and design of the HQ screens.

## 1. Your first reply to him

He asked for exactly two things, in this order. Text only, no build, concise ("be conciese impress me"):

1. **Your best suggestions on his seven points** (section 2). He wants his thinking improved, not agreed with: say where his idea is right, where it has a cost, and the one direction you would take. One recommendation per point.
2. **What is left to plan, as screens and UI/UX, for the smoothest flows.** A list by flow, not by page name (section 6 is a starting list).

Then stop and wait for his word. Build nothing, in a preview or in the app, until he says go.

## 2. His words, 5 Dec 2026, 11:29 AM Istanbul (verbatim)

"this thread has gone too long create a handoff breif for the fresh agent to continue the planning and designing work it'll start with giving its best suggestions to these feedbacks and tell me whats left to plan as screens ui/ux for smoothest flows.

* agent instructions should only be in english, detailed for the job its doing. especially reserach, brain creation and presenation making agents
* all the agent flows are linear, dont we have loops or any other better flows, with multiple inputs connected etc. ?
* what are ar-0124 things what do they mena?
* sonuç section is a little weird and needs or retoguth on it. we can do analysis page where we show team and worker peroramnce and costs but with graphs and diagrams, i dont pages to drown in texts
* we need to configure the reserach agent much better, i know its only for looks but it needs to be realistic
* what does trusted and best sources say about best agent creating, agentic engineering, context engineering etc. are agents just mds? how can we give them more depth, create its anatomy, its working card etc. what are the best methods for best outputs for infivdual agents, teams, departments?
* when chatting with a team, i imagined its screen opens as draggable and resizble one where it stays on top of the screen and i can still interact with the background, open more tabs etc. like a windows. Not sure how to perfect this approach or if its the right one. I wanna give the whole bloomberg terminal vibes, its practicality, proffesional looks and depth without overwhelming the user or making it hard to understand

improve my mind on all this and give me your best suggestions and ideas, be conciese impress me"

These seven points are his whole review of preview 3 so far. He said nothing on the one bar, Bugün, Beyinler, Geçmiş or Kurallar: treat those as shown, not ruled.

## 3. Rules that bind you

- Build nothing before he approves a design. Never merge without his tap. Never change `db/migrations`, `docs/contracts`, `packages/contracts` without his written yes for that exact change. The engine (search, answers, exams) is on hold by his word of 4 Dec.
- No yes-man. No invented facts, labels, pages or numbers: mark a proposal as a proposal. A later word of his beats an earlier one. His own words beat any summary, this one too. Never read his yes wider than what he said.
- Ideas come as text first. When he asks to see something, it is a finished-looking clickable preview, never a wireframe.
- Talk to him in plain, short English. Screen text is plain Turkish with the fixed words Beyin, Ajan, Ekip, HQ, bilgi.
- No real people or companies in samples: names start with "Örnek". The real app starts with one Brain, newworker.
- The lead plans, briefs and reviews. Smaller agents (Sonnet) build. His words, 1 Dec: "use small agents ... you waste too much resources with big modesl". Yesterday: "dont build anything yourslef".
- Memory: read `newworker-hq-product-repo-dec04`, `newworker-hq-preview-3-dec04`, `esad-working-preferences`, `newworker-update-nov28-product-identity`, `newworker-brand-book-v11-nov28`, `newworker-technical-book-v11-nov26`.

## 4. Where things are

| What | Where |
|---|---|
| The HQ app | repo `newworker-org/newworker-hq` (in the project's repositories; yesterday read-only). Rules: `CLAUDE.md`, `design/README.md`, `docs/contracts/` |
| Preview 3, live | https://claude.ai/artifact/WgtGc9NUNM8Hwu9k2s34nd (pass this URL to the Artifact tool to update the same link) |
| Preview 3, source | `/mnt/project-files/hq-preview-3/`: `src/` (one CSS and one JS file per screen), `build.js`, `shots.js`, `check-frame.js`, `NOTES.md`, `brief.md` (the build brief), `fixes-1.md` |
| The earlier hand-over (4 Dec) | `/mnt/project-files/hq-handoff/ui-2026-12-04/`: `02-screen-decisions.md` is the list of rulings, `03-his-words.md` his words of 3 to 4 Dec, `sources/` older proposals, `previews/` preview 2, the approved Map and frame |
| Product documents | `/mnt/project-files/newworker-docs/2026-12-01/` (`technical-book.txt` is how a Brain is built; company book; brand book text) |
| Research and document methods | `/mnt/project-files/pipeline/` (the research funnel and its hand-overs), `/mnt/project-files/presentation-method/HANDOFF.md` |

Not readable from this account: the master plan, `decisions.md` and backlog (they live in his other Claude account's project files). Ask him rather than guess.

## 5. Facts for his seven points (checked in the repo or the preview, so you need not dig again)

**1. Instructions in English.** In the repo they already are: `workers/reader.yaml` has a long English instruction (the statements it writes are Turkish). The miss is in preview 3: the agent sheet shows a three-line Turkish text made from a template in `src/js/10-team.js` ("Talimat · sürüm 7"). So the fix is in the preview: real, full-length English instructions, with Turkish labels around them. The three he named (research, Brain creation, presentation) have real methods to draw from: the technical book, `pipeline/`, `presentation-method/`.

**2. Linear flows.** The line of stations was a proposal of preview 2, never ruled. The sample data already holds more than a line: "Toplayıcı ×3" is three agents side by side, the depth "boşluklara 1 tur" is a loop back to collect, the Denetçi sends work back, "Sunum belgesi" is an optional branch, "Siz" is a person's gate. The real engine is not a line either: cards start on events (`starts_on`), the Checker may retire or hold a draft, follow-up tasks spawn (`docs/contracts/worker.md`). So the drawing hides what exists. What does not exist yet: several inputs joined at one station.

**3. "AR-0124".** A task code: the team's two letters (AR Araştırma, TO Toplantı özeti, BE Beyin ekibi) and that team's running task number. It follows the brand book ("every object carries its code": agents W-012, records WK-0412), but the AR form was Claude's invention in preview 2 and no screen explains it. He could not read it, so it fails as it stands.

**4. Sonuç.** His words in order: 4 Dec 12:15 PM "perforamnce and analytics page (maybe sepearte than agents page)"; 3:06 PM "anaylsis for each agent should be under agent team tab"; now graphs and diagrams, not text. Preview 3 over-corrected the old rule "no number tiles, no generic dashboard" into three sentences and a list. His new word wins: charts are wanted. What still holds from his earlier words: no filler, practical use. Load the `dataviz` skill before you design a chart. Data tones are `--nw-data-1` to `-6`.

**5. The research agent.** In preview 3 it is four stations with one line each and a settings list (when it starts, depth, daily cap, who approves, budget). Thin next to the real work: `technical-book.txt`, `pipeline/` (how 25 companies were researched by hand and with agents), the "research standard" that the company card's fields come from (Kim, Biçim, Ne yapar, Nasıl çalışır, own words, Bizim için; each marked Bulundu, Bizden or Onaylı).

**6. Are agents just markdown files.** Not in this repo. A worker is a card (`workers/*.yaml`, format in `docs/contracts/worker.md`): `job` (a routing job, the model is chosen in `config/models.yaml`), `does`, `starts_on` (events), `reads`, `writes`, `write_mode`, `tools`, `budget` (dollars, tool calls, seconds), `keep_messages`, `instructions`. Around it: one loop in code runs every card, a card edit is a new version that waits for a person's approval, a pause switch, an exam set (`eval/`), a short handover at the end of each run. Planned and not built: a Learn team (Scorer, Lessons), a Coordinator (phase 6). So an anatomy exists; the preview's agent sheet shows only part of it. Sources worth fetching fresh (titles from my memory, verify each and its date before you quote it): Anthropic "Building effective agents", "Effective context engineering for AI agents", "Writing tools for agents", "How we built our multi-agent research system", the Agent Skills and Agent SDK subagent docs; OpenAI "A practical guide to building agents"; "12-factor agents"; Cognition "Don't build multi-agents" as the counter-view. He wants answers at three levels: one agent, a team, a department.

**7. Team chat as windows.** He said it twice: 4 Dec 12:15 PM (pin, resize, several agent screens, background still visible, works everywhere) and today (draggable, resizable, stays on top, background usable, "bloomberg terminal vibes"). In between, 3:06 PM: "message button for teams should open a popup screen modal not side tab". Preview 3 took "modal" literally: a centred window over a dark scrim that blocks the page, plus a pin that docks one chat at the right. That is not what he pictures. Preview 2's source still has floating windows (drag, snap, dock, pop out: `dragPanel`, `snapOf` in `hq-handoff/ui-2026-12-04/previews/hq-preview-2.html`). The strip at the bottom already lists team names and could act as the window bar. He is unsure the idea is right and asked for it to be perfected or challenged; the open risk he named himself is overwhelming the user.

## 6. What is left to plan (starting list, extend it)

Never designed (ideas only, `02-screen-decisions.md` section 11):
- Inside a Brain: what opens when a dot on the Map is clicked (a thing, a fact, a source), fixing a fact by hand, Ekle (upload with progress and what it found), Kaynaklar.
- Winning a company: Görüşmeler, Rapor, Paylaş, and the page the prospect sees from the 5-day link.
- Running the house: Para, Kontrol, Brain settings (pause, copy out, destroy), Sözleşmeler.
- The customer's side: their own HQ (the "Onlar" view is a thin filter today), sign-in, invitations, roles, the first day.

Raised by today's feedback: the agent's anatomy sheet, the flow as a real diagram, the analysis page, the window system, the task's own view and its code.

Missing states I noticed: a failed task, a budget that ran out mid-task, a team request after it is sent (the "hire in four steps" of the product documents), the exam (phase P4, "Test geçmeden canlıya çıkmaz"), what tells him something waits when he is not on Bugün.

Flows to walk end to end, the gaps show there: (a) a company name to a public Brain, a report, a shared link, a meeting, a customer Brain, files, the exam, running. (b) His morning: Bugün, decide, move on. (c) A wrong fact: find it, fix it, see the mark. (d) A new team: ask, set up, trial, live.

## 7. Calls in preview 3 he has not ruled on

1. One bar; Bugün and Beyinler never move; the Brain is the scope.
2. Three teams of ours (his words of 4 Dec 12:34 PM); the presentation document as Araştırma's optional last station. Today he names "presenation making agents" among the important ones, so ask whether it stays inside Araştırma.
3. A public Brain has only Harita and Geçmiş; Kaynaklar, Rapor, Paylaş, Sözleşmeler are not drawn.
4. Strip: our teams on house pages and our Brain, a P4 or P5 customer's teams on theirs, none on public, P2, P3.
5. A waiting task counts under the Brain whose team holds it. The money line on Bugün counts newworker only.
6. "Aç" on a Map dot's card was removed because it opened nothing (a change to the approved Map).
7. No coordinator agent (open since 4 Dec).
8. Önerilen and the cross-Brain waiting list have no data source in the app. No team data exists at all: only the engine's eight cards.

Also open from 4 Dec, never answered: PR 126 holds a real customer's name in `ask-approved.html` (fix before merge); PR 125 close or rework; the build order I proposed (frame and Beyinler, then thing, fact and source, then Rapor and Paylaş, then Bugün and Ekipler).

## 8. How the last round was run (it worked; reuse it)

One written brief, then one Sonnet builder for the shared frame, then three Sonnet builders side by side with their own files, then my review of the screenshots as a numbered fix list, then one Sonnet fixer who ran every test. About 1.3M subagent tokens and 2.5 hours for the whole preview. Cut the work so each builder reads only its own files; give each builder the checks it must paste back; look at the screenshots yourself before you believe a report.
