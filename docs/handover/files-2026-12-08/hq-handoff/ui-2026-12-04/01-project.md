# newworker and its HQ: what you need to know

Written 4 December 2026. Plain facts first, then how the work is run.

## 1. The company

- newworker is a small company in Türkiye: two lead engineers (Muhammed is one) and one person for business and sales. First year: Türkiye only.
- It sells two things to a company:
  1. **A Brain.** Everything the company knows, read from its own files and from public sources, kept as text with proof. People ask it questions in Turkish and get answers that point at the exact source lines.
  2. **Agent teams.** Small teams of AI agents that do real jobs from that Brain (research, meeting summaries, documents, later the customer's own work). A person approves what matters.
- **The HQ** is the web app where newworker runs all of this, and where each customer later sees its own part. This repository is the HQ.
- newworker is its own first customer. The first real Brain is newworker's own. No customer is live yet. The first handshake is expected in January 2027; a customer must see something working within 10 days and go live in 12 weeks.
- Words are fixed and plain: **Beyin** (Brain), **Ajan** (agent), **Ajan ekibi** or **Ekip** (team), **HQ**. All screen text is plain Turkish. No invented product names.

## 2. The Brain

- Each company has one Brain. Three kinds, and they are three different screens:
  - **Ours** (newworker's own): no phase, always alive, our teams work in it.
  - **Public** (Dış Beyin): built only from what we find on the web about a company we want to win. Static. It is the thing we show in a first meeting. A shared link lives 5 days.
  - **Customer's**: built on their own files and departments after the handshake.
- **Phases** of a Brain: P0 Bulundu, P1 Görüşüldü, P2 Açıldı, P3 Yükleniyor, P4 Sınanıyor, P5 Çalışıyor. A draft is not a Brain yet.
- Inside a Brain the knowledge is **things** (a company, a person, a project, a product) with **bilgi** (pieces of knowledge) around them, grouped in **areas** with subgroups, with proven ties between things. On screen this is **the Map**: a dense 3D dot cloud, the Brain's main view.
- Every piece of knowledge opens its exact source lines. This is the product's promise.

## 3. How answers are made (the engine)

- Plain RAG: search by words and by meaning over source passages, an answer written in Turkish with quotes, each sentence checked against its quote.
- Measured: 58 of 99 right by code and 63 by blind checkers on our own exam at 5,000 files. On a public Turkish test (RAGTurk) 80.1 against 78.7 for their plain setup and 85.0 for their best, on a smaller set of articles.
- Known weak spots: tagging (owner and date of a paper), answers that read like pasted quotes.
- **The engine is on hold** by Muhammed's word (4 Dec, 10:36 AM). The screens session does not touch it.

## 4. Agent teams

- The unit is the team, never a lone agent. A team is a flow: one case moves down a line of stations, each station one narrow agent, and plain code runs the line. Agents do not chat with each other. There is no boss agent.
- Users talk to teams, not to single agents (his words, 4 Dec).
- Our own teams, as proposed and not yet ruled: Araştırma (builds a public Brain), Sunum (writes the "newworker × Şirket" document from a finished Brain), Toplantı özeti, Beyin ekibi (keeps a Brain true). He named three himself: research, meeting summary and the default Brain team, and was unsure whether public-Brain making and the presentation document are teams or functions inside those.
- Customers do not wire agents or flows. He does not want to become n8n. They ask for a team, tune it inside limits, and work with it.
- In code today the engine's own agents are the cards in `workers/*.yaml` (reader, matcher, answerer, checker and others). Team data for the screens does not exist yet.

## 5. The stack (see `CLAUDE.md` and `README.md` for the rules and commands)

- `apps/hq`: React single-page app on Vite, Tailwind with the `--nw-*` tokens, the Map on three.js. Built into static files.
- `services/access`: TypeScript on Hono. The HQ's API, sign-in, the agent loop, every model call. Serves the built app.
- `services/record`: Python. Reads files into text and passages.
- PostgreSQL with pgvector. The two services never call each other; they meet in the database. Each Brain is sealed in the database: every query names its Brain.
- `packages/contracts`: the types the screens share with the API. `docs/contracts/api.md`: every call a screen may make.
- Hosting: Cloudflare (hq.newworker.site, sign-in by e-mail code), database in Frankfurt. Muhammed runs the deploy himself. The next deploy must apply migration 0015.
- Models: Claude. Model names live only in `config/`.

## 6. The look (binding: `design/README.md`)

- Night ground, paper text, one yellow. Yellow means "alive now" or "needs you" and nothing else.
- Archivo. No rounded corners, no shadows, no gradients, no glow. Only the `--nw-*` tokens.
- No generic dashboard look: no number tiles, no rows like a spreadsheet, no filler blocks. A block exists only when it has something to say.
- Hover opens, click pins, Esc lets go. Three depths: glance, point, open.
- Motion answers a touch or news from the system. Nothing loops to catch the eye, except the Map's slow turn and the live blink.
- Nothing grows forever: count first, pages of 50, group past 30.
- Any text can be edited by hand; a person's edit wins and shows a mark.
- The logo is the Frame mark: an open square with a yellow corner. Never a loader.

## 7. How the work is run

- One task, one branch, one pull request small enough to review in ten minutes. Tests come with the code. A second agent reviews before a merge. Muhammed merges by his own tap.
- Contracts (`db/migrations`, `docs/contracts`, `packages/contracts`) change only with his written yes for that change.
- A design goes to him as a finished-looking, clickable preview on sample data. He reviews it in his own words. Only an approved design is built in the app.
- Builders are separate workers with clean, written tasks (his words: "create seperate workers for the build with clean tasks"). A design lead holds decisions; it does not build inside its own long session.
- Sessions stay short. When one grows long it writes a hand-over file and a fresh one starts from it.
- Checks are run and their output pasted before anything is called done.

## 8. How Muhammed wants to be worked with

These are his own standing words, learned the hard way.

- **No yes-man.** Say plainly when an idea is weak, his included. Compare real options and pick one.
- **Read what was decided before you propose.** The worst failure so far was a preview made from part of the plan. He refused it and lost trust.
- **Do not invent.** No made-up areas, labels, pages or numbers. If the plan has no answer, say so and propose, marked as a proposal.
- **Text first when he asks for ideas, a clickable preview when he asks to see it.** Never a wireframe, never a list of words as a design.
- **Short, plain messages.** Lead with the result or the question. No jargon. Suggestions first.
- **Never read a yes wider than what he said.** "Looks good" for one screen is not a go for the next step.
- **Answer a doubt directly.** Drop the thing or defend it in plain words. Never rename it.
- **Simple and effective.** He asked more than once whether we overcomplicate. Fewer parts that work beat a clever system.
- **Product feel matters to him as much as function.** His words: "ui/ux and the way we present the product to users are really important".
- He writes fast and with typos, and he is direct when something is wrong. Read for the meaning and fix the thing.
