# HQ v1: the plan

Written 5 Dec 2026 from esad's words of 4:15 PM to 5:01 PM Istanbul (go 5 Dec, 7:39 PM: "rest is good with your picks, start the process"; the exam gate needs no second founder). **Final plan approved by esad 6 Dec 2026, 1:54 AM Istanbul** (card "Go: plan, contracts, push four"; copy in `final-plan-dec06.md`), with his yes on the 24 contract changes and on pushing four branches. At 1:57 AM he wrote: continue, use subagents, finish a first phase, then hand over to a fresh lead; merges need no further approval from him. The state of every job is in `board.md`; the contract changes are in `contracts-v1.md` and the 24 of the final plan; the gold sets are in `gold/`.

## The goal

Walk into the January handshake with an HQ we have used on ourselves for weeks, and know its quality, cost and speed in numbers. The internal test is our own sales work: every prospect from now goes through Araştırma, Sunum and Toplantı inside the HQ, and our own Brain answers our own questions.

## v1 holds

1. **Our Brain on our real documents.** Upload from the screen with its four steps in view, the Sorter, the sheet behind a dot (thing, bilgi, source), the fix by hand, Ask (built).
2. **Approval by risk.** New bilgi goes live as onaysız. Only five kinds wait for a person in Bekleyen (clash, touches confirmed bilgi, risky area, low trust, and what the Sorter cannot place). The rest is counted. Every rejection carries a reason from a fixed list.
3. **The upload review, "Bu yükleme Beyne ne kattı".** Layered and ranked, so a drop of 5 files and a drop of 5,000 give the same short page: what it understood, how much it added, at most ten decisions (Seni bekleyen), the ten most important updates, the rest folded by area and group. Every change is one of eleven kinds. Clashes from the same pair of files are decided once. The review opens while files are still being read. A spot check of at most 10 a review, picked across areas.
4. **The three ways to fix.** By hand on the sheet; the Düzeltici agent, which proposes one change set (counts, ten examples, the full list a click away) approved once and undone once; and file actions (Kaldır with 30 days of Geri al, replace).
5. **Big files in parts.** A file is cut into 8 MiB parts in the browser, sent four at a time into storage, resumed after a lost connection. One file up to 2 GB; no limit on files in a drop; ZIP opened in the browser. The preflight shows files, pages, time and the share of the monthly cap before anything is sent.
6. **Page and position.** A long document is read in page ranges of 50 pages by up to three readers, joined into one record. Every passage keeps its page, and a citation opens on it.
7. **Personal data finders** at the door, masked in anything shared.
8. **Areas, groups and things.** A fixed set of areas, groups from a type file (core, sector pack, the company's own), things as the subgroups; the Brain proposes new groups, a person approves.
9. **Reports** at three levels (Brain, group, thing), one page each, every line with its sources, each with Bilmediklerimiz.
10. **Araştırma.** Start window: name and address, depth (Hafif, Standart, Derin), optional instructions and card fields, a Sunum tick box (Standart and Derin only). Ends with the public Brain on the Map, the company card and the first report (frozen first edition). "Bir tur daha" starts from the gaps and skips pages already read.
11. **Toplantı.** Paste or upload notes or a transcript; the Debriefer writes needs, asks, promises, objections, decisions; a person approves.
12. **Sunum.** The approved Adastec deck as a fixed kit: about 7 pages fixed, about 8 filled from the Brain's checked bilgi, every sentence with its source. A person approves it before it is shared; the approved output is frozen.
13. **Rubrics and a grader.** Cards for Araştırma, Toplantı and Sunum carry a rubric; a grader in its own context scores the final output; a rejection with its fix becomes a gold case.
14. **The workbench.** The team window (floating, Sohbet and İşler tabs, few details), the task trace, the card editor with "Test on the gold set", Analiz (quality, where it goes wrong, money). Costs only for newworker, only in the trace and Analiz.
15. **The frame of preview 4 in the app.** Top bar with the Brain picker, the rail that opens on hover, the side, the strip and its deck (Şimdi, Sırada, Sorunlar), the company card small and always on screen, phases seen and changed only by newworker, Bekleyen (everything that waits for a person).
16. **Sharing.** The link with a six-digit code, five days, the prospect's read-only page (report, Map, card, closing questions).
17. **Running it.** Pause in two moves (Sorunlar or the team window), Archive a Brain, staging, Alp's sign-in, one backup restored for real, and a speed and scale run on staging (P1).

## v1 leaves out

Customer sign-in and their Bugün by role, the phone, Para, Kontrol, Destroy and Copy out, pulling transcripts from Fathom, the command line, speech and video, scanned pages (they wait as `needs_ocr`), a sync or connector for files above 2 GB. The sales documents E1, M9, M5 and M7 go to a sales thread. Report items A2, A5, A6, E2, E5, E9, E10 and M2 come after go-live; A1b, A9, A10, M1, M3, M4 and M8 come before the first customer.

## The lanes and order

No dates. esad, 6 Dec: "dont worry about build timing and dates". Jobs run in the most efficient order, at most four builders at once. A job starts the moment what it needs is merged or on a reviewed branch.

```
Ground      G3 deploy main, Alp · G4 gold sets corrected · G5 contract PR 2 · P0 Örnek test archives
Brain       frame · upload · Sorter · sheets · types · Bekleyen · upload review · Düzeltici · reports · Toplantı · our documents
Big files   upload in parts · reading in page ranges, page and position · personal data finders
Web         fetcher · searcher · research rounds · start window · close of a round · grading
Workbench   teams file · rubrics and grader · team window · trace · card editor · Analiz · pause and archive
Sunum       kit · deck worker · outputs · share link and page
Launch      speed run (P1) · go-live list on staging · esad's demo · merge, deploy, two weeks of real use
```

Only G5 touches contract files. It holds all 24 changes with a seal probe for every new column. The longest chain is W4, W6, S2, then launch; the big-files lane runs beside it.

**What comes next, three rules in order:** what blocks other work; then what esad can start using soonest; once teams run, the team furthest below its gate gets the next tuning slot.

## Gates (proposal; esad sets the numbers)

| Gate | Pass |
|---|---|
| Our Brain | 24 of 30 exam questions right, the 4 "not in the documents" questions refused, nothing invented, every bilgi opens its source line |
| Araştırma | On ADASTEC, IDEMA and Akhan Un (hand research found 21, 21 and 20 of 25 questions), a Standart round finds at least 80% of what we found by hand, with its sources, inside its 12 dollar cap |
| Toplantı | On real notes, every expected need, ask, promise and decision found, none invented. We have only two meetings as summaries, so the next real meetings are recorded and become the gold |
| Sunum | esad would send 2 of 3 decks without rewriting a page |
| Go-live | Leak probes green, all gates above, month and per-team caps set, Pause in two moves, one backup restored, every failed task in Sorunlar, every speed target met |

## Clean, fast code

Every brief carries the same five demands, and the fresh reviewer fails a build that misses one.

1. **Nothing grows with the data unchecked.** Every list query has a limit and reads by key, not by offset. Long lists on screen are virtual. Counts come from one summary row kept as work lands.
2. **Nothing large in memory.** Files stream from the browser to storage and from storage to the reader. The reviewer checks it with a test file larger than the memory.
3. **Every task can run twice safely.** A task that dies is picked up again without writing a fact twice.
4. **Tests come with the code,** including one test at scale per job (for example the review sheet with 10,000 bilgi), and the checks are pasted in the PR.
5. **The best published method, named.** Each brief says which known method it follows and where it was published. Only our own exam decides whether a change stays.

## Speed targets

Measured on staging in P1, with P0's Örnek archives:

- First bilgi of a 10-page PDF on screen within 60 seconds.
- 50 ordinary files at rest within 10 minutes.
- A 1 GB file sent on an ordinary office line without a restart.
- The review page opens in under 1 second at 10,000 bilgi.

## How the work runs

- **Files hold the state, not threads.** `plan.md` (this page) and `board.md`. Every thread starts from them and one brief. No thread reads chat history.
- **Phases.** The lead of phase one writes the briefs, uses subagents, finishes a first phase, then hands over to a fresh lead, who continues and implements. Each lead updates the board the moment a state changes.
- **One task, one builder, one PR**, each owning its files, each PR reviewable in ten minutes, checks pasted. A builder that fails its checks three times stops and reports. Every brief is in `hq-build/briefs/<id>.md`.
- **A fresh reviewer for every PR**, given the code and the brief, not the builder's story; a fixer fixes; the lead pushes and opens the PR. Then the lead watches a short recording of the feature running.
- **Merging.** esad, 6 Dec 2026, 1:57 AM Istanbul: "no need for my approval". The lead merges PRs that are finished, reviewed by a fresh reviewer and green in CI, without asking him. Contract changes still go through G5 only.
- **Staging:** a second copy of the HQ with its own address and its own database branch. Every stage is judged there, on the real app with real data, before it reaches main.
- **Gold sets define done.** They hold real companies, so they never enter the repo (its rule 6). They live in `hq-build/gold/` and are loaded into our own Brain's exam tables.
- **One digest a day at 18:00 Istanbul:** what merged, what waits on esad, scores, spend.

## Models

| Work | Model |
|---|---|
| Lead: plan, briefs, review of results | Opus 5.5 |
| The contract document, one extra read | Fable 5.2 (on 5 Dec its limit was reached, so Opus 5.5 read version 1 fresh) |
| Builders | Sonnet 5.5 |
| Reviewer of each PR | Opus 5.5, fresh |
| Research and drafting for the lead | Sonnet 5.5 |
| In the product: read, check, sort | Haiku 5.5 (the Reader is measured on it) |
| In the product: research plan, close, card, first report, Debriefer, deck pages | Opus 5.5 (routes `plan`, `meet`) |
| In the product: reports rewritten often | Sonnet 5.5, a new route `report` |
| In the product: one critic pass per deck | Fable 5.2 (route `argue`) |
| In the product: search and fetch | our code, no model |

The gold sets decide in the end: a cheaper model stays only where it holds the score.

## What esad does

1. Set up the staging accounts, run the deploy of main (G3), add Alp's address.
2. Put the Serper key into Cloudflare as `HQ_SERPER_KEY` on hq-access.
3. Correct the gold sets with Alp: the exam's three disagreements between documents, the research grading set (G4).
4. Give one number: the storage allowance per package, in GB.
5. Judge the demo on staging (L2). Everything before that, including merges, the lead does.
