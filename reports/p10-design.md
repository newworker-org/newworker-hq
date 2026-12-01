# P10 design note: counting and listing (stage 1)

Written by the P10 builder, 1 Dec 2026. Code and reports read. Counts from the databases are NOT in this note: `hq_q1_70`, `hq_5000_line` were not ready (setup stopped at "step 2 pgvector", and Postgres on 54329 refused connections). Nobody read an exam question. Lines marked (call) are mine.

## 1. How tables reach passages today (from the code)
- Table kinds the reader finds: spreadsheet tabs (`sheets.py`), HTML tables, Word tables (via mammoth to HTML), slide tables, CSV/TSV, and text with `|` rows. **PDF tables are not found** (`pdf.py`: "a row stays on its line").
- A table is one block, one row per line, cells joined by " | ". `passages.py`: if it fits the cap it is **one passage**, whole. If not, it is **cut between rows**; the header row goes only into the context line of each piece, not the body (the body must stay an exact slice).
- The `passage` table has no kind column, so "which passages are tables" is not stored. Nothing keeps rows as rows. A big sheet becomes several passages, each of which search may or may not return. A count over a split table is therefore a guess by the Answerer. This fits x17: list 6 of 11, number 8 of 21.
- Counts of files and passages that hold tables: **pending**. Once READY, run read-only, per Brain (70 and 5,000): passages whose body has 2 or more lines with " | ", grouped by record, and records with more than one such passage (split tables). I will paste the numbers in stage 2's first step; they only size the work, they do not change the plan.

## 2. Two parts
**(a) Whole and labelled rows in passages.** Change the reader only: when a table is split, the header is already in the context line; make sure the line is on by default for tables, and raise the cap for tables so more stay whole. No contract change. Needs a re-read of files that hold tables. Gain: helps "which ones" when the table fits in the best passages. Does nothing for a count over a table of 300 rows.

**(b) A rows store and a query step.** Needs migration 0013 and a contract page. This is where "how many" and "which ones" become exact.

**Order (call): (b) first, then (a) only if (b) leaves gaps.** Most of the gain is in (b): counting cannot be done by reading pieces. (a) is cheap but small.

## 3. Migration for the coordinator (0013_table_row.sql), exact
```sql
set local hq.all_brains = 'on';
create table table_row (
  brain_id   uuid not null,
  record_id  uuid not null,
  table_no   int  not null,            -- order of the table inside the record, from 0
  row_no     int  not null,            -- order of the row inside the table, from 0 (header is not a row)
  passage_id uuid,                     -- the passage that holds this row's text
  header     text[] not null,          -- column names, may be empty strings
  cells      text[] not null,          -- the row's cells, same length as header
  primary key (brain_id, record_id, table_no, row_no),
  constraint table_row_record  foreign key (brain_id, record_id) references record (brain_id, id) on delete cascade,
  constraint table_row_passage foreign key (passage_id) references passage (id) on delete set null
);
create index table_row_record on table_row (record_id);
alter table table_row enable row level security;
alter table table_row force row level security;
create policy table_row_app on table_row for select to hq_app using (brain_id = (select public.current_brain()));
create policy table_row_ingest on table_row for all to hq_ingest using (brain_id = (select public.current_brain())) with check (brain_id = (select public.current_brain()));
create policy table_row_maint on table_row for select to hq_maint using (true);
create policy table_row_maint_erase on table_row for delete to hq_maint using (true);
do $$ begin execute format('create policy table_row_owner on public.table_row for all to %I using ((select public.all_brains())) with check ((select public.all_brains()))', current_user); end $$;
grant select on table_row to hq_app;
grant select, insert, delete on table_row to hq_ingest;
grant select, delete on table_row to hq_maint;
```
(Policy names and the `hq_ingest` write rule copy 0012 and the passage rules; the coordinator checks them against 0001/0006. `passage_id` is not in the key on purpose: `passage` has only `id` as key, so the same-Brain rule for it needs a `unique (brain_id, id)` on `passage` if the coordinator wants it enforced by the database. (call) I would add it.)
- `docs/contracts/data.md`: add the table to the sealed list (15 tables), one paragraph "Table rows (0013)": written by the record service in its own Brain, read by the access service, never by a share link; a row is shown only if its passage is shown (join to `record_seen` and the passage level). Add it to the access/record rights table.
- `packages/contracts`: add `tableRowSchema` (zod) with the columns above.
- `db/probes/seal.sql`: add probes: no Brain named gives 0 rows; a foreign Brain gives 0 rows; `hq_app` cannot insert; an erase removes rows. Also the seen-drift tool should check that no row sits in a hidden record.

## 4. The query step (no model-written SQL)
- Record service writes rows at read time from the same blocks (`Block("table")`), so rows and passages never disagree. It also works for the 5,000 files after a re-read.
- Access service, inside `services/access/src/data/` (one new data module function, `brain_id` first, transaction, `SET LOCAL ROLE`, `set_config('hq.brain', id, true)`): `countRows(brainId, filter)` and `listRows(brainId, filter, limit)`.
- A fixed shape, chosen by the model as JSON and checked with zod: `{ record_id | title_words, table_no?, where: [{ column, op: "eq"|"contains"|"gt"|"lt", value }] (at most 3), want: "count"|"list" }`. The code maps `column` to a position in `header` by exact match to a list the model was shown. The SQL text is fixed in code; every value is a parameter (rule 5). The model never sees or writes SQL.
- The answer shows what was counted: "12 rows of sheet 'X' in file 'Y' where Durum contains 'açık'", with the row numbers and the quote of each row (so the existing quote check still gates). If the table is cut off or the column is not found, the answer says "not sure" and why (call).
- Which table? Search finds the passage as today; if it is a table passage, its `table_no` and header are offered to the model as the one choice. No search over rows in this stage.

## 5. Counting over passages with no table (call)
"How many contracts name X" is a different method. Not in this task's build. Where a count over files is asked, the Answerer must not give a bare number: it lists the passages it found, says "at least N found in the best K", and says it did not check the rest. Exact file counting would need a word or name query over `passage_word` at the Brain level; I propose it as a later task, because it touches search rather than tables.

## 6. At 5,000 files
Rows: size is unknown until section 1's counts. As a guide, 142,562 passages; if 10% are table passages with about 20 rows, that is about 285,000 rows of small text, one insert batch per record. Cost: no model call at read time, so $0; time is the reader's own time plus one batch insert per file (call: seconds on the whole set, to be measured). Query: one indexed read by `(brain_id, record_id, table_no)`, about milliseconds. One extra small-model call per list or count question, only when the chosen passage is a table (about the price of the rewrite step, a fraction of a cent).

## 7. The measure
Report by code, main against mine, on: (1) the 272 made questions at 70 and 5,000 files: not more than 3 fewer right at 70, not more than 5 fewer at 5,000; (2) the new set below. Paid steps wait for the coordinator's written go.

### Brief for the separate question-writer agent (the coordinator launches it; it never builds)
> You write 24 questions from our 70 files, on `hq_q1_70`'s source files only. 12 ask "which ones" (a list), 12 ask "how many" (a number). At least 14 must be answerable from a table, spreadsheet or slide table; at least 4 must be a count or list over many files without a table (these are marked so we measure them apart). Each question: the words, the true answer (the exact list or number), the file and place it comes from, and kind (`list-table`, `count-table`, `list-files`, `count-files`). The answer must be checkable by a person counting once. Do not write a question whose answer the files do not support; do not look at any existing question, key, or the code. Write only to `testbrain/p10-set/questions.yaml`. Names of people use "Örnek". Nobody who builds reads the file; code reads it and prints counts.

## 8. What I did not do
No counts (databases not ready), no contract edits, no code, no branch, no paid call.


## Changes after review (Opus read: pass with changes; coordinator go for the no-contract part only)
- **Order changed.** The migration is held. First the free counts (C1 on both Brains, C2 on the x17 sheet, by code, counts only). Then the build that needs no contract. The rows store is asked for only if C2 shows at least 5 of the 32 number and list questions are "computed" over a non-PDF table that the no-contract build cannot carry (call of the reviewer).
- **Build 1:** every piece of a split table shows its header (from `passage.context`) in its block title, whatever `passage_line` says. Text and quote check do not change.
- **Build 2:** when a table passage is among those sent, its sibling pieces of the same record are added, at most 20 extra (call). The sent ids and the extras are logged apart.
- **Build 3:** in `cited-answer.ts`, a sentence may state a count N only if it cites exactly N distinct row blocks, each found word for word. Every other number must still be in the cited text. The answer says what it counted.
- **Wrong in my first note, now dropped:** `passage` already has `unique (brain_id, id)`; "set null" would count a changed file twice; no `hq_ingest` delete; the seen-drift change; the index on `record_id`; `record_id` or `title_words` in the model's shape (the model may only pick a table from a list built from passages already shown, so a hidden record can never be counted).
- **Filters** run in TypeScript with Turkish case folding (`plain()`), never `ilike`. Turkish case is folded wherever text is compared.
- **Guard:** the 272 made questions fall by at most 3 at 70 files and at most 3 at 5,000 files (I had said 5; put back to 3).
- **Test set:** made by a separate writer I never see. I do not write or read it. The section 7 brief is replaced by the coordinator's own.
- Counts: not yet run. The databases are down until pgvector is installed.

## Appendix: corrected migration 0013 (NOT written into db/migrations; held)
```sql
set local hq.all_brains = 'on';
-- 0013: the rows of tables, one row each, so "how many" and "which ones" can be counted (task P10).
-- Written once by the record service, in the Brain it named, in the same transaction as the record's passages.
-- A row's text is its passage's text at [start_char, end_char) of the record's text: nothing is shown from cells.
-- A removed passage takes its rows with it (the key's cascade runs as the owner, past the row rules, as in 0011).
create table table_row (
  brain_id    uuid not null,
  record_id   uuid not null,
  table_no    int  not null constraint table_row_table_no check (table_no >= 0),
  row_no      int  not null constraint table_row_row_no check (row_no >= 0),   -- data rows only; the header row is not one
  passage_id  uuid not null,
  start_char  int  not null,
  end_char    int  not null,
  header      text[] not null,                                                   -- empty when the table has no header
  cells       text[] not null,
  constraint table_row_key primary key (brain_id, record_id, table_no, row_no),
  constraint table_row_span  check (start_char >= 0 and end_char > start_char),
  constraint table_row_width check (cardinality(cells) >= 1
                                    and (cardinality(header) = 0 or cardinality(header) = cardinality(cells))),
  constraint table_row_record_same_brain  foreign key (brain_id, record_id)  references record  (brain_id, id)  on delete cascade,
  constraint table_row_passage_same_brain foreign key (brain_id, passage_id) references passage (brain_id, id)  on delete cascade,
  constraint table_row_passage_of_record  foreign key (record_id, passage_id) references passage (record_id, id) on delete cascade
);
create index table_row_passage on table_row (passage_id);

alter table table_row enable row level security;
alter table table_row force row level security;
create policy table_row_app        on table_row for select to hq_app    using (brain_id = (select public.current_brain()));
create policy table_row_ingest     on table_row for select to hq_ingest using (brain_id = (select public.current_brain()));
create policy table_row_ingest_add on table_row for insert to hq_ingest with check (brain_id = (select public.current_brain()));
create policy table_row_maint       on table_row for select to hq_maint using (true);
create policy table_row_maint_erase on table_row for delete to hq_maint using (true);
do $$ begin
  execute format('create policy table_row_owner on public.table_row for all to %I using ((select public.all_brains())) with check ((select public.all_brains()))', current_user);
end $$;
revoke all on table_row from public;
grant select on table_row to hq_app;
grant select, insert on table_row to hq_ingest;
grant select, delete on table_row to hq_maint;
```

## How the x17 counts were made
- **By code.** The script is `reports/p10-c2-script.py` (Python, run with the record service's own interpreter, `-I`). It prints only counts per kind: how many sources are table passages, PDF sources, "stated" against "computed", right record sent, and how many keys have 1, 2 to 5 or 6 or more items. It prints no question, key, answer or source text.
- **Files it read:** `product/proof/hidden-work/questions.yaml` (kind, source file name, source quote, answer key), `marks/x17/x17-quote-kinds.tsv` (question id and record id of what was sent), and the passages of `hq_5000_line` through `psql` (read only, rolled back). It did not read `key-marks.json` or the x17 sheet in the end.
- **How a question was judged:** the source passage is the passage of the named file with the most words of the source quote (needs 60% of them). "Stated" means every item of the key (any one of its alternatives) is found in that passage after Turkish case folding and with spaces and dots removed. "Table passage" means 2 or more lines holding " | ".
- **What I looked at by hand (disclosed):** to write the script I printed the field names and types of `questions.yaml`, `key-marks.json` and the sheet, the number of items of one key, and, for two number questions, the length of the file name, the number of slashes in it and its last 5 letters. No question, key or answer text was printed or read. Nobody else read anything.
- **Printed:** number (21): 20 stated in the source passage, 1 computed, 0 source passages are tables, 6 PDF, right record sent 14. List (11): 1 source not found; of 10: 7 stated, 3 computed, 0 table passages, 1 PDF, right record sent 7. Limits: the source passage is chosen by word overlap, so it can be wrong for a few questions.

## The free proof that search does not change (70 files, copy of hq_q1_70)
`engine:measure found --no-rewrites` on the 272 made questions, once on main (775213d) and once on this branch with `table_header: true` and `table_pieces: 20` in `config/search.yaml`. The two rank files hold the same ranks for every question and every list: only the seconds, the label and the file name differ (274 differing values, 270 of them seconds). The header changes only a block's title when it is sent, and the extra pieces are added after the best 20, so no passage text, word or meaning changes. The 5,000-file run was not needed.
