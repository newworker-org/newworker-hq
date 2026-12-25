set local hq.all_brains = 'on';
-- 0103 (engine, group 2, 25 Dec 2026): a stop rule may only warn (docs/contracts/customer-files.md, "The score").
-- A rule's word for a mode is "ask", "stop" or, from now on, "warn": its yes stands on the page of the case and holds nothing
-- back. 0096 said that no case passes while any rule holds. That stays for the first two words.
-- (No row of a sealed table changes here. The first line is there because the file names some.)

-- 0096's function, with another "holds".
create or replace function case_score_adds_up() returns trigger language plpgsql
  set search_path = pg_catalog, public, pg_temp as $$
declare
  the_score uuid := case tg_table_name when 'case_score' then (to_jsonb(new) ->> 'id')::uuid else (to_jsonb(new) ->> 'score_id')::uuid end;
  z public.case_score;
  team jsonb;
  wrong text;
  holds boolean;
  unsure boolean;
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

  -- A yes to a rule that only warns in the case's mode holds nothing. A case that is read back may have had another mode when
  -- it was scored: a rule that warns in one of its modes proves nothing there, either way.
  select coalesce(bool_or(r #>> array['modes', c.mode] is distinct from 'warn'), false),
         coalesce(bool_or(jsonb_path_exists(r, '$.modes.* ? (@ == "warn")')), false) and public.customer_read_back()
    into holds, unsure
    from public.case_score_answer a
    join public.customer_case c on c.id = z.case_id
    join jsonb_array_elements(team -> 'stop_rules') r on r ->> 'key' = a.key
   where a.score_id = the_score and a.kind = 'rule' and a.answer = 'yes';
  if z.line is distinct from (team #>> '{limits,line}')::int
     or not (case z.outcome when 'passed' then z.proven >= z.line and (unsure or not holds)
                            when 'under_line' then z.proven < z.line and (unsure or not holds)
                            when 'stopped' then unsure or holds
                            else true end) then
    raise exception 'the score''s line or outcome is not what its answers and the team''s file say' using errcode = '23514';
  end if;
  return null;
end $$;
