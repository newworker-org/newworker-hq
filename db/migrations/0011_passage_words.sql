-- 0011: the words of each passage in a table of their own, one row per word, so the search can look a word up.
--
-- Why: at 109,000 passages the four word lists of a search take 6.15 s of 9.7 s (reports/b2.md). Today each
-- question word is matched against the word list of every passage the asker may see. A text index on those
-- lists cannot help the services: the text match is not "leakproof", so under the row rules the planner reads
-- every passage first (reports/b2-design.md, section 3). An equal sign on text is leakproof, so a plain index
-- on (Brain, word) can be used under the row rules.
--
-- What it holds: passage_word has one row for each word of passage.words (weight 1) and one for each word of
-- passage.words_plain, the same text in plain Latin letters (weight 0.5). The weight is what the search counts
-- for a hit in that list (services/access/src/data/passages.ts). A word here is a stored word exactly as the
-- list of 0008 holds it ("lexeme"), so a search finds the same passages as the match on the list.
--
-- Kept by the database, never by a writer:
-- - a new passage: its words are added in the same statement (a statement trigger, so one insert of many
--   passages adds their words in one go);
-- - a changed text: its old words go and its new words come, in the same statement;
-- - a deleted passage: its words go with it (the key below, "on delete cascade"). The database runs a key's
--   own work as the owner of the table and past the row rules, so the erase rights need no rights here to
--   delete a passage.
-- No service may write this table. The two trigger functions run as the owner, switch hq.all_brains on for
-- their own work, and put it back, as record_level_changed does (0002). They write only words of the passages
-- that the statement itself wrote, and the key says each row's Brain is its passage's Brain.
--
-- Sealed like every knowledge table: row rules forced on the owner too, hq_app reads the Brain it named,
-- hq_maint reads and deletes, the owner passes only with hq.all_brains on. The record service and a share link
-- get nothing. db/probes/seal.sql tries it.
--
-- On existing rows: the words of every passage are written once, here. At 109,000 passages that is about
-- 13.5 million rows (reports/m11.md has the time and the size).
set local hq.all_brains = 'on';

create table passage_word (
  brain_id   uuid not null,
  passage_id uuid not null,
  word       text not null,
  weight     real not null constraint passage_word_weight check (weight = 1 or weight = 0.5),
  constraint passage_word_passage_same_brain foreign key (brain_id, passage_id) references passage (brain_id, id)
    on delete cascade on update cascade
);

insert into passage_word (brain_id, passage_id, word, weight)
select p.brain_id, p.id, w.word, x.weight
  from passage p
 cross join lateral (values (p.words, 1::real), (p.words_plain, 0.5::real)) as x(list, weight)
 cross join lateral unnest(tsvector_to_array(x.list)) as w(word);

-- The search asks: which passages of this Brain hold this word in this list. The key starts with the Brain and
-- the word, and holds the rest, so the answer comes from the index alone.
alter table passage_word add constraint passage_word_key primary key (brain_id, word, weight, passage_id);
-- A changed or deleted passage finds its own words.
create index passage_word_passage on passage_word (passage_id);

-- ---------- kept by the database ----------
create function passage_words_added() returns trigger language plpgsql security definer
  set search_path = pg_catalog, public, pg_temp as $$
declare
  before text := coalesce(current_setting('hq.all_brains', true), '');
begin
  perform set_config('hq.all_brains', 'on', true);
  insert into public.passage_word (brain_id, passage_id, word, weight)
  select n.brain_id, n.id, w.word, x.weight
    from passage_words_new n
   cross join lateral (values (n.words, 1::real), (n.words_plain, 0.5::real)) as x(list, weight)
   cross join lateral unnest(tsvector_to_array(x.list)) as w(word);
  perform set_config('hq.all_brains', before, true);
  return null;
end $$;
create trigger passage_words_added after insert on passage
  referencing new table as passage_words_new
  for each statement execute function passage_words_added();

-- A trigger with a list of columns cannot see a statement's rows as a table, so a changed text is done row by
-- row. It fires only when the statement sets body and the word lists really changed: a new meaning or a new
-- level (record_level_changed) does not fire it.
create function passage_words_changed() returns trigger language plpgsql security definer
  set search_path = pg_catalog, public, pg_temp as $$
declare
  before text := coalesce(current_setting('hq.all_brains', true), '');
begin
  perform set_config('hq.all_brains', 'on', true);
  delete from public.passage_word where passage_id = new.id;
  insert into public.passage_word (brain_id, passage_id, word, weight)
  select new.brain_id, new.id, w.word, x.weight
    from (values (new.words, 1::real), (new.words_plain, 0.5::real)) as x(list, weight)
   cross join lateral unnest(tsvector_to_array(x.list)) as w(word);
  perform set_config('hq.all_brains', before, true);
  return null;
end $$;
create trigger passage_words_changed after update of body on passage
  for each row when (old.words is distinct from new.words or old.words_plain is distinct from new.words_plain)
  execute function passage_words_changed();

-- ---------- the seal ----------
alter table passage_word enable row level security;
alter table passage_word force row level security;
create policy passage_word_app on passage_word for all to hq_app
  using (brain_id = (select public.current_brain())) with check (brain_id = (select public.current_brain()));
create policy passage_word_maint on passage_word for select to hq_maint using (true);
create policy passage_word_maint_erase on passage_word for delete to hq_maint using (true);
do $$ begin
  execute format('create policy passage_word_owner on public.passage_word for all to %I using ((select public.all_brains())) with check ((select public.all_brains()))', current_user);
end $$;

-- Read only for the access service: the database writes the rows. The erase rights read and delete.
revoke all on passage_word from public;
grant select on passage_word to hq_app;
grant select, delete on passage_word to hq_maint;
revoke execute on function passage_words_added(), passage_words_changed() from public;
