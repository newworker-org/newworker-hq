set local hq.all_brains = 'on';
-- 0069 (plan 1, task R4.1; contract list 3, line 2, approved by Muhammed on 10 Dec 2026, 10:07 PM): nothing unchecked
-- reaches a card, a report or a deck.
--
-- A worker's fact read from a page (origin 'worker', with its passage) is "denetlenmedi" while its trust is 'draft'
-- and the second reader (the Checker) has given no verdict. That state is already on the row since 0006: trust 'draft'
-- and check_verdict empty, then 'checked' with the verdict 'holds', or 'rejected' with the verdict 'broken'. The
-- verdict is kept on the fact. So no column is added here: only the guard that the state is obeyed.
--
--   claim_shown_ok   whether one fact of a Brain may be shown: it is seen by the writer, of that Brain, and not a
--                    worker's page fact still unchecked. A fact the writer cannot see is never shown.
--   report_claim     a link of a report to an unchecked fact is refused (23514). A fact the writer cannot see is
--                    left to the link's own key to the fact (same Brain), which refuses it with its own error. A drop's report (scope 'batch', the
--                    upload review) is left as it is: it lists what came in with a file, checked or not.
--   output_claim     a deck's link to an unchecked fact is refused (23514).
--   brain.card       a card that adds an unchecked fact to a field's facts (a group's field or the voice) is refused
--                    (23514). Only a fact the new card adds is read: a card written before this file keeps what it had.
--
-- A person's own fact (origin 'hand'), a meeting's and an import's are not the second reader's to check: they pass.
-- The triggers ask the claim table in their own words, not through claim_shown_ok: a SQL function called from a
-- trigger keeps its first plan for the rest of the transaction, row rules of the first role included.
-- No row changes here; the runner asks the line all the same, because the file names sealed tables.

create function claim_shown_ok(of_brain uuid, of_claim uuid) returns boolean language sql stable
  set search_path = pg_catalog, public, pg_temp as $$
  select exists (
    select from public.claim c
     where c.brain_id = of_brain and c.id = of_claim
       and not (c.origin = 'worker' and c.passage_id is not null and c.trust = 'draft'))
$$;
grant execute on function claim_shown_ok(uuid, uuid) to hq_app;

-- ---------- reports ----------
create function report_claim_checked() returns trigger language plpgsql
  set search_path = pg_catalog, public, pg_temp as $$
begin
  if exists (select from public.report r where r.id = new.report_id and r.scope = 'batch') then
    return new;
  end if;
  if exists (select from public.claim c
              where c.brain_id = new.brain_id and c.id = new.claim_id
                and c.origin = 'worker' and c.passage_id is not null and c.trust = 'draft') then
    raise exception 'report %: fact % is not checked yet (denetlenmedi), so no report may link it', new.report_id, new.claim_id
      using errcode = '23514';
  end if;
  return new;
end $$;
create trigger report_claim_checked before insert or update of claim_id, brain_id on report_claim
  for each row execute function report_claim_checked();

-- ---------- decks ----------
create function output_claim_checked() returns trigger language plpgsql
  set search_path = pg_catalog, public, pg_temp as $$
begin
  if exists (select from public.claim c
              where c.brain_id = new.brain_id and c.id = new.claim_id
                and c.origin = 'worker' and c.passage_id is not null and c.trust = 'draft') then
    raise exception 'output %: fact % is not checked yet (denetlenmedi), so no deck may link it', new.output_id, new.claim_id
      using errcode = '23514';
  end if;
  return new;
end $$;
create trigger output_claim_checked before insert or update of claim_id, brain_id on output_claim
  for each row execute function output_claim_checked();

-- ---------- the company card ----------
-- The fact ids of a card: every group's fields' "claims", and the voice's. Text, as the card holds them.
create function card_fact_ids(card jsonb) returns setof text language sql immutable
  set search_path = pg_catalog, public, pg_temp as $$
  select x from jsonb_array_elements(case when jsonb_typeof(card -> 'groups') = 'array' then card -> 'groups' else '[]' end) g,
                jsonb_array_elements(case when jsonb_typeof(g -> 'fields') = 'array' then g -> 'fields' else '[]' end) f,
                jsonb_array_elements_text(case when jsonb_typeof(f -> 'claims') = 'array' then f -> 'claims' else '[]' end) x
  union all
  select x from jsonb_array_elements_text(
    case when jsonb_typeof(card -> 'voice' -> 'claims') = 'array' then card -> 'voice' -> 'claims' else '[]' end) x
$$;
grant execute on function card_fact_ids(jsonb) to hq_app;

create function card_facts_checked() returns trigger language plpgsql
  set search_path = pg_catalog, public, pg_temp as $$
declare
  bad int;
begin
  if new.card is null or new.card is not distinct from old.card then
    return new;
  end if;
  select count(*) into bad
    from (select public.card_fact_ids(new.card) as id
          except
          select public.card_fact_ids(coalesce(old.card, '{}'::jsonb))) added
   where case when added.id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
              then not exists (select from public.claim c
                                where c.brain_id = new.id and c.id = added.id::uuid
                                  and not (c.origin = 'worker' and c.passage_id is not null and c.trust = 'draft'))
              else true end;
  if bad > 0 then
    raise exception 'brain %: the card adds % fact(s) not checked yet (denetlenmedi), or not of this Brain', new.id, bad
      using errcode = '23514';
  end if;
  return new;
end $$;
create trigger card_facts_checked before update of card on brain
  for each row execute function card_facts_checked();
