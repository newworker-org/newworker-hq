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

## Starting small: about 5 dollars a month

Decided on 2026-11-26: the HQ is hosted on Cloudflare, where the domain already is. The checked limits are in `docs/decisions/0004-cloudflare-facts.md`.

| Part | Start | Cost | Later (phase 7), if we move |
|---|---|---|---|
| Site and API | The access service as one Cloudflare Worker on our own address. It serves the built HQ | Workers Paid, 5 dollars a month | Cloud Run, Frankfurt |
| Workers' runs | The same Worker, woken by a queue message or once a minute. A run may take 15 minutes | Included | The same loop in a container |
| File reader | The record service as one Cloudflare Container, pinned to the EU. It wakes when files wait and sleeps after | Cents to a few dollars | Cloud Run, Frankfurt |
| Database | Neon PostgreSQL, Frankfurt, reached through Hyperdrive | Free up to 1 GB | Cloud SQL, Frankfurt |
| Files | Cloudflare R2, EU bucket | Free up to 10 GB | Cloud Storage, Frankfurt |
| Sign-in | Cloudflare Access: a code by e-mail, only for listed addresses. No passwords stored. Sessions live in the database | Free up to 50 people | Identity Platform |
| Models | Claude API on our own key | Pay per use | Vertex AI in the EU |

Why not the free plan: it allows 10 milliseconds of processor time per request and no containers, so neither the workers' runs nor the file reader fit.

The code stays plain so the move in phase 7 stays possible. Everything that is Cloudflare's own (the database connection, the file store, the wake-up) sits behind three small files in `services/access/src/platform/`. On a laptop and in tests the same code runs on Node with a local PostgreSQL.

Three things to prove in phase 1, because the documentation does not say: the Brain seal (each piece of work names its service and its Brain, and the database decides row by row) works through Hyperdrive, Live keeps up when the screen asks for new steps every second, and the reader container starts fast with its model files baked into the image.

One rule for the deploy: the services sign in to the database with their own three accounts, made by `pnpm db:logins`, never as the owner. Requests through a share link have an account of their own. A hosted database may let its owner skip the seal, so no service uses the owner. See `docs/contracts/data.md`.

Limits, said plainly: model processing is not EU-only on our own key, the database sleeps after five idle minutes and wakes in about a second, and without a paid crawler some sites will not read. Fine for our own HQ and public research. Files a prospect gives us in confidence stay out until phase 7.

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
