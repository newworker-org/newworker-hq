# The plan

newworker's own HQ: we are our own first customer. It researches a company before first contact, keeps one sealed Brain per company, shows it as a live cloud, turns meetings into typed claims, and runs on our own Brain and worker teams.

This is the product's reference install. Same layout, stack and rules as the technical book, so the work counts for the first customer build.

## What we are building

**Places** (top bar): Home (the logo, our own Brain), Brains, Live, Agents, Queue, Rules.
**Inside a Brain**: Cloud, Report, Sources. Every claim, thing and source also has its own page with its own link.
**Always there**: a thin strip of worker squares with the latest action, the run's budget and a stop button.

Screen rules, from Muhammed:
- Clean pages, few words. Data appears only when asked, through menus, side cards and popups.
- Every dot carries data or is not drawn. No label on the cloud unless asked.
- A line exists only for a real relation, and the line is itself a claim with a source. No centre dot, no spokes.
- When something is selected, everything else goes grey. Lit means "relevant to what you asked".
- Yellow means only "needs you" or "happening now". Violet means "selected".
- Motion only when something really happened.

## Phases

Each phase ends with something a person can click. A phase is done when its gate passes, not when its code is written.

| # | Phase | What it delivers | Gate |
|---|---|---|---|
| 0 | Lock the design | Last preview. Four one-page contracts: data, events, worker, intake. Open-source picks and free-tier limits checked. | Muhammed says "this is it" |
| 1 | Skeleton online | Repository, checks, sign-in, deploy, empty Home and Brains in the real look, the tables, one test model call logged with its cost | He opens a link, signs in, sees the call and its cost |
| 2 | The spine | Real rows behind Cloud, Report, Sources and item pages. Add and fix by hand. File drop: files are kept, read into text, and listed | He adds a company, drops a folder, sees cloud and report |
| 3 | Research motor | Search, fetch, Reader, Checker, Planner, Depth, Sorter. Budget caps, model routing, Live and the strip | One real company researched under its cap, every claim with its passage. Dropped files become claims |
| 4 | Judgement and control | Analyst, Devil, Scorer. Queue, Agents pages (versions, test, pause, run), Rules | A guess is scored, a clash is settled, a worker change is approved, all on screen |
| 5 | Meetings and Home | Briefer, Debriefer, meeting capture. Our own Brain filled from offers, invoices, meetings and dropped folders. Lessons | A real meeting goes in and comes out as needs, asks, promises |
| 6 | Coordinator and sharing | The Brain as coordinator of the workers. Share link with limited actions. Standing questions | A question starts work with a shown plan and cost. A shared link is opened and answers one of our gaps |
| 7 | Harden and move | Backups with a real restore test, deletion rule, leak tests, the paid Frankfurt setup | Restore drill passes. No real customer data before this gate |

Phases 2 and 3 run at the same time. That is possible because the two services never call each other: the database is the contract.

## How the work is run

- **Contracts first.** `db/migrations` and `docs/contracts` are the shared rules. A worker that needs a change there stops and asks the coordinator. Nobody changes a contract inside a feature branch.
- **Three lines of work at most**: screen (`apps/hq`), access service and workers (`services/access`, `workers`), records and intake (`services/record`). More than three collide.
- **Small tasks.** One task is about a day, lives on its own branch, and ends in a pull request with tests. The task board is `docs/board.md`.
- **One reviewer.** A second agent reviews every pull request against the contracts before it merges. A person owns the phase gates.
- **A fixed test set.** About 20 companies with known answers, in `eval/`. It runs after every worker change, so a change is measured, not felt.
- **Money is measured from phase 1.** Every model call is a `run_step` row with tokens and dollars. Caps stop a run. Nothing calls a model outside the one wrapper.

## Starting free

| Part | Start | Later (phase 7) |
|---|---|---|
| Services | One small container on a free allowance | Cloud Run, Frankfurt |
| Database | Plain PostgreSQL on a free host | Cloud SQL with pgvector, Frankfurt |
| Files | A free object store | Cloud Storage, Frankfurt |
| Sign-in | Google sign-in, allow-listed e-mails | Identity Platform |
| Models | Claude API on our own key | Vertex AI in the EU |

The free limits are checked in phase 0 and written into `docs/decisions`. Because every part is plain and standard, the move is a settings change.

Limits of the free start, said plainly: free services sleep when idle, the database is small and not in Frankfurt, and without a paid crawler some sites will not read. Fine for our own HQ and public research. Not for real meeting notes or customer data.

## File drop

Drag files or folders onto a Brain, or onto Home. See `docs/contracts/intake.md`.

1. **Keep.** The file is stored exactly as it arrived, with its folder path.
2. **Read.** Code turns it into text with page numbers. No model.
3. **Sort.** Rules first (type, path, names we know), then one cheap model call per file: what kind of document, which Brain, which section, how sensitive. Unsure files go to the Queue.
4. **Understand.** Only then the workers we already have: Reader for reports, Debriefer for meeting notes, fixed templates for invoices and offers. Every claim keeps its passage.

So sorting is tagging and is cheap. Understanding is the same Reader that reads web pages. One new small worker, the Sorter. No new engine.

## Open-source rule

Use open source for plumbing: reading files, uploads, the graph on screen, cleaning web pages, the queue. Do not adopt a ready-made knowledge-graph or memory framework: it would bring its own data shape and become a second engine. Our claims, with origin, grade and sealed Brains, are the product. Picks and licences: `docs/decisions/0001-stack.md`.

## Estimates

Claude's estimates, not measured: about six weeks to the end of phase 6, first real company researched by the end of week three, about 5 to 12 dollars of model cost per company researched.
