# Run 7: the first real-model Araştırma round (research round 1)

Run on 8 Dec 2026, 01:32 to 01:37 UTC, by a run7 subagent. Code: a fresh worktree of `origin/main` at `d986240`
(`/home/user/wt/run7`, detached). Nothing in the repository was changed, committed or pushed.

## Setup

- Database `hq_research1` on the local server (port 54329): made owned by `hq`, `vector`, 27 migrations, seeded,
  logins, `ornek@example.com` added as founder, `pnpm workers:sync` (`research-plan` and `research-close` version 1).
- Env file: `/mnt/project-files/hq-build/run6/tools/run7-env.sh` (a copy of `run-env.sh`: `hq_research1`, port 8798,
  `STORAGE_DIR=.../run6/tools/storage-run7`). The key is mapped from the environment as before; it is not in any file
  or log written here.
- The round's cap at 2 dollars: the budget row `run:light` was set to 2 in `hq_research1` only (data, not config:
  `update budget set usd = 2 where scope = 'run:light'`). The root task's `budget_usd` was 2.
- A second lock: `pnpm engine:run start proof --cap 5` (every call counts; refused at 5 dollars). Closed at the end.
- A guard script outside the repository (`/tmp/run7scripts/watch.sh`) read `GET /api/month` every 30 s, to stop
  everything above 5 dollars or after 43 minutes. It never had to.
- Services: `start.sh /home/user/wt/run7 run7-env.sh` (access, record runner, `pnpm work:run`); `stop.sh` at the end:
  all three stopped on SIGINT.
- Brain: `POST /api/brains` `{"name":"Örnek Lojistik A.Ş.","kind":"company"}`, slug `ornek-lojistik-a-s`.
- Round: `POST /api/brains/ornek-lojistik-a-s/research` `{"depth":"light","note":"Kara yolu taşımacılığı ve depolama
  yapan bir şirket olduğunu düşünüyoruz. Hizmetlerine ve müşterilerine bakın."}` answered `202 {task_id}`.
  Hafif (light) was chosen: it runs the same plan, search, pick, read and close path as Standart, with fewer questions.
  No web address and no card fields were sent (an address would have to be invented, and could belong to someone).
- **Search engine that ran: Claude's web search** (`web_search_20250305` on `claude-haiku-5-5`, job `search`).
  `HQ_SERPER_KEY` is not set, so `serper` answered `no_key` and every search fell to `claude`
  (`config/web-search.yaml` `engines: [serper, claude]`; `services/access/src/search/index.ts`).

## Numbers

| What | Value |
|---|---|
| Round (research-plan) cost | **$0.1904** (cap $2; 9.5 % of it) |
| of which: 12 searches (Haiku + search fee) | $0.1367 (each about $0.0115: about $0.0015 tokens + $0.01 search fee) |
| of which: 2 plan calls (Opus: PLAN, PICK) | $0.0537 (PLAN $0.0217, PICK $0.0321) |
| Close (research-close) cost | **$0.0000** (no model call: card skipped, report skipped) |
| First report edition cost | $0 (not asked) |
| Grade cost | $0 (not queued) |
| Month spend after (`GET /api/month`) | $0.1904 of $150 |
| Run lock (`engine:run show`) | spent $0.1904, held $0, 3.8 % of $5 |
| Cross-check | sum of step costs = task `spent_usd` = month = run = round line `cost_usd` = $0.1903977 |
| Model calls | 14: 12 Haiku (searches), 2 Opus (plan) |
| Tokens | Haiku 156,307 in, 2,066 out, no cache; Opus 7,710 in, 847 out, 1,145 cache write, 1,145 cache read |
| Searches made | 12 (6 questions x 2 queries), all answered by claude after serper `no_key` |
| Pages picked to read | 0 (PICK chose none: every result was about other companies) |
| Passes | 1 of 2 (stopped: "the last pass answered nothing and queued nothing new") |
| Questions asked / answered | 6 / 0 |
| Facts written | 0 |
| Time to first fact | none (no fact) |
| Round start to first model step | 7 s (PLAN 5.5 s) |
| Searches done | 01:32:53 to 01:33:01, 8 s for 12 searches (4 at once), avg 1.96 s, max 2.36 s |
| Time to round end | **107 s** (01:32:46.398 to 01:34:33.460), of which 90 s the settle wait |
| Close queued | at the round's end, `wake_at` +60 s, `parent_id` null, budget $0.6, dedupe `close:<root>` |
| Time to close end | **167 s** from the start (close ran 01:35:33, done 01:35:33.700) |
| Card filled | no: `GET card` = `{"phase":"P0","card":null}`; close step `skipped close card {"facts":0}` (card_min_facts 5) |
| Pack set | no: `brain.pack` null |
| Groups proposed | 0 (`ran close groups {"proposed":0}`); `brain_type` 0 rows, queue empty |
| Report edition written / frozen | no: `skipped close report {"facts":0}` (report_min_facts 10); `GET reports?scope=brain` = `{"latest":null,"editions":[]}` |
| Graded (score) | no grade (none queued; `GET grades` = `[]`) |
| Failed or refused steps | none (no `failed`, `blocked`; no `reason` set on any step) |
| Logs | no error or warning lines in access.log or loop.log |
| Total wall time with services up | 01:32:30 to 01:37:22, under 5 minutes |

Close handover: `Closed: card 0 fields, pack kept, 0 groups proposed, edition 0 not asked, grade not queued.`
Round handover: `Stopped: the last pass answered nothing and queued nothing new. Answered 0 of 6 questions.`

**Verdict.** The thin round ended cleanly and cheaply; the close ran, skipped the card (0 < 5 facts) and the report
(0 < 10 facts) correctly, queued no grade and spent nothing. The costs add up exactly across steps, task, month and run.
The card, the pack, groups with real proposals, a frozen edition and a grade were **not** exercised: a made-up company
gives no facts. Proving those needs a round on a company with a web presence (a gold company), or a Brain with
uploaded Örnek facts before the round.

## Faults found

1. **should. A search that worked is shown as "atlandı" on Live.** Every claude fallback writes a second step,
   kind `note`, state `skipped`, with English text in `error`. Twelve good searches gave twelve `skipped` lines.
   `GET /api/live`:
   `{"n":4,"kind":"note","verb":"skipped","target":"Örnek Lojistik A.Ş. lojistik sözleşmesi müşteri anlaşması","state":"skipped","error":"serper: HQ_SERPER_KEY is not set: no search was made on serper, answered by claude"}`.
   The screen maps `skipped` to "atlandı" (`apps/hq/src/ui/words.ts`). A person reads half the round as skipped work.
   As long as there is no Serper key this happens on every search. Better: state `ok` (it is a note of which engine
   answered), or one note a round.
2. **should. The close's handover says "pack kept" when there is no pack.** `brain.pack` is null after the close, yet the
   handover reads `pack kept`; and `edition 0 not asked` names an edition number 0 that does not exist. Read by a
   person in the trace once T3 is built. Suggest `pack none` and `edition not asked`.
3. **should. Nothing tells a person why the card is empty.** After the round and close, `GET card` answers
   `{"phase":"P0","card":null}` and `GET reports?scope=brain` `{"latest":null,"editions":[]}`. The reason (0 facts, below
   5 and 10) is only in step messages `{"facts":0}`. The round line says `questions_answered 0, new_claims 0`, which
   helps, but the card and report places on the screen will be blank with no sentence. (Expected for a made-up company;
   the screen needs a line such as "Bu turda bilgi bulunamadı; kart boş kaldı.")
4. **note. English step targets on Live.** `round pass 1 PLAN`, `round pass 1 PICK`, `round pass 1 reads`,
   `close card`, `close groups`, `close report` are written as `target` and returned by `GET /api/live` as they are.
   The ask and upload steps are mapped by code; check that the Live screen maps these too.
5. **note. A plan record with a raw id and English title stays `received` for ever.** `record` row kind `web`, origin
   `lookup`, state `received`, title `round plan f32a52bf-be2b-47f2-ba8c-a6e57766d8aa pass 1`
   (`services/access/src/data/rounds.ts` `planTitle`). By design (it holds the planned queries), but any list of the
   Brain's sources or of records "waiting" would show it with a uuid and English words.
6. **note. The round waits the full settle time even when it queued nothing to read.** PICK queued 0 reads at 01:33:03;
   the round checked at 01:34:33 (`settle_check_seconds: 90`). 90 of the round's 107 seconds were an empty wait.
   The close then waits its own 60 s (`wake_at` +60 s) though the round was already `done`.
7. **note. The round's open questions and the Brain's gaps differ on screen.** The round line has `gaps_left: 32`
   (holes plus gaps, as the contract says) while the Brain card says `"gaps":0,"holes":32`. W5C draws "32 açık soru";
   make sure the Brain's page does not show "0" for the same thing.
8. **note. `GET /api/tasks/:id` (the trace, in `api.md`) answers `404 not_found`** for both the round and the close
   task. It is not built yet (board T3, waiting). Until then the handovers above cannot be read over the API; only
   `GET /api/teams/arastirma/tasks` (state, times, cost) and `GET /api/live` (steps).
9. **note. Search results for a made-up name are other, real companies.** Claude's web search returned pages of
   unrelated firms (a law firm's contract template, a state company's tender news, another logistics firm's service
   pages). PICK read none of them: correct. Their URLs and titles are kept in the Brain's lookup records' `meta`
   (expected for search results; they are not facts).
10. **note. Search is the cost.** 72 % of the round was the 12 searches, mostly the $0.01 search fee; Claude's search
    is about 11 times Serper's listed price a search. With a Serper key the same light round would cost about $0.07.
11. **note. A light round stopped after pass 1.** Correct by the rule (nothing answered, nothing new), and cheap. A
    second pass with other query forms (without "A.Ş.", with the sector) was never tried; for a thin real company that
    may be worth one more pass. A question for the lead, not a fault.

Not done: no Standart round (Hafif exercised the whole path); no card fields, address or Sunum tick sent; no second
start while a round was open (the round ended within two minutes). `hq_research1` is kept for reading.
