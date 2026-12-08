# HQ: esad's feedback of 8 Dec 2026 and the suggestions made on it

Written 8 Dec 2026, about 1:00 PM Istanbul, in the thread "Lead the HQ build as manager" (an advice-only thread: it reads, judges and suggests, and builds nothing). For a fresh agent that already knows the project.

**How to read this page.** Three kinds of line, never mixed:

- **RULED** is esad's decision. Follow it. Do not ask him again.
- **HIS WORDS** is what he said, quoted or closely summarised. It is the ask.
- **SUGGESTION** is the manager thread's idea. He has read each one and has not ruled on it. Treat it as a proposal to improve, not as approved.

**The one instruction for whoever picks this up:** he said "dont start planning and building". Nothing on this page is a go. He decides the next step on his side.

---

## 1. Where things stand (checked 8 Dec, main `57503ce` and later)

- esad deployed main to hq.newworker.site on 8 Dec around noon and opened the live app for the first time. Every point in part 3 comes from that look. His screen is about 2,570 px wide.
- **The worker loop has no home in production.** `pnpm work:run` (`services/access/src/cli/work-run.ts`) is started nowhere by `deploy.yml`, `scripts/deploy.ts` or the wrangler files. Only the record service has a timer. So live today: sign-in, screens, upload and file text work. Reader, Checker, research rounds, the company card and reports never start. All proof runs so far were local. The build thread ("Continue the HQ v1 build") put a card to esad on where the loop should live; its pick is a Cloudflare container woken by a timer, like the record service.
- `HQ_SERPER_KEY` is not wired into the deploy either. Research would run on the Claude web search fallback only.
- His first deploy run that day failed at the step "Deploy the file reader (a container in the EU)". The thread "Fix the HQ deploy" owns that.
- There is no staging. Only main and the live HQ exist. The workflow "deploy staging" needs its own setup (steps S1 to S10 in `docs/deploy.md`) and was never set up.
- Built and merged: upload, Ask, Map, sheets, Bekleyen, Düzeltici, reports at three levels, research rounds, share link with the prospect's page. Not built: Toplantı (B7), the Sunum deck worker (S2, S3), team window (T2), card editor (T4), Analiz (T5).
- Our own Brain on the live app is empty (0 bilgi, 0 bağ, 14 boşluk), so nothing on the Map is connected yet.

## 2. Rulings he gave on 8 Dec

| # | RULED | His words |
|---|---|---|
| R1 | Build Sunum. Skip Toplantı for now. | "skip the toplantı but we can do the sunum" |
| R2 | Drop the task trace (T3). PRs 225 and 226 were closed. | "i dont need the task trace we can drop that" |
| R3 | Yes to the waiting contract changes (the list in hand-overs 12 to 14). | "yes on the contracts" |
| R4 | No staging for now. Deploys go from main to the live HQ. | "we dont have staging we only have main for now" |
| R5 | Screens are built once. He gives the ask, the lead improves it, workers build it, he checks on the live app. No preview round and no approval round for him. | "i dont wanna build the screens more than one time, my asks are clear and you imrpove and make the workers implement it best way possible than i'll check on the app itself" |
| R6 | The research v2 plan and the chat plan will both be made, but only after all his feedback has been reviewed. | "both will be planned but i wanna make them wait until we got all of my feedbacks reviewd with you" |
| R7 | The manager thread does no work: status, answers, brainstorming and suggestions only. It gives a morning brief (what changed, what to look into, next steps). | "it'll do NO WORK only brainstorminbg and giving me its best suggestions and ideas" |
| R8 | Keep the split between Şirket Beyni and Sektör Beyni, with details. | "i like the sektör and şirket beyni sepertion keep that with details" |
| R9 | Geçmiş lines do not show before and after. | "no need before and after for geçmiş" |

Earlier rulings that still stand and bear on this: he reviews on the real app, no screen walk or picture tour for him (7 Dec); PC sizes only, no phone work (7 Dec); clean screens, few words.

His mood matters for how the next agent works. In his words: "there are way too many problems in the build i couldnt even test", "im tired of going over everythig mulitpole fucking times", "we need proper decisions planning and execution, i dont wanna see low quality shit anymore".

---

## 3. His feedback on the live app, point by point

Each point has his ask, then the suggestion made on it.

### Faults (broken, not a design question)

**F1. Top bar.**
HIS WORDS: "top bars name area and other stuff all crumbled on to left side, instead they should be organized on left middle and right propoely".
SUGGESTION: it was never checked on a wide screen. Left: logo and Brain picker. Middle: the tabs. Right: counts, search, Ekle, account. Check at 1536 and at 2,570 wide.

**F2. Bottom strip covers the Brain's detail section.**
HIS WORDS: "bottom brain detail section is overlapped by bottom strip".
SUGGESTION: a plain layout fault. The page must end above the strip.

**F3. The groups panel pushes the page.**
HIS WORDS: "in brain page left side gourps panel make the whole page move when closed and opened, it should be seperate from the page".
SUGGESTION: the panel floats over the Map. The Map never moves or reflows.

### Screens to redo

**S1. Rapor.**
HIS WORDS: "i did not understand rapor page, why does it have those texts? Instead we should ahve report cards, grouped by dates. with diffrent colors for the report kind, general or for specific group or subgroup. maybe with colored edges? reports needs download button aswell".
SUGGESTION: take his version as it is. Cards grouped by date. A coloured edge per kind: whole Brain, a group, one thing (subgroup). A download button on each card (PDF). A card opens the full report.

**S2. Geçmiş.**
HIS WORDS: "history logs might need further details to actually be a proper log showing the imporatnt info about that action". Then: "how does proffesional logs are taken in dbs or any other highend softwares what is the standart".
SUGGESTION: the audit log standard used by GitHub, Stripe and AWS. Every line carries the same fields:
- who (a person, or which worker)
- did what (one verb from a short fixed list: added, approved, rejected, started, failed)
- on what (the thing, with a link)
- where (which Brain)
- when (exact time)
- result (done or failed, and why)
- job id, so all lines of one job fold into one line that opens
- cost, when a model ran

Also: nothing in it can be edited or deleted; filters by person, Brain, kind and date; export. The folding matters most: one research round is one line, not sixty. No before and after (R9).

**S3. Beyinler.**
HIS WORDS: "on brains page, it should have the preview of the brain looks, phase groups, drafts and important a few info on each brain".
SUGGESTION: one card per Brain with its small map, its phase, drafts waiting, and three key numbers.

**S4. Yeni Beyin and Yeni Araştırma.**
HIS WORDS: "whats the diffrence between yeni araştırma and yeni brain? we do the reserach for the brain anyways, redoing the already created brain research should be done inside the brain screen." And: "yeni beyin screen ui is really bad, we need much better created and understandble areas".
SUGGESTION: one door. A single button, Yeni Beyin, opens a full page in four steps, not a small dialog:
1. Kind: Şirket or Sektör, each with two lines on what it is for (R8).
2. Identity: name, site, registry number, sector. A company Brain shows which Sektör Beyni it draws from.
3. How it starts: from files, from research (depth and cost cap shown), or both.
4. The draft review (see D1).
Another research round on an existing Brain lives inside that Brain, under quick actions.

**S5. Inside a Brain: quick actions, settings, teams.**
HIS WORDS: "we need to have a quick actions tab inside the brain, brain settings, teams and more detialed pages. we have planned for these wtf?"
SUGGESTION: these were never built. NOT YET CHECKED: which of them were promised in the approved previews and plan, against what was built. The next agent should make that gap list first and show it to him plainly.

**S6. The chat window (Konuşma).**
HIS WORDS: "chat screen ui is the worst, why do we have logo inside? why is the whole thing not properly designed well?"
SUGGESTION: the mark and the word "newworker" in the input are meant to show which Brain is being asked, and they fail at that. The window needs a real design. It belongs with the chat front door (D3).

**S7. Agent areas and outputs.**
HIS WORDS: "where are the agetn interaction areas and outputs etc.?"
SUGGESTION: not built. Team window, card editor and Analiz are all still waiting on the board. See D3 for the proposed shape.

**S8. The Ekle button.**
HIS WORDS: "adding button should be placed much better and visible inside the brain and should be visible on every screen".
SUGGESTION: one fixed place, top right, on every screen. Dropping a file anywhere on any screen also works. Inside a Brain it adds to that Brain. From the all-Brains view it asks which Brain first.

### Across the whole app

**A1. Which Brain am I in, and who sees what.**
HIS WORDS: "only we as a newworker can go through all the brains and see their work and teams, everybody else will have 1 brain and rest of the teams connected to it. we need to know which brain we are on and which brain actons and teams we are seeing, maybe parent-child thing or somethng better idk".
SUGGESTION: three named levels.
- newworker, the workspace: only us. Sees every Brain, every team, all work.
- A Brain: a customer sees exactly one and never sees a picker.
- Sektör Beyni: a shared library that company Brains draw from.
Two things keep anyone from getting lost: the Brain's name fixed at the top left on every screen, and, when we are inside someone else's Brain, a thin line in that Brain's colour under the top bar (as Stripe marks test mode). It guards against the worst mistake: adding a file to the wrong customer. In the all-Brains view every row carries its Brain's name.

**A2. Smoothness and feel.**
HIS WORDS: "movements and actions are not smooth, interact back topic is not well enough on the whole app. we need much more proffesional and quality feel into our components and looks".
SUGGESTION: this cannot be fixed screen by screen. Fix it once, in the parts:
- One bench page showing every component in every state: rest, hover, pressed, focus, loading, empty, error, done.
- One motion rule: two speeds, one curve, and nothing ever shifts the layout.
- Every press answers within a tenth of a second, even when the real work takes longer.
Screens are then assembled only from parts that passed. (`design/README.md` and the `--nw-*` tokens stay the law for looks.)

**A3. Our own Brain does not describe us.**
HIS WORDS: "why decided on the sections and groups of our brain and why is nothing connected to each other. that brain doesnt fit and define us properly".
Facts: our Brain's sections (Pazar, İlişkiler, Teklifler, Teslim, Katalog, Para, Dersler) come from `config/sections.yaml`, block `own`, copied from the first design preview. Nobody ruled on them. Nothing is connected because the Brain is empty; ties are drawn from facts.
SUGGESTION: our own Brain goes through the same draft review as a prospect's (D1), so he shapes its sections and groups himself before it goes live. We become the first user of our own onboarding.

---

## 4. His ideas from before the deploy, and the suggestions on them

### D1. A preview and approval before a Brain goes live

HIS WORDS: "on the public brain creation after the reserach is done before creating the brain there could be a step where it could show the preview summary of the brain with the groups, sections (initial report?) and more and groups could manually renamed added removed color changed etc. with other possible edits, brain creation can have multitple approval steps if needed also. same on the meeting digesting team, it should show the summary and let for the manual edits."

How it works today: sections are fixed per kind of Brain in `config/sections.yaml` (eight for a company), not per Brain. Groups (`brain_type`) are per Brain, proposed by the Reader, the Matcher and the research close (`group_proposals: true`), and approved one at a time in Bekleyen.

SUGGESTION:
- Make the Brain as a draft, not a preview before creation. The research needs a place to keep its facts anyway. One "Taslak" screen shows the company card, sections, proposed groups, what was not found, and the first report. One approval makes it live.
- Two gates, no more. A short identity gate after the light pass ("is this the right company and site?"), before money goes into a deep round. Then the draft gate.
- Keep the sections as a fixed skeleton, with a display name and colour per Brain. Groups are the free part: rename, merge, add, remove. Fixed sections keep Brains comparable and keep the sharing rules safe (`us_only` and the level floor hang on sections).
- Every edit is a lesson: a renamed group feeds the sector pack, so the next Brain in that sector proposes it right.
- The same review screen serves Toplantı when it returns (summary, decisions, tasks, proposed facts, edited in place, one approval).
- Needs a contract change (a per-Brain section name and colour, a draft state).

### D2. Research like a VC or intelligence tool

HIS WORDS: "how can we make the research more proffesional like a VC, intelligence, digital footprint tool. bc this could evolve into a real vc tool like harmonic.ai, cbinsights.com, evertrace.ai, dealroom.co ... eventually we'll need to add market sweeps for better fitting companies, scarping for more etc." And later: "should we also look into what this company might be using tech vise, its partners, what other companies and sectors are they connected to from its people and company itself, their competitors are how are they compared to (not sure how), maybe how do best companies in their sectors handle their workflows or what ai, agents, tech stack etc. they use and how we could catch them up there, these could be inside the report for our internal or their report".

How it works today: a round has a depth (Hafif 6 questions, 2 passes, cap 3 USD; Standart 14, 3, 12 USD; Derin 24, 4, 40 USD). Each pass plans searches (gaps first), searches in Turkish, reads 2 to 4 pages a question, writes facts with sources, checks and matches them. The close fills the card, picks the sector pack, proposes groups, writes the first report with "what we do not know", and a grader scores it. 47 fixed questions for a company. Limits: no LinkedIn or Instagram (his rule), no browser so script-built pages come back empty, the Turkish registries are not a built step, searches are Turkish first.

SUGGESTION:
- Two modes, named. **Dosya** (deep): one company, a full Brain, what exists. **Tarama** (wide): a market sweep, about 200 companies at card depth, ranked, the best promoted to a Dosya.
- Those four tools are databases of startups and funding. They likely cover established Turkish firms badly (a guess, not checked). Dealroom has a connector: test it on the Hedef-25 list before building a wide layer of our own.
- What makes ours professional, in order:
  1. A legal identity anchor: MERSIS or tax number first, everything hangs on it. Ends the namesake fault found on 8 Dec.
  2. Source tiers: official registries (Ticaret Sicili, KAP, EKAP, patents) above the company's own site, above press. The report shows how sure each line is.
  3. Signals: a signal is a dated change (three planner job posts this month, a new plant, a tender won). Our facts are already dated. A monthly light round gives "what changed".
  4. Digital footprint without a model: fixed collectors for tech stack, site size, careers page, domain age, locations.
  5. A fit score with evidence: work, money, door, moment, records, each linked to its facts.
  6. Measured recall: grade rounds against hand research on three known companies.
- On his wider list: tech stack yes (job ads and site code); partners and suppliers yes; connections through people only from registries and press (shared board members are public; no personal profiles, because of KVKK and the LinkedIn rule); competitors by a fixed method (3 to 5 peers by sector, size and region, compared only on what is public for all, each cell with its source, an empty cell says "not public").
- Sector best practice belongs in the **Sektör Beyni**: researched once per sector, kept current, borrowed by every company report in that sector.
- **Two reports from one Brain.** Ours: everything, plus the fit score, weak points, who to approach, price logic. Theirs: identity, the peer table, the sector benchmark, the gaps, what we would build. Tone for theirs: "here is what the leaders do", never "here is what you lack".
- Order suggested: identity, registries, tiers and an English pass first; footprint, fit score and sector questions second; monthly changes and the sweep third, and only after a real prospect has seen a first report.
- Touches contracts: about ten new questions, a peer step, a sector round, two report shapes.

### D3. One chat instead of many team chats

HIS WORDS: "since there will be many teams and it'll be hard to decide what team to ask what, so i was thinking about creating a one big controller/manager chat where users will ask their needs on there and it'll answer by routing the ask into realted areas ... anthropic also said dont build agents like before". And: "i still want the chat screen to be opened anywhere on the app like chat windows on top of screen as we planned, it should also have it own full page too. agents outputs, analysis, new task creation or changng shedules, basically interacting with agents process".

SUGGESTION: one front door, where the teams are tools and not chat partners. Not a manager agent that routes to team agents.
- One chat button on every screen. It opens a floating window over the current screen, up to three open. It also has a full page, Sohbet: conversations left, the open one in the middle, the jobs it started on the right.
- It knows where you stand: opened on a Brain it means that Brain; opened on a fact, that fact is attached.
- One agent with a short tool list: ask the Brain, start a job, read a job, change or stop a job, set a schedule, read grades. The teams stay fixed, priced and graded pipelines behind it.
- Each kind of ask answers with a card:

| The user writes | It answers with |
|---|---|
| A question | An answer with sources, as Ask does today |
| "Research their exports deeper" | A start card: team, depth, cost cap. One press starts it |
| "What is the research team doing?" | A live card: step, time, cost so far |
| "Show me last week's output" | The report or deck as a card that opens the real page |
| "Refresh this company every month" | A schedule card: what, how often, cap per run |
| "Stop it" or "change it to Derin" | A change card on the running job |
| "How good was research this month?" | A small analysis card: grades, cost, where it failed |

- The rule: the chat proposes, a card shows what will happen and what it may cost, the person presses. Nothing that spends money or writes into a Brain happens from words alone. Facts still go through Bekleyen.
- Every job gets its own page for follow-up. That replaces the separate team window.
- Most parts exist: Ask, the start window, tasks, graders, the team messages table. Schedules are new: the worker contract names "schedule" as a start, nothing is built, and it needs a contract change.
- Build order suggested: Ask in the floating window plus the start card first; live cards and results second; schedules and analysis third.

### D4. Documents for the first test of our own Brain

HIS WORDS: "what newworker docs should we upload to test the variety of info digestions and inital brain creation".
SUGGESTION: choose by what each file tests. About 25 files: the company book and the technical book (long text), the brand book (design-heavy PDF), a price sheet (Excel), the Muse deck (slides), one Fathom transcript, one scan or photo, one contract with names and IBANs (masking), the Hedef-25 list, and both the old 400 a month price list and v1.3 on purpose, so the Brain must catch the clash. Write 30 questions with known answers before uploading, so the test gives a score.

---

## 5. How to stop repeating work: the suggestion on process

The cause named to him: screens were built from written briefs and reviewed as code. Nobody compared a finished screen to anything he had seen. He approved words, then saw pixels. The same happened on the website in November.

SUGGESTION, shaped to fit R5 (built once, he checks live):
1. **One feedback ledger.** Every point on this page keeps its number (F1 to F3, S1 to S8, A1 to A3, D1 to D4), with a ruling, an owner and a state. A point closes only when he has seen it fixed on the live app. No thread asks him what the ledger answers.
2. **One design lead on the strongest model** turns the ledger into exact screen specs. It sharpens his asks; it does not send him previews.
3. **Frame and parts first:** top bar, Brain scope, Ekle, panels, motion, the component bench. Every screen inherits these. He checks that small piece live. If it is wrong, nothing was built on top of it.
4. **Then screens one at a time:** Beyinler and Yeni Beyin, the Brain's home with quick actions and settings, Rapor, Geçmiş, chat.
5. **An inside gate on every screen PR:** a screenshot at his width, judged against the spec by a reviewer whose only job is looks and feel.
6. **Freeze new screen features** until the frame and parts pass. The worker loop, the deploy and the contract work go on.

Said to him honestly: nobody can promise zero corrections. The aim is that his check finds polish, never structure.

## 6. Order of work suggested (not a go)

- **A. Make it run for real.** The worker loop's home in production, the file reader's deploy step, the search key. Then a one-hour smoke test for him and Alp. Nothing else matters until this is done.
- **B. Finish v1 as ruled.** The contract PR (unlocks facts on share links and fuller company cards), Sunum, pause a worker and archive a Brain.
- **C. The screen work of part 3**, in the order of part 5.
- **D. Plan, then build after the first test:** research v2 with the two reports and the draft review (D1, D2); the chat front door (D3).
- **E. Later:** monthly "what changed" rounds and the market sweep; Toplantı when he brings it back; staging on the day a customer's real data goes in.

## 7. Open questions only he can answer

1. Where the worker loop lives in production (his card in the build thread).
2. Which of quick actions, Brain settings and team pages were already approved in earlier previews, once the gap list (S5) is made.
3. The sections of our own Brain (A3): through the draft review, or ruled directly.
4. Whether sections stay a fixed skeleton with a name and colour per Brain (D1), or become free per Brain.
5. Whether he wants the two faults F1 and F2 fixed at once, ahead of the screen work. He was asked and has not answered.

## 8. Where to look

- Hand-overs: `hq-handoff/2026-12-08-hq-v1-build-handoff-14.md` and earlier, in the project's files. Board: `hq-build/board.md`.
- Repo `newworker-org/newworker-hq`: `CLAUDE.md`, `design/README.md`, `docs/contracts/`, `docs/deploy.md`, `config/sections.yaml`, `config/teams.yaml`, `config/questions.yaml`, `config/research.yaml`.
- The three pictures he sent of the live app (top bar, bottom strip over the Map, the Konuşma window) are in the manager thread, not in this file.
