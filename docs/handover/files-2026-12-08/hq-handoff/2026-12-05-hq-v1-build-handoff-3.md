# Hand-over 3: the HQ v1 build, from "Plan the HQ internal launch"

Written 5 Dec 2026, 11:55 PM Istanbul, by the lead of the thread "Plan the HQ internal launch", on esad's ask: "this thread has gone long, open a fresh thread with the perfect handoff brief to continue all the work."

## 0. Your first reply to esad (his words, then what he means)

> "It'll start by giving me the best professional and most effective research flow options, we can consider firecrawl or any other ones, oss projects mcps apis etc. with the reasons to use the best option. also what has been done and whats left to do how to continue with is best suggestions and further ideas"

So the first reply has four parts, short, plain English, a clear pick in each (esad: "always point me into the best direction"; no info dumps):
1. **The research flow**: options and one recommendation with its reasons (section 4 is the brief for this).
2. **What is done** (section 2, in five lines, with links).
3. **What is left** (section 3) and **what waits on him** (section 2.4).
4. **How to continue**: the next work order, your best suggestions and further ideas.

Research for part 1 is allowed (he asked for it). Building anything new needs his go, as always.

## 1. Read first

- Memory `/channel_private/newworker-hq-v1-go-dec05.md` (READ FIRST: his go and every ruling), `newworker-hq-reports-research-rules-dec05.md` (reports at three levels; research depths, rounds, first report and card), `newworker-presentation-standard-approved-dec05.md`, `esad-working-preferences.md`.
- `/mnt/project-files/hq-build/`: `plan.md` (approved v1 plan, gates, how work runs, models), `contracts-v1.md` (approved v2, C1 to C12), `board.md` (35 tasks with live states, "Waiting on esad", "Logged for later"), `briefs/` (G1, G2, S1, W1, W2, T1, B1a: copy their shape), `w1-search-providers.md`, `gold/` (exam of 30 questions, hand research of ADASTEC, IDEMA, Akhan Un and two more, Muse meeting notes, the approved deck's text).
- Repository `newworker-org/newworker-hq`: `CLAUDE.md` (hard rules), `docs/contracts/`, `design/README.md`.

## 2. What is done (5 Dec 2026)

esad approved the plan, the contracts and every pick at 7:39 PM ("rest is good with your picks, start the process"; no second founder at the exam gate). Since then, each piece was built by a Sonnet builder from a brief, read by a fresh Opus reviewer against the code, fixed, and checked:

| Task | What | Where | State |
|---|---|---|---|
| G1 | Contracts in code: 8 areas (N Ağ, Y Para ve kurallar new; H, F ours only), groups as types (`thing_type`, `brain_type`, packs), reports and the room edition, decks (`output`), share link with a code checked in the database and a lock at 10 tries, team messages, 285 seal probes | [PR 127](https://github.com/newworker-org/newworker-hq/pull/127), branch `claude/project-thread-nipv2j` | CI green, mergeable, no comments. **Waits for esad's merge tap.** Merging does not deploy |
| W1 | Search API comparison | `hq-build/w1-search-providers.md` | Serper first (cheap, Google's index; terms silent on storing and AI use), Brave custom plan second. A decision card was posted; it is superseded by the wider research flow question |
| G2 | Staging: `hq-staging.newworker.site`, Neon branch, own Worker, bucket, Access; workflow runs only from branch `staging`; click-by-click guide in `docs/deploy.md` (protect Neon `main` first: a Neon child branch copies production's passwords) | local branch `t/G2-staging` 2c19d87 | Not pushed |
| S1 | Deck kit: the approved 15-page standard as fixed pages plus 111 slots, seeded cover cloud, `deck:check --json` overflow check for the deck worker; real fixed content only in project files | `t/S1-deck-kit` 973c697; renders and comparisons in `hq-build/deck-kit/check/` | Not pushed. 13 of 15 pages match closely; cloud redrawn |
| W2 | Fetcher in the record service: address guard (checked IP pinned, every redirect), robots.txt, pace per host, ports 80 and 443, size and time caps incl. slow drip, never LinkedIn or Instagram, text that addresses an AI flagged in `record.meta`, stdlib main-text extractor | `t/W2-fetcher` c9f30d2 (from main) | Not pushed |
| T1 | `config/teams.yaml` (AR Araştırma, TO Toplantı, SU Sunum, BE Beyin ekibi), loader, `GET /api/teams` and `/api/teams/:team/tasks`, money only for newworker roles, YAML bundled into the Worker; rules in `docs/teams.md` | `t/T1-teams` 40fe90a (on the G1 branch) | Not pushed |
| B1a | The app's frame: bar, Brain picker, tabs by scope, counts, rail that opens on hover (his ruling); no phase in the customer view (Onlar); Bugün is a "soon" page until a real one exists | `t/B1a-frame` 467dce9 (on G1); shots in `hq-build/shots/B1a/` | Not pushed |

**2.1 The five local branches** exist only in a container that will not last. Each is saved as a git bundle in `/mnt/project-files/hq-build/bundles/t-<task>.bundle` (G2, S1, W2 against `origin/main`; T1, B1a against `claude/project-thread-nipv2j`). Restore: `git fetch origin main claude/project-thread-nipv2j && git fetch /mnt/project-files/hq-build/bundles/t-T1-teams.bundle t/T1-teams:t/T1-teams` (same for each).

**2.2 Why not pushed:** this session could push only its own `claude/` branch. The repo's rule is one branch `t/<task-id>-<name>` per task and one PR each. I asked esad at about 8:50 PM: "May I push each build task to its own branch in newworker-hq, so each one gets its own small pull request?" No answer yet. Your session will also have its own allowed branch; ask him again in your first reply if he has not answered. With his yes: push the five, open five PRs (T1 and B1a based on the G1 branch until 127 merges), fresh review is already done, watch CI.

**PR 127 is yours now:** the old thread stopped watching it so you can; subscribe to its activity first thing. Its branch `claude/project-thread-nipv2j` belongs to the old session: if 127 needs a change, ask esad before pushing to it.

**2.3 Local checks:** the local pgvector is 0.6.0, so two tests in `meaning-index-script.test.ts` always fail locally (`halfvec`); CI has the right version and is the judge. CI's limit was raised to 15 minutes in PR 127 (runs took 9 to 10).

**2.4 Waiting on esad:** merge PR 127; yes to task branches; the research flow pick (your part 1, replacing the search card); the Serper or chosen provider's written yes on storing results and AI use; staging accounts and setup from the guide; deploy main to the live HQ and add Alp; correct the gold sets with Alp (`gold/exam-newworker-v0.md` notes three conflicts; `gold/research-INDEX.md`).

## 3. What is left (v1, launch planned the week of 11 Jan 2027)

Critical path: **search (W3) → research rounds (W4) → close with card, pack, groups and first report (W6, needs B5 types and B6 reports) → deck worker (S2)**, then grading (W7) and two weeks of real use.

Next by the board, once 127 merges: B1b (side zone, strip and deck Şimdi, Sırada, Sorunlar, small company card always on screen, phases for newworker only), B2 upload (Ekle panel: Geldi, Okundu, Ayrıldı, Anlaşıldı), B3 Sorter, B5 types in the Reader and Matcher, W3 searcher, T2 team window (Sohbet and İşler tabs), T3 task trace. Then B4, B6, B7 Toplantı, B8 Bekleyen, W4 to W7, T4 to T6, S2 to S4, B9 our Brain on real documents and the exam (gate 24 of 30), L1 to L3.

**Logged for later** (board): an approved deck is not frozen; a room edition does not record who approved it; `report.scope_key` for a thing is not checked; the seed should refuse a core or pack key a Brain's own type uses. **Next contract PR** (needs his written yes): W2's `record.meta` keys, T1's team-list rules into api.md C6. The board row W3 is corrected: search runs in the access service through the money wrapper (C5), not in the record service.

## 4. The research flow: brief for your part 1

**The goal (esad, 5 Dec):** the research team must be "top notch" at scraping, gathering, understanding, making points and building a prospect's public Brain from open data; depth picked at the start (light, standard, deep: 6, 14, 24 questions; caps 3, 12, 40 USD); later rounds know the gaps and the pages already read; the first round writes the first company report and the company card; Sunum may follow.

**What the approved contract (C5) says today:** search runs in the access service through the money wrapper (a priced step, inside the caps), each result list kept as a `record` (web, lookup); each address to read becomes a placeholder record plus a `fetcher` task in the record service (W2, built, plain HTTP, no rendering browser); the record service holds no money and calls no paid API; workers never fetch the web themselves; text from the web is data, never instructions. A flow that moves fetching to a paid API (for example Firecrawl scrape) or lets a model fetch (Claude's web fetch tool) changes C5 and needs his written yes: say so plainly if you recommend it.

**Compare at least:** search APIs (Serper, Brave, Exa, Tavily, Parallel, Firecrawl search, Claude's own server web search tool inside our wrapper); fetch and extract (our W2 fetcher, Firecrawl scrape and crawl and its open-source self-host and its licence, Jina Reader, Crawl4AI, Cloudflare Browser Run's rendering in our own account, trafilatura with the lxml question below); structured company data (Turkish public sources such as KAP, the Trade Registry Gazette, ISO 500, public tenders; Firecrawl's Alexandria providers; news sources); and full "deep research" APIs (Parallel tasks, Exa research) as a buy-instead-of-build option. MCP servers are fine for our own use in threads, but the product calls APIs from our code.

**Judge each on:** finding power on Turkish companies (the real test), cost per round at each depth, terms (may we store results and give them to a model; training on our queries), where data is processed and kept (EU), rate limits, lock-in, and fit with C5. Firecrawl is connected to this project (tools `mcp__Firecrawl__*`) and Parallel Search too, so a small live test is possible from a thread: run the same few questions for ADASTEC, IDEMA and Akhan Un and score against the hand research in `gold/research-*.md` (the gate is 80% of hand findings). Never search or fetch LinkedIn or Instagram. Keep esad's and the company's private details out of outside requests except the target company's public name.

**Known facts to reuse:** `w1-search-providers.md` (prices, terms, read 5 Dec): Serper about 1 USD per 1,000, terms silent; Brave standard plan forbids storing and AI use; Tavily's terms let it train on queries; Parallel forbids storing outputs; Google Programmable Search closes to new users; Bing Search API retired. W2 kept a stdlib extractor because lxml would change how openpyxl reads Office files (a safety test guards that); compare it with trafilatura on the gold pages before deciding.

Deliver: one recommended flow (search, fetch, extract, structured sources) with a fallback, its cost per round, what changes in the contract if any, and a two-day bake-off plan if he wants proof first.

## 5. How the work runs (proved today)

- Lead (Opus) writes a brief to `hq-build/briefs/<task>.md`, makes a worktree by hand (`git worktree add -b t/<task> /home/user/wt/<task> <base>`; the Agent tool's worktree isolation is refused here), starts a Sonnet builder on it, then a fresh Opus reviewer given the code and the brief, never the builder's story, then a Sonnet fixer with the findings. Three builders at once worked well; they share the local PostgreSQL in scratch databases without trouble.
- Reviewers found real faults every time: a type that only a worker proposed could move a person out of İnsanlar (G1); a Neon child branch carries production's owner password and GitHub required reviewers need Enterprise on a private repo (G2); real figures from the approved deck in a fixture (S1, rule 6); a slow-drip page could stall the record service, a Turkish path crashed it, a trailing ideographic dot got past the never-list (W2); `waiting` meant budget-waiting, not a person (T1); the phase showed in the customer view (B1a). Keep the fresh review.
- The lead looks at every screen itself (montage of screenshots against the reference) before review.
- Save unpushed work as bundles in project files; update `board.md` and the memory file as you go.
- Never merge into main without his tap; never deploy (he does, from main); contract files change only with his written yes for that change; no real people or companies in code, tests or fixtures; samples start with "Örnek".

## 6. Ideas worth bringing to him

- Run the research bake-off on the three gold companies before building W3: one day, decisive, and it sets the numbers the research gate will use.
- Make the gold sets the regression test of every card change (T4 "test on the gold set"), so tuning is measured, not felt.
- Turn on staging first, then judge every stage on it with our own documents; it is what lets him "feel" input, output, tuning and cost.
- A daily 18:00 digest in the project chat: what moved, what waits on him, money spent.
