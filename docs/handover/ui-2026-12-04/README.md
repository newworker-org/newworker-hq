# Hand-over: the HQ screens (4 December 2026)

For the Claude that continues the HQ's screens on Muhammed's second account. Everything you need is in this folder and in the repository. You have no access to the first account's chats, files or memory. If something is not written here or in the repository, it does not exist for you: ask Muhammed.

## Read in this order

| File | What it is | Size |
|---|---|---|
| `01-project.md` | What newworker is, the Brain and the agent teams, the stack, how the work is run, how Muhammed wants to be worked with | 10 minutes |
| `02-screen-decisions.md` | **The decision set.** Every screen: what is ruled, what is only proposed, what is built. This is the list of record. | 15 minutes |
| `03-his-words.md` | His own words on the screens of 3 and 4 December, copied unchanged. Where `02` and his words differ, his words win. | 15 minutes |
| `04-prompts.md` | The start prompt and the work prompts for this session | 5 minutes |
| `previews/` | The designs as one-file pages. Open them in a browser. | look, click |
| `sources/` | The audit of every page, the ideas for the pages left, the agents page proposal, the close pages of the two build threads | when needed |

In the repository, also read: `CLAUDE.md` (the rules, binding), `design/README.md` (the look, binding), `docs/contracts/api.md` (what the screens may read), `apps/hq/src/` (what is built).

## The previews

| File | What | State |
|---|---|---|
| `previews/hq-preview-2.html` | The whole HQ, preview 2. The same page as https://claude.ai/artifact/3scqi1KAophAfiQMwYFEd6 | **Shown to him 4 Dec, 3:19 PM. Not reviewed yet.** This is the one to score. |
| `previews/frame-round-3.html` | The frame around the Map | Approved 4 Dec, 12:02 PM, then changed by his 3:06 PM words |
| `previews/map-approved.html` | The Map alone, version 2 | **Approved** 4 Dec, 11:42 AM. Built in the app (pull request 123). |
| `previews/ask-approved.html` | The Ask screen | **Approved** 3 Dec, 7:57 PM. Built in the app (pull requests 113 to 118). |

Links inside preview 2 that open a state: add `#place=brains`, `#brain=gida&btab=Ekipler` or `#team=ar&tab=r` to the address.

The artifact link is private to the first account. The second account cannot open it unless Muhammed shares it. The file in `previews/` is the same page, so nothing is lost.

## How to start the session on the new account (for Muhammed)

1. Merge this pull request, so the folder is on `main`.
2. On the new account, start a Claude Code session on the repository `newworker-org/newworker-hq`. Pick the strongest model at high effort for this first session: it is the design lead.
3. Paste **Prompt 1** from `04-prompts.md` as the first message. Nothing else is needed.
4. It answers with three things and builds nothing: where each screen stands, its scores for preview 2, and its own better ideas with the path to the build. You answer in your own words.
5. From then on use the work prompts in `04-prompts.md`, one job per session: a preview round, a build page, a review. Start a fresh session when one grows long, with **Prompt 6** (it writes its own hand-over into this folder first).
6. Only one account should build screens at a time. On the first account the screens line is stopped and pull request 125 is left open for the new session to decide.

## What the new session must never do

- Build before he approves a design. He has said this more than once, strongly.
- Change `db/migrations`, `docs/contracts` or `packages/contracts` without his written yes for that exact change.
- Merge without his tap.
- Touch the engine (search, answers, exams). It is on hold by his word of 4 Dec, 10:36 AM.
- Put real people or real company data into code, tests or sample data. Sample names start with "Örnek". The real app starts with one Brain: newworker.
