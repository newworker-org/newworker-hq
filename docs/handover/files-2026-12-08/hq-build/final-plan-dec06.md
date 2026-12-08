<!-- Copy of the Claude Doc https://claude.ai/artifact/ABMjnV3UyWVMCCwYg5CtKj, approved by esad 6 Dec 2026 1:54 AM Istanbul (card: Go: plan, contracts, push four). -->
# HQ v1 build plan, final
 · 
The plan of 6 Dec stays in its core, with four changes: no dates, an upload review built for huge drops, big files sent and read in parts, and one job that proves speed on a large test archive before launch.

## The proposed plan: what stays and what changes
Most of the 6 Dec update is right and stays: approval by risk, the review at the end of every upload, the three ways to fix, the twelve report items, one contract PR, and the rule that every brief names the best published method. Eight things change.
| Part
 | Keep or change
 | Why
 | 
| Approval by risk (live as onaysız, five kinds wait)
 | Keep
 | It is what keeps a huge upload reviewable: the person sees only what needs a decision, the rest is counted
 | 
| Review sheet "Bu yükleme Beyne ne kattı"
 | Change
 | It was drawn for a drop of 48 files. It becomes layered, ranked and grouped so a drop of 5,000 files gives the same short page (next section)
 | 
| Spot check, 1 in 10
 | Change
 | 1 in 10 of a huge drop is hundreds of checks. Cap it at 10 a review, picked across areas, and keep the accuracy number per Brain
 | 
| Clashes decided one by one
 | Change
 | A new price list can clash on 300 lines at once. Clashes from the same pair of files are decided together ("bu dosya eskisinin yerine geçer"), with any line opened on its own
 | 
| Düzeltici agent
 | Change
 | One instruction can touch hundreds of lines. It proposes one change set: counts, ten examples, and the full list a click away. The set is approved once and undone once
 | 
| 50 MB per file, 2 GB per drop
 | Change
 | Big files go to storage in parts and are read in pieces. The new limits are in section 3
 | 
| Week-by-week dates and the 11 Jan launch
 | Drop
 | Your ruling: jobs in the most efficient order, no dates
 | 
| B11 finders and B12 page and position as two jobs
 | Change
 | Merged into one big-files lane with the parts upload, because all three touch the upload call and the reader
 | 
| No speed proof before launch
 | Add
 | A new job, P1: a large test archive of Örnek files run through staging, with every speed target measured
 | 
The sales documents (E1 counting rule, M9 Tanıtım numbers, M5 demo script, M7 glossary) go to a sales thread, so this one stays on code.

## A huge upload that stays readable
The review answers three questions in this order: what did it understand, how much did it add, and what needs me. Everything else is counted, not listed. The page has the same length whether the drop is 5 files or 5,000.
Every change an upload can make is one of eleven kinds. The headline counts all of them. Only the bold ones are listed by default.
| Kind
 | What it means
 | On the page
 | 
| Çelişki
 | Two sources disagree about the same period
 | Listed in Seni bekleyen
 | 
| Onaylı bilgiye dokunuyor
 | A person already confirmed the old value
 | Listed in Seni bekleyen
 | 
| Riskli alan
 | New bilgi in İnsanlar or Para ve kurallar
 | Listed in Seni bekleyen
 | 
| Düşük güven
 | The Checker could not hold it
 | Listed in Seni bekleyen
 | 
| Güncellenen
 | A newer value closes the old period
 | Top ten, ranked; the rest one click away
 | 
| Yeni şey
 | A new thing on the Map
 | Count, three examples per group
 | 
| Yeni bilgi
 | A new fact about a known thing
 | Count by area
 | 
| Doğrulayan
 | Same fact, a new source; trust rises
 | Count only
 | 
| Kapanan boşluk
 | A question from Bilmediklerimiz now has an answer
 | Listed, it is good news
 | 
| Tekrar
 | A file or fact already in the Brain
 | Count only
 | 
| Okunamayan, reddedilen, kişisel veri
 | Scans, passwords, never-load paths, personal data found
 | Count, with the files one click away
 | 
The page, top to bottom.
- What it understood. Three to five sentences written from the bilgi, not from file names. Made map then reduce: each group is summed up, then the group summaries are summed up, so a huge drop costs the same short read.
- How much it added. One row of counts by kind, and a small bar per area showing where the Brain grew.
- Seni bekleyen. At most ten decisions on the page, ranked: çelişki before the rest, Para ve kurallar and İnsanlar first, then what the most answers and reports already used. Clashes between the same two files are one decision. The rest wait in Bekleyen with the same filters.
- Önemli değişiklikler. The ten most important updates as before and after, both sources.
- Everything else, folded. By area, then group, never by file. Filters by kind and by file, a search box, and paged reads.
- Dosyalar. A separate tab: one line per file, its kind, area, bilgi count and the file actions.
While it runs. The review opens as soon as the first files are read, headed "şimdiye kadar", and settles when the last file is at rest. The person can leave; the Şimdi strip shows progress and the 18:00 digest lists the drop.
Bulk decisions, safely. "Güvenli olanları onayla" confirms only lines that are live anyway. A clash group is decided once (eskisi kalsın, yenisi geçsin, ikisi de doğru) and any line can be opened and decided on its own. Every decision keeps its reason.

## Sizes, big files and batches
Yes: a big file is cut into parts in the browser, sent in the background, and read in pieces side by side. A Brain has no limit on how much it knows. What is limited is the cost of reading and the storage in each package, and both are shown before a drop starts.
What sets the limits today (Cloudflare's pages, read 6 Dec 2026).
- A Worker takes a request body of at most 100 MB on the Free and Pro plans and holds at most 128 MB in memory. That is why a single-request upload cannot go much past 50 MB.
- R2 takes a file in parts: at least 5 MiB a part, up to 10,000 parts, up to 5 TiB a file. An unfinished upload is dropped after 7 days.
- Our reader is one container of the "basic" size: a quarter of a CPU, 1 GiB of memory, 4 GB of disk, one at a time. This, not the upload, is the real bottleneck for a big drop.
My picks.
| Rule
 | Pick
 | Why
 | 
| How a file is sent
 | In parts of 8 MiB through our Worker into R2, 4 parts at a time, resumed after a lost connection
 | Each request stays small, nothing large sits in memory, and a dropped Wi-Fi does not restart a 1 GB file
 | 
| One file
 | Up to 2 GB
 | Covers drawing sets and long scanned reports; above that, a sync or connector fits better (A6)
 | 
| One drop
 | No file limit; files are queued and sent in the background
 | The review sheet stays short at any size (section 2), so the old 500-file cap is no longer needed
 | 
| ZIP
 | Opened in the browser, streamed, never unpacked on our server
 | Its files are listed in the preflight and can be taken out
 | 
| Reading
 | A long document is cut into page ranges of 50 pages, read as separate tasks, then joined into one record; every passage keeps its page
 | Several readers work on one file; a citation opens on its page (A1a)
 | 
| The reader
 | Moves to the "standard-1" size (half a CPU, 4 GiB, 8 GB disk) and runs up to 3 at once
 | A 2 GB file fits on disk; three readers cut a big drop's wait by about three
 | 
| A whole Brain
 | No hard limit on bilgi or files
 | Postgres with the meaning index holds millions of passages; the limits that matter are cost and storage
 | 
| Cost of reading
 | The preflight shows pages and an estimate against the Brain's monthly cap before anything is sent; reading pauses at the cap
 | The money caps already in the plan
 | 
| Storage
 | An allowance per package, in GB
 | The number is yours to set from the company book; I will not invent one
 | 
What the person sees in the preflight, for example: "1.240 dosya, 3,8 GB: 1.180 okunacak (yaklaşık 46.000 sayfa), 52 zaten Beyinde, 6 desteklenmeyen, 2 yasak klasörde. Tahmini süre 3 saat. Aylık sınırın %18'i." Our seats also see the dollar cost.
Speed targets, measured on staging in job P1. First bilgi of a 10-page PDF on screen within 60 seconds. 50 ordinary files at rest within 10 minutes. A 1 GB file sent on an ordinary office line without a restart. The review page opens in under 1 second at 10,000 bilgi.

## Clean, fast code
Every brief carries the same five demands, and the fresh reviewer fails a build that misses one.
- Nothing grows with the data unchecked. Every list query has a limit and reads by key, not by offset. Long lists on screen are virtual. Counts come from one summary row, kept as work lands, not from counting thousands of rows on every load.
- Nothing large in memory. Files stream from the browser to R2 and from R2 to the reader. No step holds a whole file, and the reviewer checks it with a test file larger than the memory.
- Every task can run twice safely. A reader or agent task that dies is picked up again without writing a fact twice. This is what lets big drops run in the background.
- Tests come with the code, including one test at scale per job (for example the review sheet with 10,000 bilgi), and the checks are pasted in the PR.
- The best published method, named. Each brief says which known method it follows and where it was published. Only our own exam decides whether a change stays.
The way of working that found a real fault in every task this week stays: the lead writes the brief, a Sonnet builder builds, a fresh Opus reviewer reads the code against the brief, a fixer fixes, you merge.

## The build plan
Thirty jobs in five lanes, at most four builders at once. A job starts the moment what it needs is merged or on a reviewed branch. Only G5 touches contract files; the "Contract" column says which jobs need one of its changes. The longest chain is W4, W6, S2, then launch; the big-files lane runs beside it.
| Lane
 | Job
 | Delivers
 | Needs
 | Contract
 | 
| Ground
 | G5
 | Contract PR 2: all 24 changes in one PR, with seal probes
 | Your written yes
 | Is it
 | 
| Ground
 | P0
 | A generator of Örnek test archives: thousands of files, PDFs, sheets, slides, scans, planted clashes and personal data
 | Nothing
 | No
 | 
| Brain
 | B3
 | Sorter: five kinds wait in Bekleyen, the rest live as onaysız, spot check capped at 10
 | G1
 | No
 | 
| Brain
 | B4
 | Sheets for thing, bilgi, source; fix by hand
 | B1a
 | No
 | 
| Brain
 | B8
 | Bekleyen: fixed approval form, a reason on every rejection, clash groups decided once
 | B1b, G5
 | Yes
 | 
| Brain
 | B2b
 | The upload review of section 2, and the preflight
 | B2, B3, B8, G5
 | Yes
 | 
| Brain
 | B10
 | Düzeltici and file actions, each a change set approved once and undone once
 | B4, B8, G5
 | Yes
 | 
| Brain
 | B6
 | Reports at three levels, each with Bilmediklerimiz
 | B5
 | No
 | 
| Brain
 | B7
 | Toplantı: notes in, Debriefer, one approval, graded
 | B8, T7
 | No
 | 
| Brain
 | B9
 | Our own documents in our Brain; the exam run with context lines on, then off
 | B2b, F2, G4
 | No
 | 
| Big files
 | F1
 | Upload in parts with resume, ZIP opened in the browser, background queue
 | B2, G5
 | Yes
 | 
| Big files
 | F2
 | Reading in page ranges side by side; page and position on every passage; reader at standard-1, up to 3
 | G5
 | Yes
 | 
| Big files
 | F3
 | Personal data finders at the door, masked in anything shared
 | B2
 | Maybe
 | 
| Web
 | W4
 | Research rounds, starting from gaps and Bilmediklerimiz
 | W3
 | No
 | 
| Web
 | W5
 | Start window and "Bir tur daha"
 | W4, B1a
 | No
 | 
| Web
 | W6
 | Close of a round: card, pack, groups, first report, graded
 | W4, B5, B6, T7
 | No
 | 
| Web
 | W7
 | Grading on ADASTEC, IDEMA, Akhan Un against the hand research
 | W6, G4
 | No
 | 
| Workbench
 | T7
 | Rubrics on cards and a grader in its own context for Araştırma, Toplantı, Sunum
 | T1, G5
 | Yes
 | 
| Workbench
 | T2
 | Team window
 | T1, B1a
 | No
 | 
| Workbench
 | T3
 | Task trace
 | T1
 | No
 | 
| Workbench
 | T4
 | Card editor; a rejection with its fix becomes a gold case
 | T1, B8, G5
 | Yes
 | 
| Workbench
 | T5
 | Analiz with the E7 measures
 | T3, T4
 | No
 | 
| Workbench
 | T6
 | Pause and Archive
 | B1b
 | No
 | 
| Sunum
 | S2
 | Deck worker, graded against the Sunum rubric
 | S1, W6, B6, T7
 | No
 | 
| Sunum
 | S3
 | Outputs kept, approved, frozen
 | S2, B8
 | No
 | 
| Sunum
 | S4
 | Share link and the prospect's page with its closing questions
 | B6
 | No
 | 
| Launch
 | P1
 | Speed and scale run on staging with P0's archives; every target in section 3 measured
 | G2, F1, F2, B2b
 | No
 | 
| Launch
 | L1
 | Go-live list on staging
 | All lanes, P1
 | No
 | 
| Launch
 | L2
 | Your demo on staging
 | L1
 | No
 | 
| Launch
 | L3
 | Merge, deploy, two weeks of real use
 | L2
 | No
 | 
Already built and waiting on you: G2, S1, W2, T1, B1a (PRs 128 to 132) and W3, B1b, B2, B5 (ready to push). Report items A1b, A9, A10, M1, M3, M4, M8 come before the first customer; A2, A5, A6, E2, E5, E9, E10, M2 after it goes live, as in the 6 Dec plan.

## How we start and continue
The moment you say go, four builders start on what needs no contract change, while G5 is written beside them:
- G5 contract PR 2, written, read by a fresh reviewer, then sent to you to merge.
- W4 research rounds, the head of the longest chain (on the W3 branch).
- B3 Sorter, which every later Brain job leans on.
- P0 the Örnek test archive, so every later job is tested at scale from its first day.
As slots free up: B4, T3, F3, W5, B6, S4, T2, T6. Once G5 is merged: F1, F2, B8, T7, then B2b, B10, T4. Then W6, B7, S2, S3, T5, W7, B9, P1 and launch.
How each job runs. I write the brief to hq-build/briefs/, a Sonnet builder builds on its own branch, a fresh Opus reviewer reads the code against the brief, a Sonnet fixer fixes, I push and open the PR, you merge. Unpushed work is saved as bundles in the project files, and board.md and memory are updated as each job moves.
What I pick next when two jobs are ready: what blocks the most other work; then what you can use soonest; once teams run, the team furthest below its gate.
What you see. One PR per job, small enough to review in ten minutes, with its checks pasted. A message from me only when something needs you or a lane finishes.

## Contract PR 2
Twenty-four changes in one PR: the 18 of 6 Dec and 6 new ones from the big-upload design. New migrations only, the contract pages, packages/contracts, and a seal probe for every new column. Your yes lets me write it; you merge it after the review.
| #
 | Change
 | Needed by
 | 
| 1
 | A search job with its own route and price
 | W3
 | 
| 2
 | The fetcher's keys in record.meta
 | W2
 | 
| 3
 | The team rules in the teams read (C6)
 | T1
 | 
| 4
 | Phase calls: read the ticks, tick by hand, move a phase
 | B1b
 | 
| 5
 | The queue read as written, plus a read of queued tasks
 | B1b, B8
 | 
| 6
 | A reason line on live steps
 | B1b, T3
 | 
| 7
 | The groups read
 | B5
 | 
| 8
 | A sealed place for group hints
 | B5
 | 
| 9
 | The Matcher's group proposals in the worker contract
 | B5
 | 
| 10
 | A dismissed state for a proposal
 | B5
 | 
| 11
 | A never_load refusal on upload
 | B2
 | 
| 12
 | A reason on a file's line in the batch read
 | B2
 | 
| 13
 | Page and position on passages
 | F2
 | 
| 14
 | A rubric on cards and a grade on final outputs
 | T7
 | 
| 15
 | A fixed list of rejection reasons
 | B8, T5
 | 
| 16
 | A gold case made from a rejection
 | T4
 | 
| 17
 | A batch summary, and a one-line summary per file
 | B2b
 | 
| 18
 | Where masked personal data is marked, if the existing levels do not cover it
 | F3
 | 
| 19
 | Upload in parts: start, send a part, finish, abort; one file up to 2 GB; the 500-file cap on a drop removed (replaces C2's one-call upload for large files)
 | F1
 | 
| 20
 | A long document read as page-range tasks joined into one record
 | F2
 | 
| 21
 | The kind of change on every bilgi a batch wrote (the eleven kinds of section 2)
 | B2b
 | 
| 22
 | Counts per batch and per Brain kept as one summary row
 | B2b, B1b
 | 
| 23
 | A clash group: clashes from the same pair of files decided once
 | B8, B2b
 | 
| 24
 | A change set: many changes approved once and undone once (Düzeltici, Kaldır with 30-day Geri al)
 | B10
 | 

## What I need from you
- Your go on this plan. Then I rewrite plan.md and board.md in one go and start the four first jobs.
- Your written yes on the 24 contract changes above. It can be the same message.
- A yes to push W3, B1b, B2 and B5 as PRs. Built, fresh-reviewed, fixed, saved as bundles.
- Merges of PRs 128 to 132. All five are open, pass their checks and merge cleanly (checked 6 Dec).
- Staging and keys: the staging accounts (guide in PR 128), the deploy of main, Alp's address, the Serper key in Cloudflare as HQ_SERPER_KEY, the gold-set corrections.
- One number: the storage allowance per package, in GB.

## Sources
- Cloudflare Workers limits: request body by plan, 128 MB memory
- R2 multipart objects: part sizes, 10,000 parts, 7-day abort
- Cloudflare Containers limits: instance sizes
- The proposed plan of 6 Dec
