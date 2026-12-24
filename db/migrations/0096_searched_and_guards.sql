set local hq.all_brains = 'on';
-- 0096 (engine, group 1's repairs, 24 Dec 2026): what the database itself refuses about a case, and one thing more it keeps.
-- 1. "searched": the words a researcher searched for.   2. A score fits the team's file.   3. What was written stays.
-- 4. A short name is seen by the customer it belongs to, and before a customer is named.
-- (No row of a sealed table changes here. The first line is there because the file names some.)

-- ---------- 1. what was searched for ----------
-- The pages a claim's search opened were kept already ("looked_at"). An unknown, and a thing that is not there, are only
-- worth as much as the search behind them, and with its words another person can repeat it. Any claim may carry them, and
-- none must. They can hold a person's name, so an erase reaches them: an erased claim has none.
alter table case_claim add column searched jsonb constraint case_claim_searched check (
  jsonb_typeof(searched) = 'array' and jsonb_array_length(searched) between 1 and 20
  and not jsonb_path_exists(searched, '$[*] ? (@.type() != "string" || !(@ like_regex "^.{1,200}$" flag "s") || !(@ like_regex "[^[:space:]]"))'));

-- An erased claim keeps its row and none of its words: 0093's rule, with the new column in it.
alter table case_claim drop constraint case_claim_whole;
alter table case_claim add constraint case_claim_whole check (
  case when erased_at is not null then
         text is null and value is null and quote is null and basis is null and looked_at is null and searched is null
         and source_address is null and source_title is null and about_person is not null
       when text is null then false
       when mark = 'guess' then basis is not null and quote is null and source_address is null
       when mark = 'unknown' then looked_at is not null and value is null and quote is null and source_address is null
       when absent then looked_at is not null and read_at is not null and quote is null and source_address is null
         and not jsonb_path_exists(looked_at, '$[*] ? (@.opened != "content")')     -- "could not look" is never "not there"
       when who like 'agent:%' or who like 'rule:%' then
         source_address is not null and source_title is not null and quote is not null and read_at is not null
       else true end);                                          -- a person's own answer: the person is the source

grant update (searched) on case_claim to hq_maint;

-- ---------- 2. a score fits the team's file ----------
-- 0093 added the points up. Now the database also looks at where they come from: every signal of the score's own version
-- stands in it once, in its part, with the points the file gives for what counted; every stop rule in it is an active one of
-- that version; the pass line is the file's; and the outcome says no more than the lines do. Unknown proves nothing and
-- leaves all its points open. "None" gives none and leaves none open. A half leaves the rest open only where the customer
-- can still be asked.
create or replace function case_score_adds_up() returns trigger language plpgsql
  set search_path = pg_catalog, public, pg_temp as $$
declare
  the_score uuid := case tg_table_name when 'case_score' then (to_jsonb(new) ->> 'id')::uuid else (to_jsonb(new) ->> 'score_id')::uuid end;
  z public.case_score;
  team jsonb;
  wrong text;
  holds boolean;
begin
  select * into z from public.case_score s where s.id = the_score;
  select v.file -> 'team' into team from public.team_version v where v.id = z.version_id;

  if z.id is null or (z.proven, z.possible) <> (select coalesce(sum(a.proven), 0), coalesce(sum(a.possible), 0)
                                                  from public.case_score_answer a where a.score_id = the_score) then
    raise exception 'a score is the sum of its signals' using errcode = '23514';
  end if;

  select coalesce(f.key, a.key) into wrong
    from (select part ->> 'key' as part, signal ->> 'key' as key, signal ? 'customer_question' as can_ask,
                 (signal #>> '{full,points}')::int as full_points, (signal #>> '{half,points}')::int as half_points
            from jsonb_array_elements(team -> 'score') part, jsonb_array_elements(part -> 'signals') signal) f
    full join (select x.*, exists (select from public.case_score_claim sc join public.case_claim c on c.id = sc.claim_id
                                    where sc.score_id = x.score_id and sc.kind = x.kind and sc.key = x.key and c.who ~ '^(ours|theirs):') as by_person
                 from public.case_score_answer x where x.score_id = the_score and x.kind = 'signal') a on a.key = f.key
   where (a.part, a.proven) is distinct from (f.part, case a.answer when 'full' then f.full_points when 'half' then f.half_points else 0 end)
      -- Where only the customer knows the rest, an agent's half leaves it open. Scores from before that rule may be read back.
      or a.possible is distinct from (case when a.answer = 'none' then 0
                                           when a.answer = 'unknown' then f.full_points
                                           when a.answer = 'half' and f.can_ask and not a.by_person
                                                and not (public.customer_read_back() and a.possible = a.proven) then f.full_points
                                           else a.proven end)
   limit 1;
  if wrong is not null then
    raise exception 'the score''s signal "%" is not as the team''s file has it', wrong using errcode = '23514';
  end if;

  -- A case that is read back may have changed its mode since, so there only what stands in the score is looked at.
  select coalesce(f.key, a.key) into wrong
    from (select r ->> 'key' as key, r -> 'modes' as modes from jsonb_array_elements(team -> 'stop_rules') r where (r ->> 'active')::boolean) f
    full join (select * from public.case_score_answer x where x.score_id = the_score and x.kind = 'rule') a on a.key = f.key
   where f.key is null
      or (a.key is null and not public.customer_read_back() and f.modes ? (select c.mode from public.customer_case c where c.id = z.case_id))
   limit 1;
  if wrong is not null then
    raise exception 'the score''s stop rule "%" is not as the team''s file has it', wrong using errcode = '23514';
  end if;

  holds := exists (select from public.case_score_answer a where a.score_id = the_score and a.kind = 'rule' and a.answer = 'yes');
  if z.line is distinct from (team #>> '{limits,line}')::int
     or not (case z.outcome when 'passed' then z.proven >= z.line and not holds
                            when 'under_line' then z.proven < z.line and not holds
                            when 'stopped' then holds
                            else true end) then
    raise exception 'the score''s line or outcome is not what its answers and the team''s file say' using errcode = '23514';
  end if;
  return null;
end $$;

-- ---------- 3. what was written stays ----------
-- A score is finished when its transaction ends. After that nothing is added under it: no signal, no rule, no claim.
create function case_score_is_open() returns trigger language plpgsql
  set search_path = pg_catalog, public, pg_temp as $$
declare
  written_by xid8;
begin
  -- A row names its transaction by the lower half of the number only. The upper half is that of the one running now.
  select (((pg_current_xact_id()::text::bigint >> 32) << 32) + z.xmin::text::bigint)::text::xid8 into written_by
    from public.case_score z where z.id = new.score_id;
  if written_by is not null and pg_xact_status(written_by) is distinct from 'in progress' then
    raise exception 'a finished score takes no new lines' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger b_open before insert on case_score_answer for each row execute function case_score_is_open();
create trigger b_open before insert on case_score_claim for each row execute function case_score_is_open();

-- A state ends when the next one begins, and case_state_from_file() (0093) writes that end. Nobody else sets, moves or
-- takes back an end: an update that comes from no trigger is refused.
create function case_state_end_stays() returns trigger language plpgsql
  set search_path = pg_catalog, public, pg_temp as $$
begin
  if new.until is distinct from old.until and (old.until is not null or pg_trigger_depth() < 2) then
    raise exception 'a state ends when the next one begins' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger b_end before update of until on case_state for each row execute function case_state_end_stays();

revoke execute on function case_score_is_open(), case_state_end_stays() from public;

-- ---------- 4. short names ----------
-- The door before a customer is named stays, for our own work only. Once one is named, its own rows are all there is.
drop policy customer_short_name_find on customer_short_name;
create policy customer_short_name_find on customer_short_name for select to hq_app
  using (coalesce(current_setting('hq.session', true), '') = '' and (select public.current_customer()) is null);
