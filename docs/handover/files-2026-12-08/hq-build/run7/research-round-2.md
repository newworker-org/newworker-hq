# Run 7b: the second real-model Araştırma round (research round 2), with the close doing its whole job

Run on 8 Dec 2026, 01:40 to 01:52 UTC, by a run7 subagent. Code: the worktree `/home/user/wt/run7`, fetched;
`origin/main` was still `d986240` (no change since run 1, so no re-install and no app rebuild). Nothing in the
repository was changed, committed or pushed (`git status` clean).

## Setup

- Database `hq_research2` (port 54329), made as `hq_research1`: owned by `hq`, `vector`, `pnpm db:migrate`,
  `db:seed`, `db:logins`, `people:add ornek@example.com "Örnek Kişi"` (founder), `workers:sync` (15 cards, each version 1).
- Env file `/mnt/project-files/hq-build/run6/tools/run7b-env.sh`: a copy of `run7-env.sh` with `hq_research2`,
  `PORT=8799`, `STORAGE_DIR=.../run6/tools/storage-run7b`. The key line is the same mapping; the key was never printed.
- Caps: `update budget set usd = 2 where scope = 'run:light'` in `hq_research2` only (data, not config); the round
  task's `budget_usd` was 2. Run lock `pnpm engine:run start proof --cap 5`, stopped at the end at $0.491 (9.8 %).
- Guard outside the repository (`/tmp/run7bscripts/watch.sh`): `GET /api/month` every 30 s, stop above $5 or after
  50 minutes. It never had to.
- Services: `start.sh /home/user/wt/run7 run7b-env.sh`; `stop.sh` at 01:52: access, record runner and loop all
  stopped on SIGINT. The run-7 logs were copied to `run6/tools/logs/run7-saved/` before the start overwrote them.
- Brain `{"name":"Örnek Yapı A.Ş.","kind":"company"}`, slug `ornek-yapi-a-s`, `hold_level3: false`.
- Archive: `pnpm archive:make --size ci --seed 1 --out /tmp/run7bscripts/arch` (44 files, 1.5 MB, 123 pages), then
  `upload.py http://127.0.0.1:8799/api ornek-yapi-a-s .../files/ornek-yapi` at 01:41:21.
- Round: `POST /api/brains/ornek-yapi-a-s/research` `{"depth":"light","note":"Yapı malzemesi üreten ve satan bir
  şirket. Ürünlerine, müşterilerine ve pazarlarına bakın."}` at 01:44:33.6, `202 {task_id}`. No web address sent.
- Search: Claude's web search (`HQ_SERPER_KEY` not set, as in run 1).

## Numbers

| What | Value |
|---|---|
| **Upload and settle cost** | **$0.1133** (run 2: about $0.10) |
| of which | Reader $0.0399 (44 calls), Checker $0.0150 (29), Sorter $0.0097 (40), Reporter batch summary $0.0487 (9, Sonnet) |
| Upload result | 40 kept, 3 refused `never_load` (`.~lock.Teklif 0001.docx#`, `eval/Not 0002.txt`, `exam/Not 0001.txt`), 1 seen; files: 30 read, 3 needs_ocr, 7 skipped |
| First fact of `Teklif 0001.pdf` | **47.6 s** after kept (parsed at 16.3 s). Run 2: 50.5 s (parsed 14.9 s). Target 60 s |
| Settle (batch `made_at` 01:41:21 to last Reader/Checker/Sorter step 01:43:40.5) | **139 s, 2.3 min** (run 2: 2.5 min); last batch summary (edition 2, frozen) at 01:44:19, 178 s |
| Facts after settle | 166 live (99 checked, 67 draft), 56 proposed; 0 failed or refused steps |
| **Round (research-plan) cost** | **$0.2687** (cap $2; 13.4 %) = plan task $0.2657 + its read $0.0019 + check $0.0010 |
| of which: 16 searches (Haiku + fee) | $0.1825 (68 % of the round) |
| of which: 4 plan calls (Opus: PLAN, PICK, NEXT, PICK) | $0.0833 |
| Passes | 2 of 2 ("Stopped: the light round's 2 passes are done. Answered 4 of 6 questions.") |
| Questions asked / answered | 6 / 4; `gaps_left` 97 |
| Pages read | 1 (pass 1: `https://ornekyapi.com.tr`, a real firm's home page; see fault 1). Pass 2 picked none |
| New facts from the round | 10 (all from that page: 8 checked, 2 gap) |
| Round start to first model step | 6.8 s (PLAN 5.8 s) |
| Time to first round fact | 38.7 s (01:45:12.3) |
| Time to round end | **212 s** (01:44:33.6 to 01:48:05.7), of which 2 x 90 s settle waits |
| **Close (research-close) cost** | **$0.0293** (1 Opus call, `close:card`, 4.7 s) |
| **Reporter (brain edition 1) cost** | **$0.0429** (7 Sonnet calls, 107 facts, 0 dropped refs, 0 dropped numbers) |
| **Grader cost** | **$0.0369** (1 Opus call, 6.2 s) |
| Close, reporter and grader together | $0.1091 |
| Card fields filled | **4**, 2 dropped by code: Kuruluş "2007, İstanbul", Çalışan "250 uzman", Ürün "Demir, çimento, tuğla ve diğer kaba yapı malzemeleri", Hizmet "Konut, ticari ve endüstriyel yapılar için bakım ve onarım"; group `run` empty. Title and 5 tags written. All Turkish; no raw id; no English value |
| Pack set | **no** (`pack_set: false`, `brain.pack` null; packs on offer: ulasim, ajans, uretim) |
| Groups proposed by the close | **0** (`{"proposed":0}`); the Matcher had already proposed "bölge" during the upload (1 `brain_type` row, `proposed`) |
| Brain report edition | **1**, `frozen: true`, sensitivity (level) **3**, written 01:49:26.7, 16 s after it was asked |
| Grade | **total 0.5357, passed false** (rubric of `research-close` card 1); 8 of 9 criteria 1 of 2, `people` 2 of 2 |
| Close timeline | queued 01:48:05.7 (+60 s) → card, groups, report asked 01:49:10.7 → edition written 01:49:26.7 → close woke 01:50:11.8, queued grade → grade 01:50:18.2 |
| Round start to grade written | **345 s (5.7 min)** |
| Month after (`GET /api/month`) | **$0.4910** of $150 |
| Run lock (`engine:run`) | $0.4910 spent, $0 held, 9.8 % of $5 |
| Cross-check | sum of all `run_step.cost_usd` = month = run = $0.491047; round line `cost_usd` = plan + read + check |
| Level 3 | Brain not held (`hold_level3: false`): 0 steps with "held back"; masking is always on in the wrapper. No call was held and none needed to be |
| Logs | no error or warning in access.log or loop.log; record.log only the known `UV_NATIVE_TLS` notice and the damaged test PDF |
| Wall time with services up | 01:40:59 to 01:52:10, 11 minutes |

Close handover: `Closed: card 4 fields, pack kept, 0 groups proposed, edition 1 asked, grade queued.`
Reporter: `edition 1 written (report 15127b56-…)`. Grader: `graded 53.57%, not passed`.

**Verdict.** The close did its whole job for the first time with real models: card written, groups looked at, a
frozen whole-Brain edition asked and written, the grade queued and written, all in under 6 minutes for $0.49 in
total. Costs add up exactly. But the card and the report's lead were filled from a real namesake's web page, not
from the Brain's own 166 facts (fault 1).

## Faults

### must

1. **The card and the report lead came from a real company's website, found on the name alone.** Pass 1 PICK chose
   `https://ornekyapi.com.tr` (page title "ANA SAYFA - Örnek Yapı İnşaat"), the fetcher read it, and its 10 facts went
   live. All 4 card fields, the card title and the report's lead ("Örnek Yapı İnşaat, 2007'de İstanbul'da … bugün 250
   uzmanla çalışıyor") rest on that page; none of the 166 archive facts reached the card. No address was given, and
   nothing asked a person whether that site is this company's. The grader scored `right_company` 1 of 2 and wrote
   "Nothing points to a namesake". Two consequences:
   (a) for testing: "Örnek Yapı" is the name of a real firm with a web site, so a research round on the Örnek archive
   pulls real company data into the test Brain (rule 6). The data is only in the local `hq_research2`; nothing went
   into the repository. Future rehearsals need a Brain name with no web presence, or a round that is told the site.
   (b) for the product: a site whose domain matches the name is taken as the company's own and fills the card
   unchecked. For a real client with a common name this puts another company on the card. Suggest: a site the person
   did not give is a guess until a person confirms it (or until it agrees with uploaded facts), and the close does not
   fill the card from an unconfirmed site alone.

### should

2. **The report's gap lines are cut mid-word.** All 10 `gaps` lines of edition 1 end in "…" at 47 to 48 characters,
   e.g. "Şirketin resmi unvanı, sahibinin kim olduğu ve…". They are the `short` of gap facts, cut by the Reader
   (`services/access/src/work/reader.ts` `cut`); the body is 94 to 157 characters. A frozen edition now holds ten
   unfinished sentences. The grader also marked "plain" 1 of 2 partly for this.
3. **The handover still says "pack kept" when there is no pack** (run 1 fault 2, not fixed). `pack_set: false`,
   `pack_kept: false` in the step, `brain.pack` null, handover `pack kept`.
4. **A search that worked is still shown as skipped** (run 1 fault 1, not fixed). 16 searches gave 16 `note` steps
   in state `skipped` with the English error "serper: HQ_SERPER_KEY is not set: … answered by claude".
5. **The grade's reasons are English.** Every `why` in `grade.scores` (and in `GET /api/brains/:slug/grades`) is English,
   e.g. "Most lines cite a source, but …". If the screen shows them, a person reads English; if not, ignore.
6. **The grade failed (0.5357) and nothing follows from it.** The frozen edition 1 stands as the Brain's latest report;
   the close's handover says only "grade queued". Is a failed grade meant to be shown, retried or held? A question for
   the lead; the grader's reasons (undated figures, two supplier counts that disagree unflagged, filler in gaps) are fair.

### note

7. **Card: 4 of 22 labels, 2 dropped by code, and the reasons are not kept.** The step says `dropped: 2` only.
   "250 uzman" carries no date. The `run` group is empty.
8. **Pack not set, groups 0: correct.** None of ulasim, ajans, uretim fits a building firm. The close proposed no group
   because the Matcher had proposed "bölge" during the upload and "hat" is already a type (ulasim, uretim).
9. **Empty waits** (run 1 fault 6, still): pass 2 queued no reads at 01:46:35 and the round checked at 01:48:05 (90 s);
   the edition was written 16 s after it was asked, but the close looked again only after its 60 s wait. 151 of the
   345 s from start to grade were waiting with nothing open.
10. **English queue titles in Bekleyen** from the upload: "Are these two people the same person?", "Are these two
    companies the same company?", "The Checker is not sure: the text speaks to an AI." Check that the screen maps them.
11. **`GET /api/tasks/:id` still answers 404** (T3 not built); handovers read from the database here.
12. **Search is still most of the cost:** $0.1825 of the round's $0.2687 for 16 searches.
13. **Upload:** 3 refused against run 2's 2: the editor's lock file `.~lock.Teklif 0001.docx#` is now refused
    `never_load` too (correct). Live facts 166 against run 2's 155.

Not done: no Standart round; no address, card field or Sunum tick sent; the masking counts were not read (requests are
not kept: `keep_messages` off), only that no call was held. `hq_research2` is kept for reading; it holds the 10 facts of
the real firm's page (fault 1) and can be dropped when no longer needed.
