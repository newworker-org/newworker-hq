-- 0008: the word list of a fact and of a passage is stored, not worked out again for every question.
--
-- Why: the search (services/access/src/data/answer.ts) worked out every fact's word list on every
-- question: 8.7 s in the middle at 200,000 facts (reports/l1.md). The list is a pure function of the
-- text, so the database keeps it on the row, as a generated column. It cannot go stale: the database
-- rewrites it in the same statement that changes the text. It lives on the row, so it carries no text
-- across Brains, and the row rules that cover the row cover it. No index: the wall between Brains runs
-- first, so a word index is not used (the stored list is the gain).
--
-- The expression is the one the search used (work/fold.ts): foldSql (normalize, the Turkish capitals to
-- small letters, lower), then unmarkSql (the quote marks of MARKS become spaces, M2); the
-- "plain" list also turns the Turkish letters into Latin ones (latinSql). The letter pairs are written
-- out here because a stored expression takes no parameters. test/db/stored-words.test.ts compares them
-- with fold.ts, so they cannot drift apart.
--
-- On existing rows: adding a stored column rewrites the table once (claim, then passage) and holds a lock
-- that stops reads and writes of that table for the length of the rewrite. This file names sealed tables.
set local hq.all_brains = 'on';

alter table claim
  add column words       tsvector generated always as (to_tsvector('turkish',
    translate(lower(translate(normalize(body || ' ' || coalesce(quote, ''), NFC), 'İIŞĞÜÖÇÂÎÛ', 'iışğüöçâîû')),
              E'\u201c\u201d\u201e\u00ab\u00bb\u2018\u2019', '       '))) stored not null,
  add column words_plain tsvector generated always as (to_tsvector('turkish', translate(
    translate(lower(translate(normalize(body || ' ' || coalesce(quote, ''), NFC), 'İIŞĞÜÖÇÂÎÛ', 'iışğüöçâîû')),
              E'\u201c\u201d\u201e\u00ab\u00bb\u2018\u2019', '       '),
    'ışğüöçâîû', 'isguocaiu'))) stored not null;

-- A passage: the same expression on its body (the passage search folds it the same way since S1a).
alter table passage
  add column words       tsvector generated always as (to_tsvector('turkish',
    translate(lower(translate(normalize(body, NFC), 'İIŞĞÜÖÇÂÎÛ', 'iışğüöçâîû')),
              E'\u201c\u201d\u201e\u00ab\u00bb\u2018\u2019', '       '))) stored not null,
  add column words_plain tsvector generated always as (to_tsvector('turkish', translate(
    translate(lower(translate(normalize(body, NFC), 'İIŞĞÜÖÇÂÎÛ', 'iışğüöçâîû')),
              E'\u201c\u201d\u201e\u00ab\u00bb\u2018\u2019', '       '),
    'ışğüöçâîû', 'isguocaiu'))) stored not null;

-- The level of an answer, and the two triggers that move it, read answer_fact by its Brain. 0006 read it
-- by answer_id alone, so every answer read the whole table; with the anchors of S1 (a fact of a record
-- seen by many answers) that is minutes. Same results, same rows: the index answer_fact_once starts
-- with brain_id, and the answer row's Brain is the fact row's Brain (the foreign keys say so).
create or replace function answer_level() returns trigger language plpgsql
  set search_path = pg_catalog, public, pg_temp as $$
declare
  from_facts smallint;
  seen       int;
  named      int;
begin
  select count(*) into named from public.answer_fact f where f.brain_id = new.brain_id and f.answer_id = new.id;
  select coalesce(max(x.level), 1), count(*) into from_facts, seen
    from (select c.sensitivity as level from public.answer_fact f join public.claim c on c.id = f.claim_id
           where f.brain_id = new.brain_id and f.answer_id = new.id for share of c) x;
  if seen < named then from_facts := 4; end if;
  new.sensitivity := greatest(2, from_facts);
  return new;
end $$;

create or replace function answer_fact_added() returns trigger language plpgsql
  set search_path = pg_catalog, public, pg_temp as $$
begin
  update public.answer set sensitivity = sensitivity where brain_id = new.brain_id and id = new.answer_id;
  return null;
end $$;

create or replace function claim_level_moves_answers() returns trigger language plpgsql
  set search_path = pg_catalog, public, pg_temp as $$
begin
  update public.answer a set sensitivity = a.sensitivity
   where a.brain_id = new.brain_id
     and a.id in (select f.answer_id from public.answer_fact f where f.brain_id = new.brain_id and f.claim_id = new.id);
  return null;
end $$;
