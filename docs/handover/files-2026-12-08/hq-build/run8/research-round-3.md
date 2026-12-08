# Run 8: the third real-model Araştırma round (research round 3), after the R4 fixes

Run on 8 Dec 2026, 04:17 to 04:34 UTC, by a run8 subagent. Code: worktree `/home/user/wt/run8` at `origin/main` `026b9f1`
(PRs 215 to 218 merged; `pnpm install --frozen-lockfile`, `uv sync --locked`, app built by start.sh). Nothing in the
repository was changed, committed or pushed (`git status` clean).

## Setup

- Database `hq_research3` (port 54329), made as run 7b made hq_research2: owned by `hq`, `vector`, `db:migrate` (27),
  `db:seed`, `db:logins`, `people:add ornek@example.com "Örnek Kişi"`, `workers:sync` (15 cards). Left in place.
- Env file `run6/tools/run8-env.sh` (hq_research3, PORT=8800, STORAGE_DIR=.../storage-run8); key read from the environment variable the file names, never printed or written.
- Caps: `run:light` budget 2 USD (data in hq_research3 only); the round task `budget_usd` 2; run lock `engine:run start proof --cap 5`
  (stands open, $0.636 of $5). Guard `/tmp/run8scripts/watch.sh` (stop above $3 or after 50 min) never fired.
- Note: `start.sh` could not be run as `./start.sh` here (`/usr/bin/env: Permission denied`, noexec mount); run with `bash start.sh`.
- Brain `{"name":"Örnek Kestane Yapı A.Ş.","kind":"company"}`, slug `ornek-kestane-yapi-a-s`.
- Archive `pnpm archive:make --size ci --seed 1` (44 files, 123 pages), uploaded 04:19:35.8 with `upload.py`: 40 kept, 3 refused, 1 seen.
- Round: `POST .../research {"depth":"light","note":"Yapı malzemesi üreten ve satan bir şirket. Ürünlerine, müşterilerine ve pazarlarına bakın."}` at 04:23:06.7, 202. No web address. Search: Claude's web search (no Serper key).

## Verdict on the test (point 1): PASS

No card part rests on a web page. The round read no page at all, so nothing web-based could reach the card; the card
and the report rest on upload facts only (all 155 live facts, 60 proposed and 1 rejected have `record.kind=file, origin=upload`).

## 1. The card

Brain card at the end: `title: null`, `tags: ["Yapı malzemesi"]`, `voice: null`, `for_us: []`, groups who, shape and run empty,
group what has one field:

| Field | Value | Rests on | Record |
|---|---|---|---|
| Ürün (what) | "Lavabo bataryası, mutfak dolabı modülü, kapı kolu seti" | 6 facts: Lavabo bataryası, Mutfak dolabı modülü and Kapı kolu seti, each in "Fiyat Listesi 2025" and "Fiyat Listesi 2025 v2" (section B) | upload (files), no host |
| tag "Yapı malzemesi" | | the person's note | typed note ("Araştırma notu"), not a web page |
| title | none written | | |

Close step (`research-close`, `close:card`, 1 Opus call, 10.0 s, $0.0435): `fields 1, dropped 9, pack_set false, kept_ours 0,
pack_kept false, unreadable false, kept_confirmed 0`, `dropped_why {private_word: 9, other 0, no_refs 0, number_not_held 0, unconfirmed_site 0}`.
Groups step: `{"proposed":0}`. Report queued: edition 1.

Handover: `Closed: card 1 fields, pack none, 0 groups proposed, edition 1 asked, grade queued.` ("pack none": run 7b's "pack kept" fault is fixed.)

## 2. Web pages the round read

None. Pass 1 PICK chose one page, `https://www.ticaretsicil.gov.tr/view/hizlierisim/unvansorgulama.php` (the official trade registry
title search; a registry, not a namesake). The fetcher failed in 18 s: `timeout`, "Not fetched: www.ticaretsicil.gov.tr did not answer in
time." (`pages_read 0`). Pass 2 PICK chose no page. The 24 searches (12 per pass) made 24 `web/lookup` records and no fact
(`new_claims 0`, "Answered 0 of 6 questions" both passes). So no namesake was read; whether the searches showed one is not kept.

PLAN and PICK requests: the line "No web address was given. A site whose address matches the company's name may belong to another
company with the same name; prefer pages that name something our team said (the note, the card)." is in `research-plan.ts:226`, in `room`,
which is put in front of all three calls (PLAN at 470, PICK at 635, NEXT at 709) and no web address was sent. I could not see the stored
request text (`keep_messages` off; the `asked` steps have no message), so this is read from the code, not from the request.

## 3. The report edition

Brain edition 1 (scope brain), `frozen: true`, sensitivity 3, written 04:25:41.27, asked 04:25:25.96 (15.3 s); 6 Sonnet calls, 87 facts,
`dropped_refs 0, dropped_numbers 0`; the step has no `lead_unconfirmed` (none set). Lead: "Bu kapsam beş alanı içeriyor: pazar,
operasyon, tedarik ağı, şikayetler ve uygunluk belgeleri." (cites 5 facts, all from "Yıllık Rapor 2025", upload). It names no company, so there is
no company claim to be unconfirmed; but it is a dull lead. Sections: 5 notable (complaints 103 at Denizli Hattı 11; prices from 2025-01-01;
72 suppliers in Trabzon Ağı; stock count and delivery 17 and 29 days; one more), 3 next, 10 gaps, people and changed empty. Sources of the cited
facts: all uploads: Yıllık Rapor 2025 (gaps 10, lead 5, notable 5), Fiyat Listesi 2025 and v2 (7), Teklif, Duyuru 6, Sunum 7, Mutabakat 2, Toplantı Notu 3,
Çalışma Takvimi İş Planı, Rapor 1. Gap lines are now whole sentences (run 7b fault 2 fixed).

## 4. The grade

**total 0.7321, passed true.** `right_company` **2 of 2**, why (Turkish): "Adres verilmemiş. Ancak kayıtlar Yıllık Rapor 2025, Fiyat Listesi 2025 ve Teklif gibi
şirketin kendi belgelerine dayanıyor; ad ile bulunan dış bir siteye dayanan satır yok." Others: sourced 2, questions 0 (no legal entity, founding year, owner,
size, offices, customers answered), primary 2, dated 1, clashes 2, unknowns 1, people 2, plain 1. All `why` are Turkish now (run 7b fault 5 fixed).
Handover: `graded 73.21%, passed`.

## 5. Timing (UTC, 8 Dec)

| What | Value |
|---|---|
| Upload kept to settle (last batch edition, frozen) | 04:19:35.8 to 04:22:29.5 = 174 s |
| Round start to first model step | 8.8 s (PLAN 5.7 s); 12 searches done by 04:23:24 (18 s) |
| Pass 1: reads queued 04:23:28.2, fetch failed 04:23:46.6, **check at 04:24:58.6** | **72 s of waiting after the only read had failed** (the task `wake_at` was 04:24:58.2, a 90 s timer) |
| Pass 2: NEXT 04:25:04.9, PICK 04:25:15.8 (no reads), check | **0 s** (the empty 90 s wait of run 7b is gone) |
| Round end (research-plan done) to close start | 04:25:15.8 to 04:25:15.8, **0 s** (run 7b: 60 s); first close model call ended 04:25:25.9 |
| Edition asked (04:25:25.96) to written | 04:25:41.27 = 15.3 s |
| Edition written to the close queuing the grade | 04:25:41.27 to 04:25:41.33 = **0.06 s** (run 7b: 45 s) |
| Grade queued to written | 04:25:41.3 to 04:25:55.95 = 14.6 s |
| **Round start to grade written** | 04:23:06.7 to 04:25:55.9 = **169 s (2.8 min)** (run 7b: 345 s) |
| Services up | about 04:18:40 to 04:33:40 |

## 6. Costs (USD)

| What | Cost |
|---|---|
| Upload and settle | **$0.1130** = Reader 0.0387 (44 calls) + Checker 0.0148 (28) + Sorter 0.0106 (39) + batch editions 1 and 2 0.0489 |
| Round (research-plan) | **$0.3912** (cap 2; 19.6 %) = 24 searches $0.2715 (69 %) + 4 plan calls (PLAN, PICK, NEXT, PICK) $0.1197 |
| Close (`close:card`) | **$0.0435** |
| Reporter, brain edition 1 | **$0.0360** (6 calls, 87 facts) |
| Grader | **$0.0523** (1 Opus call, 14.5 s) |
| Close, reporter, grader together | $0.1318 |
| Month (`GET /api/month`) | **$0.635924** of $150 |

Cross-check: sum of all `run_step.cost_usd` = $0.635924 = month = run lock (12.7 % of $5); 0.1130 + 0.3912 + 0.0435 + 0.0360 + 0.0523 = 0.6360. The round task's
`spent_usd` = 0.3912 = sum of its steps. Run 7b: $0.491 in all; this round costs more because it ran 24 searches against 16 and its plan calls cost more.

## 7. Faults

### must
None.

### should
1. **Pass 1 still waits out its 90 s timer after the last read has failed.** The fetcher task failed at 04:23:46.6; the plan woke at 04:24:58.2 (`wake_at`), 72 s later. R4 lane B
   removed the empty waits (pass 2: 0 s; round end to close: 0 s; edition to grade: 0.06 s) but not this one: a failed read should wake the round at once.
2. **The card is thin: 1 of 10 parts kept, no title.** The close proposed 10 parts and the code dropped 9 as `private_word` (a part that cites a person's fact or a
   level 3 fact, or has a word held by one). The Brain is level 3 throughout (edition sensitivity 3), so most of what the Brain knows may not stand on the card.
   If that is the intent, fine; if not, the rule over-drops. The step keeps only the count, not which 9 (same as run 7b note 7). The title stays null.
3. **The report's lead is generic**: "Bu kapsam beş alanı içeriyor: ..." says what areas the Brain covers, not what the company is. Without a web page the Brain has no
   identity facts (the grader's `questions` 0: legal entity, founding year, owner, size not answered).
4. **A search that worked is still shown as skipped** (run 1 fault 1, still): 2 of 24 searches have a `note skipped` step, 0 of 24 in a failed state; the others `ok`.
   (Checked: only 2 skipped notes this time, "kuruluş ilanı sermaye" and "merkez ofis showroom"; the cause was not read.)

### note
5. The only page picked was a registry search form (`ticaretsicil.gov.tr`) that times out; a form page cannot answer a question. The round found no fact from the web at all (0 of 6 questions, twice).
6. One batch-edition step is `skipped`: "an area's answer was not in the fixed form; the area is left out" (reporter, 04:22:25, edition 2 of the upload). A frozen batch edition
   lacks one area. Brain edition 1 was complete (0 dropped refs).
7. One Sorter step `failed` at its output cap (200 tokens) and was retried at 400, as designed.
8. Reader skips (21) are the designed `found_twice`, `too_short` refusals and one `bad_item` (`facts[2].thing.kind "offer": not in the list`, a kind the model invented).
9. `start.sh` needs `bash start.sh` on this container (noexec).
10. Logs: access.log and loop.log have no error or warning. record.log: the known `UV_NATIVE_TLS` notice and "Not read: damaged: this PDF cannot be opened (PdfStreamError)" (the damaged test PDF).
    A failed fetch is a `failed` fetcher step (timeout), not a log line.
11. Not done: no Standart round; no address, card field or Sunum tick sent; masking counts not read (`keep_messages` off); Teklif first-fact time not measured.

`hq_research3` is kept. Services stopped with stop.sh at 04:33:40; the guard script ended; the run lock (`proof`) is left open at $0.636 (not stopped, as the task did not ask).
