# Hand-over 4: the HQ v1 build, from "Continue the HQ v1 build"

Written 6 Dec 2026, 1:45 AM Istanbul, by the lead of the thread "Continue the HQ v1 build", on esad's ask: "this thread has gone long open a fresh thread with the perfect handoff brief to continue the work, starting with giving me its best suggestions for your proposed plan and my feedbacks and showing me the finall most confident build plan and how we should start and continue".

## 0. Your first reply to esad

His last message, whole:

> * should we mention for uploads what it understood, how much will be added, what it changes (updating or contrading facts etc. many types) etc. these uploads can be really big so if we were to point everything we found it can be really long so we need to be organized and careful on what we show and how
> * can we let the user upload bigger files and we seperate and take them as batches? are we gonna give a size limit for the whole build? tell me more about the size things
> * dont worry aboıut build timing and dates, jus plan the needed jobs in the most efficein and effective way and implement them best as you can with clean and flawalss coding for best performance

So the first reply has four parts, plain English, a clear pick in each ("always point me into the best direction"; no info dumps; honest, critical, not validation):

1. **Your best suggestions on the proposed plan** (the doc in section 1): what you keep, what you change, and why. Read it critically; you are a fresh reviewer of it.
2. **His three points answered**: how an upload review stays organized when an upload is huge (section 3.1); sizes, big files and batches, and whether a Brain has a size limit (section 3.2); and how you will build for performance and clean code (section 3.3).
3. **The final, most confident build plan**: the jobs in order of dependency, with no dates (he said so). Each job one line: what it delivers, what it needs. Mark which jobs need a contract change.
4. **How to start and continue**: the first jobs you start the moment he says go, how the work runs (section 5), and what you need from him (section 2.3).

Write the plan as a Claude Doc (the docs connector), link it, and keep the chat reply short. End with one decision card for his go. Nothing is built until he says go; research for your answer is allowed.

## 1. Read first

- **The proposed plan:** [HQ v1 plan update and upload design](https://claude.ai/artifact/WHNVwAgu2CXnTXT5spEF1B) (doc id `ed222bac-a7ff-49a2-9d5d-01efbe862b3a`; read it with the docs tools, never web-fetch it). Not ruled. The decision card on it was withdrawn when he asked for this hand-over.
- **The field report it answers:** his upload `/mnt/user-data/uploads/hearth/c6662757-334d-479d-afa4-8d043a0f1e75/c6662757-334d-479d-afa4-8d043a0f1e75.md` ("newworker, next level", 6 Dec: items A1 to A10, E1 to E11, M1 to M10, three waves). If that path is gone, the doc above names every item it uses.
- **Memory:** `/channel_private/newworker-hq-v1-build-dec06.md` (state and rulings of 6 Dec), `newworker-hq-v1-go-dec05.md` (READ FIRST: his go of 5 Dec and every ruling), `newworker-hq-reports-research-rules-dec05.md`, `esad-working-preferences.md`.
- **Project files** `/mnt/project-files/hq-build/`: `plan.md` (approved v1 plan), `contracts-v1.md` (approved v2, C1 to C12), `board.md` (live states, "Waiting on esad", "Logged for later"), `briefs/` (G1, G2, S1, W1 to W3, T1, B1a, B1b, B2, B5: copy their shape), `reviews/` (W3, B2, B5, B1b with the lead's rulings), `research-flow.md`, `bakeoff/pretest.md` (34 of 36 hand findings found by search; lessons on Turkish queries), `bundles/`, `gold/`.
- **Repository** `newworker-org/newworker-hq`: `CLAUDE.md` (hard rules), `docs/contracts/` (`data.md` for claim state and trust), `design/README.md`.

## 2. State on 6 Dec 2026, 1:45 AM

### 2.1 Pull requests

| PR | Task | State |
|---|---|---|
| [127](https://github.com/newworker-org/newworker-hq/pull/127) | G1 contracts in code | **Merged** by esad, 6 Dec 00:10 |
| [128](https://github.com/newworker-org/newworker-hq/pull/128) | G2 staging | Checks green, mergeable; waits for his merge |
| [129](https://github.com/newworker-org/newworker-hq/pull/129) | S1 deck kit | Failed after 127 changed the areas; fixed (5f02123: colours read the new sections, H Sorunlar and F Uygunluk never drawn on a deck); checks green |
| [130](https://github.com/newworker-org/newworker-hq/pull/130) | W2 fetcher | Checks green; waits for his merge |
| [131](https://github.com/newworker-org/newworker-hq/pull/131) | T1 teams | Checks green; waits for his merge |
| [132](https://github.com/newworker-org/newworker-hq/pull/132) | B1a frame | Checks green; waits for his merge |

**They are yours now.** Subscribe to the activity of 128 to 132 first thing; this thread stops watching them. No review comments on any of them yet.

### 2.2 Built, fresh-reviewed, fixed, NOT pushed

| Task | Branch, head | Note |
|---|---|---|
| W3 searcher | `t/W3-searcher` c8ea3be | Serper first, Claude web search as fallback (`config/web-search.yaml`: `engines: [serper, claude]`, `result_tokens_max: 12000`), in the access service through the money wrapper; the wrapper owns the price. W4 must pass `toolPrices` from `src/work/run.ts` |
| B1b frame side | `t/B1b-frame-side` 0f1f03b (on B1a) | Side zone pinned or tucked, strip and deck, company card, phases for newworker only |
| B2 upload | `t/B2-upload` 0eb759a | Ekle panel, four steps, two calls; uploads stream on the Worker; `never-load-list.ts` generated from config |
| B5 types | `t/B5-types` 1d9f378 | Types in Reader and Matcher; `group_proposals: false` in `config/search.yaml` until contract PR 2 |

Each is saved in `/mnt/project-files/hq-build/bundles/t-<task>.bundle` (the container that built them will not last). Restore: `git fetch origin main && git fetch /mnt/project-files/hq-build/bundles/t-W3-searcher.bundle t/W3-searcher:t/W3-searcher` (same for each; B1b needs `t/B1a-frame` from origin first). **Pushing them needs his yes** (asked 6 Dec; he approved only the first five on his card). Ask again in your reply.

### 2.3 Waiting on esad

- Go on the build plan (your first reply replaces the doc's card).
- Yes to push W3, B1b, B2, B5 as PRs.
- Written yes on contract PR 2: the 18 changes in the doc's section 7 (12 from this week's builds, 6 from the plan). Your plan may change that list; list it again whole.
- Merges of 128 to 132.
- The Serper key into Cloudflare as the secret `HQ_SERPER_KEY` on the Worker hq-access (never in chat or the repo), once staging is up.
- Staging accounts (guide in PR 128's `docs/deploy.md`; protect Neon `main` first, a child branch copies production's passwords), deploy of main, Alp's address, the gold-set corrections.
- Who writes E1 counting rule, M9 Tanıtım numbers, M5 demo script, M7 glossary: this work or a sales thread.

### 2.4 His rulings of 5 to 6 Dec (also in memory)

- Search: Serper first, Claude web search as fallback "as our free credits ends and until we get the paid one".
- "skip the research ... research is being done on the other thread": how other products handle upload is researched in another thread; do not redo it.
- On upload (6 Dec): users must see what they get from an upload; a professional UI; an extracted quick summary; approve or update buttons. He was unsure whether updates are manual with an agent or more buttons. Plus the three points of section 0.

## 3. Head start on his three points (my thinking, not ruled; check it)

### 3.1 An upload review that stays readable when the upload is huge

What the contract already gives: `claim.state` has `proposed` (turns live only on a person's yes, with a `queue_item`); `claim.trust` is `draft`, `checked` or `confirmed`; a newer claim closes an older one by `true_to` and `replaces`; nothing is deleted; `answer.found = false` writes a gap claim. Passages have no page yet.

Every change an upload can make, as one closed list (the summary counts all; the page lists few):
new thing · new bilgi · corroborates (same fact, a new source: raises trust, counted, never listed) · updates (newer value closes the old period) · contradicts (overlapping periods disagree: waits) · touches approved bilgi (waits) · duplicate file or fact (skipped, counted) · unreadable (scan, password) · personal data found · refused (never-load list).

How to keep it short however big the drop:
- **Layers.** One headline of three to five sentences; then counts by change type; then "Seni bekleyen"; then "Önemli" (ranked); then everything else folded by area and group, filterable by change type and file, paginated and searchable. Nobody scrolls a list of 5,000 lines.
- **Rank what is shown.** By area weight (Para ve kurallar and İnsanlar first), whether it touches confirmed bilgi, how many answers and reports used the old fact, and confidence. Show the top few per group; the rest is one click.
- **Summaries that scale.** Summarize per group, then summarize the group summaries (map then reduce), so a huge drop gets the same short page. The review opens while the drop still runs ("şimdiye kadar") and settles when it ends.
- **Seni bekleyen has a cap on the page** (the most important ten); the rest sits in Bekleyen with the same filters.
- **Approve in bulk only what is safe**, decide clashes one by one, and keep every reason (karar izi), which feeds the gold sets and Analiz.

### 3.2 Sizes, big files and batches

Facts to verify on the providers' pages before you answer him (I did not re-check them tonight):
- Contract C2 caps a file at 50 MB, one file per request; the B2 review found a Worker holds a large request in memory, so 2 at once over 20 MB.
- Cloudflare Workers cap a request body by plan (about 100 MB on Free and Pro, more on Business and Enterprise). So a file over that size cannot go through one request at all.
- R2 takes multipart uploads (parts of at least 5 MiB, up to 10,000 parts), so a big file can go from the browser to storage in parts: resumable, nothing large held in memory. That changes C2 (calls to start, send a part, finish): a contract change.

My picks to test: big files go in parts straight to storage; reading splits a big file into pieces (pages, sheets, slides) read as separate tasks side by side, one record, the passages carrying their page (A1a); a ZIP is opened in the browser. A Brain has no hard size limit on what it holds. What is limited is the cost of reading (pages times price, inside the monthly money caps, shown in the preflight) and storage per package (a number to agree with esad from the company book's prices). A huge archive (tens of GB, drawings) is better fed by a sync or a connector (A6) than by a browser drop.

### 3.3 Performance and clean code (his third point)

He wants no dates and the most efficient order of jobs, built clean. Put this into every brief: performance budgets the reviewer checks (for example the review sheet holds thousands of lines with a virtual list and paged reads; no query without a limit; uploads streamed, never buffered whole), tests with the code, and a "best published method" paragraph with its source (the doc's standing rule). Keep the fresh Opus review: it found real faults in every task (section 5).

## 4. The proposed plan in one screen (the doc, sections 1 to 7)

- Upload: preflight, four steps, then the review "Bu yükleme Beyne ne kattı".
- Approval by risk: live as onaysız; five kinds wait as `proposed` (clash, low confidence, İnsanlar, Para ve kurallar, a change to approved bilgi); 1 in 10 shown as a spot check that measures the Reader.
- Fixes three ways: by hand (B4), "Düzelt: söyle" to a Düzeltici agent that proposes before and after, file actions (Yeniden ayır, Yeni sürüm, Kaldır with 30-day undo).
- Twelve report items into v1: A1a page and position, A3 Bilmediklerimiz, A4 reasons, A7 personal data finders, A8 exam switches, E3 rubric and grader for AR, TO, SU, E4 approval form, E6 rejections as tests, E7 measures, E8 model changes gated, E11 logs kept six months, M10 line on the prospect's page. Later waves: A1b scans by a vision model, A9, A10, M1, M3, M4, M8; then A2, A5, A6, E2, E5, E9, E10, M2.
- New jobs: G5 contract PR 2, B2b upload review, B10 Düzeltici, B11 finders, B12 page and position, T7 grader. Changed: B3, B6, B8, B9, T4, T5, W4, W6, B7, S2, S4.
- Drop the doc's dates: he does not want them.

Weak spots I see in my own plan, for your review: the review sheet was designed before his "uploads can be really big" point (3.1 goes further); the size section kept the 50 MB cap instead of a parts upload (3.2); the 1-in-10 spot check and the five waiting kinds are guesses to test on our own documents in B9; the Düzeltici needs a clear limit on how many lines one instruction may touch.

## 5. How the work runs (proved twice now)

- The lead (Opus) writes a brief to `hq-build/briefs/<task>.md`; makes a worktree by hand (`git worktree add -b t/<task> /home/user/wt/<task> <base>`; the Agent tool's worktree isolation is refused here); a Sonnet builder builds; a fresh Opus reviewer gets the code and the brief only; a Sonnet fixer works from the findings with the lead's ruling on each; the lead pushes `t/<task>` and opens the PR (with his yes for that branch); esad merges.
- Faults the fresh reviews found this week: the search worst-case hold left out result tokens and trusted the caller's prices (W3); uploads failed on the Worker and buffered each file three times, and "needs you" showed as sorted (B2); a person could become a company at level 1, and Brain words were written to unsealed tables (B5); hover Sabitle and Kapat did nothing, phase controls were dead (B1b). After 127 merged, a kit that had copied the old area colours broke (S1): read config, never copy it.
- Locally the pgvector is 0.6.0: two meaning-index tests always fail; CI is the judge. Install `postgresql-16-pgvector` and `create extension vector` as postgres in `hq` and `template1` if a fresh container lacks it.
- Save unpushed work as bundles in project files; update `board.md` and memory as you go.
- Never merge into main without his tap; never deploy; contract files only with his written yes for that change; no real people or companies in code, tests or fixtures (samples start with "Örnek"); never search or fetch LinkedIn or Instagram; keep his and the company's private details out of outside requests.

## 6. Ideas worth bringing to him

- Test the upload review on our own documents first (B9): it is the honest way to set the waiting kinds and the spot-check rate.
- Make the parts upload and the page-by-page reading one job: both are about big files, and both touch C2.
- Ask once for one contract PR that carries every change the plan needs, instead of a contract PR per feature.
- When the plan is ruled, rewrite `plan.md` and `board.md` in one go, so later threads start from one truth.
