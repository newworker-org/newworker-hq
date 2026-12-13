set local hq.all_brains = 'on';
-- 0083 (task F5.7; ledger P26, "Beyne sor" for a prospect; the coordinator's go of 13 Dec 2026): a prospect asks their
-- Brain one question through a share link, capped per link, and reads the answer.
--
-- 1. Caps per Brain. brain.guest_questions (0 to 1000, 20 by default) and brain.guest_usd (0 to 100 dollars, 2 by
--    default): each link of the Brain may ask that many questions and spend that much. brain.guest_month_usd (0 to
--    1000 dollars, 10 by default): the most all guest answers of the Brain may spend in one calendar month (UTC), with
--    or without a package (the lead's ceiling, waiting on the coordinator). A founder sets them
--    (PUT brains/:slug/guest-caps); the access service may update the three columns and no other new one.
-- 2. The question's link. answer.link_id names the share link a guest asked through (same Brain, by key). Only
--    share_ask() below writes it (a trigger refuses any other writer, and a change after), so the access service reads
--    it and never makes a guest's question up. An answer with a link has no conversation and no asker.
-- 3. share_claims_of(link): the facts a link's guest reads, in one place. The ids its own frozen room edition cites,
--    kept only while the fact is one claim_share lets through (its Brain, level 2 or lower, live, checked or
--    confirmed, for the room, in a section the link shows that is not ours only and whose floor is 2 or lower) and
--    while the link is open. It runs with the caller's rights: as hq_app it reads only the Brain the access service
--    named, so the Answerer narrows a guest's answer with it (data/answer.ts, data/passages.ts). share_claims() now
--    calls it for the request's own link; claim_share keeps its own conditions, so what a guest reads of claim does not
--    change.
-- 4. share_guest_spend(brain, link, since): what guest questions spent or hold, written once. For each answer asked
--    through a link (one link, or every link of the Brain since a moment), its task's spending when the task has
--    ended (done, failed, stopped), else the most it may still take: its budget, or what it spent and holds when that
--    is more. share_link_spend(link) is it for one link. Read by share_ask() only (the access service may not run
--    them).
-- 5. share_ask(question, budget, month): the guest's one write. It locks its own link row, so two questions at once
--    are counted one after the other and cannot pass a cap together, and then the Brain's Ask lock
--    (pg_advisory_xact_lock on hashtext('ask:' || brain id)), so two links of one Brain are counted one after the
--    other too. It refuses: the link does not allow answers (answers_off), the link has asked its questions or its
--    money would not cover more (link_cap), the Brain's guest questions spent or hold brain.guest_month_usd this
--    calendar month, UTC (brain_cap), or the Brain's Ask reserve for the month is spent under the package in force
--    (brain_cap). The house's month and the open run are the access service's own check before (askRefusal, as for
--    any question). The budget is held above 0, to what is left of the link's money and to what is left of the
--    Brain's guest month. Then it
--    writes the Answerer's task and the answer row as queueAnswer does (worker answerer, kind ask, input
--    { answer_id, asked_by: null, asked_as: { level 2, sections: the link's shown sections, link } }), with the link.
-- 6. share_answer(id): the answer of a question this link asked, and nothing of another link's: its state (pending,
--    done, failed), and when done its Known sentences. A sentence is given only when it names at least one fact and
--    every fact it names is one the link reads today (share_claims_of): a sentence that rests on passage text alone,
--    or on a fact retired or no longer shared since, is left out, and `found` and `sources` are counted from what is
--    left. No passage, no quote, no cost, no thinking.
--
-- Rights: the guest account may run share_ask and share_answer (two more share functions); it gets no right on answer
-- or task. hq_app may run share_claims_of. No row of a sealed table changes (the first line is
-- there because the file names sealed tables).

-- 1. caps per Brain
alter table brain add column guest_questions int not null default 20
  constraint brain_guest_questions check (guest_questions between 0 and 1000);
alter table brain add column guest_usd numeric(8, 2) not null default 2.00
  constraint brain_guest_usd check (guest_usd >= 0 and guest_usd <= 100);
alter table brain add column guest_month_usd numeric(8, 2) not null default 10.00
  constraint brain_guest_month_usd check (guest_month_usd >= 0 and guest_month_usd <= 1000);
grant update (guest_questions, guest_usd, guest_month_usd) on brain to hq_app;

-- 2. the question's link
alter table share_link add constraint share_link_brain_id_key unique (brain_id, id);
alter table answer add column link_id uuid;
alter table answer add constraint answer_link_same_brain foreign key (brain_id, link_id)
  references share_link (brain_id, id) on delete set null (link_id);
create index answer_link on answer (link_id, created_at) where link_id is not null;

create function answer_link_rule() returns trigger language plpgsql
  set search_path = pg_catalog, public, pg_temp as $$
begin
  if (tg_op = 'INSERT' and new.link_id is not null)
     or (tg_op = 'UPDATE' and new.link_id is distinct from old.link_id) then
    if current_user <> (select pg_get_userbyid(c.relowner) from pg_class c where c.oid = 'public.answer'::regclass) then
      raise exception 'only share_ask() names the link of a question' using errcode = '42501';
    end if;
  end if;
  return new;
end $$;
create trigger answer_link_rule before insert or update of link_id on answer
  for each row execute function answer_link_rule();

-- 3. the facts a link's guest reads
create function share_claims_of(link uuid) returns setof uuid language sql stable
  set search_path = pg_catalog, public, pg_temp as $$
  select rc.claim_id
    from public.share_link l
    join public.brain b on b.id = l.brain_id
    join public.report r on r.brain_id = l.brain_id and r.id = l.report_id
    join public.report_claim rc on rc.brain_id = r.brain_id and rc.report_id = r.id
    join public.claim c on c.brain_id = rc.brain_id and c.id = rc.claim_id
   where l.id = link and l.code_sha256 is not null and l.locked_at is null and l.revoked_at is null
     and l.expires_at > clock_timestamp() and b.life in ('active', 'paused')
     and r.room and r.frozen and r.sensitivity <= 2 and rc.used
     and c.sensitivity <= 2 and c.state = 'live' and c.seen_by = 'room' and c.trust in ('checked', 'confirmed')
     and c.section_code in (select s.code from public.section s
                             where s.brain_kind = b.kind and s.code = any (l.sections)
                               and not s.us_only and s.sensitivity_floor <= 2)
$$;

create or replace function share_claims() returns setof uuid language plpgsql volatile security definer
  set search_path = pg_catalog, public, pg_temp as $$
declare
  before  text := coalesce(current_setting('hq.all_brains', true), '');
  link    uuid := public.share_link_id();
begin
  if link is null then return; end if;
  perform set_config('hq.all_brains', 'on', true);
  return query select public.share_claims_of(link);
  perform set_config('hq.all_brains', before, true);
end $$;

-- 4. what guest questions spent or hold: one link (of_link), or every link of a Brain since a moment
create function share_guest_spend(of_brain uuid, of_link uuid, since timestamptz) returns numeric language sql stable
  set search_path = pg_catalog, public, pg_temp as $$
  select coalesce(sum(case when t.state in ('done', 'failed', 'stopped') then x.spent
                           else greatest(t.budget_usd, x.spent + t.held_usd) end), 0)
    from public.answer a
    join public.task t on t.id = a.task_id and t.brain_id = a.brain_id
   cross join lateral (select greatest(t.spent_usd, coalesce((select sum(s.cost_usd) from public.run_step s
                                                              where s.task_id = t.id), 0)) as spent) x
   where a.link_id is not null
     and (of_link is null or a.link_id = of_link)
     and (of_brain is null or a.brain_id = of_brain)
     and (since is null or a.created_at >= since)
$$;

create function share_link_spend(link uuid) returns numeric language sql stable
  set search_path = pg_catalog, public, pg_temp as $$
  select public.share_guest_spend(null, link, null)
$$;

-- 5. the guest's one write
create function share_ask(of_question text, of_budget numeric, month_from timestamptz, month_to timestamptz,
                          month_today date) returns jsonb language plpgsql volatile security definer
  set search_path = pg_catalog, public, pg_temp as $$
declare
  before    text := coalesce(current_setting('hq.all_brains', true), '');
  v_link    uuid := public.share_link_id();
  v_row     public.share_link%rowtype;
  v_brain   public.brain%rowtype;
  v_text    text := btrim(coalesce(of_question, ''));
  v_asked   int;
  v_room    numeric;
  v_left    numeric;
  v_month   numeric;
  v_shown   text[];
  v_task    uuid;
  v_answer  uuid := gen_random_uuid();
begin
  if v_link is null then return jsonb_build_object('refused', 'none'); end if;
  if char_length(v_text) < 1 or char_length(v_text) > 500 then
    raise exception 'a question is 1 to 500 characters' using errcode = '22023';
  end if;
  if of_budget is null or of_budget <= 0 or month_from is null or month_to is null or month_today is null then
    raise exception 'a question needs a budget above 0 and the Brain''s month' using errcode = '22023';
  end if;
  perform set_config('hq.all_brains', 'on', true);
  -- One question at a time per link: the next waits here until this one commits, then counts it.
  select l.* into v_row from public.share_link l where l.id = v_link for update;
  -- The link may have closed while this one waited.
  if public.share_link_id() is distinct from v_link then
    perform set_config('hq.all_brains', before, true);
    return jsonb_build_object('refused', 'none');
  end if;
  if not v_row.allow_answers then
    perform set_config('hq.all_brains', before, true);
    return jsonb_build_object('refused', 'answers_off');
  end if;
  -- Then the Brain's Ask lock: questions through two links of one Brain are counted one after the other as well, so
  -- together they cannot pass the Brain's guest month or its Ask reserve.
  perform pg_advisory_xact_lock(hashtext('ask:' || v_row.brain_id::text));
  select b.* into v_brain from public.brain b where b.id = v_row.brain_id;
  select count(*) into v_asked from public.answer a where a.brain_id = v_row.brain_id and a.link_id = v_link;
  v_room := v_brain.guest_usd - public.share_link_spend(v_link);
  if v_asked >= v_brain.guest_questions or v_room <= 0 then
    perform set_config('hq.all_brains', before, true);
    return jsonb_build_object('refused', 'link_cap');
  end if;
  -- The Brain's guest month (calendar month, UTC): every link's questions asked since its first day, with or without
  -- a package.
  v_month := v_brain.guest_month_usd - public.share_guest_spend(v_row.brain_id, null,
               date_trunc('month', clock_timestamp() at time zone 'UTC') at time zone 'UTC');
  if v_month <= 0 then
    perform set_config('hq.all_brains', before, true);
    return jsonb_build_object('refused', 'brain_cap');
  end if;
  -- The Brain's Ask reserve this month under its package in force, counted as data/money.ts askReserveLeft counts it.
  select greatest(0, p.ask_reserve_usd
           - (select coalesce(sum(s.cost_usd), 0) from public.run_step s
               where s.brain_id = p.brain_id and s.worker = 'answerer' and s.at >= month_from and s.at < month_to)
           - (select coalesce(sum(greatest(t.held_usd - coalesce(
                       (select sum(coalesce(a.detail->>'kept_usd', a.detail->>'held_usd')::numeric)
                          from public.audit a
                         where a.action = 'task.unrecorded' and a.object = 'task:' || t.id::text
                           and not (a.at >= month_from and a.at < month_to)), 0), 0)), 0)
                from public.task t where t.brain_id = p.brain_id and t.worker = 'answerer' and t.held_usd > 0)
           - (select coalesce(sum(t.budget_usd), 0) from public.task t
               where t.brain_id = p.brain_id and t.worker = 'answerer' and t.held_usd = 0
                 and t.state in ('queued', 'running', 'waiting')))
    into v_left
    from public.package p
   where p.brain_id = v_row.brain_id and p.starts_on <= month_today and (p.ends_on is null or p.ends_on > month_today)
   order by p.starts_on desc
   limit 1;
  if found and v_left <= 0 then
    perform set_config('hq.all_brains', before, true);
    return jsonb_build_object('refused', 'brain_cap');
  end if;
  v_shown := array(select s.code from public.section s
                    where s.brain_kind = v_brain.kind and s.code = any (v_row.sections)
                      and not s.us_only and s.sensitivity_floor <= 2
                    order by s.pos, s.code);
  insert into public.task (brain_id, worker, kind, trigger, input, budget_usd, state, asked_by)
  values (v_row.brain_id, 'answerer', 'ask', 'hand',
          jsonb_build_object('answer_id', v_answer, 'asked_by', null,
                             'asked_as', jsonb_build_object('level', 2, 'sections', to_jsonb(v_shown), 'link', v_link)),
          least(of_budget, v_room, v_month), 'queued', null)
  returning id into v_task;
  insert into public.answer (id, brain_id, task_id, question, asked_by, known, found, ms_total, sensitivity,
                             asked_as_level, asked_as_sections, link_id)
  values (v_answer, v_row.brain_id, v_task, v_text, null, '[]'::jsonb, false, null, 2, 2, v_shown, v_link);
  perform set_config('hq.all_brains', before, true);
  return jsonb_build_object('answer', v_answer, 'task', v_task);
end $$;

-- 6. the answer of one of this link's questions
create function share_answer(of_id uuid) returns jsonb language plpgsql volatile security definer
  set search_path = pg_catalog, public, pg_temp as $$
declare
  before   text := coalesce(current_setting('hq.all_brains', true), '');
  v_link   uuid := public.share_link_id();
  v_row    record;
  v_shown  text[];
  v_state  text;
  v_known  jsonb;
  v_sources jsonb;
  v_out    jsonb;
begin
  if v_link is null or of_id is null then return null; end if;
  perform set_config('hq.all_brains', 'on', true);
  select a.id, a.brain_id, a.known, a.found, a.ms_total, t.state into v_row
    from public.answer a join public.task t on t.id = a.task_id and t.brain_id = a.brain_id
   where a.id = of_id and a.link_id = v_link;
  if not found then
    perform set_config('hq.all_brains', before, true);
    return null;
  end if;
  v_shown := array(select x::text from public.share_claims_of(v_link) x);
  v_state := case when v_row.state = 'done' and v_row.ms_total is not null then 'done'
                  when v_row.state in ('done', 'failed', 'stopped') then 'failed'
                  else 'pending' end;
  -- A Known sentence is given only when it names at least one fact and every fact it names is one this link reads
  -- today: a sentence that rests on passage text alone, or on a fact retired or no longer shared, is left out.
  if v_state = 'done' and jsonb_typeof(v_row.known) = 'array' then
    with ks as (
      select k.n,
             k.v ->> 'sentence' as sentence,
             array(select f.id from jsonb_array_elements_text(
                                      case when jsonb_typeof(k.v -> 'facts') = 'array' then k.v -> 'facts'
                                           else '[]'::jsonb end) f (id)) as facts
        from jsonb_array_elements(v_row.known) with ordinality k (v, n)
       where jsonb_typeof(k.v) = 'object'
    ), kept as (
      select row_number() over (order by ks.n) - 1 as n, ks.sentence, ks.facts
        from ks
       where ks.sentence is not null and cardinality(ks.facts) > 0 and ks.facts <@ v_shown
    )
    select coalesce(jsonb_agg(jsonb_build_object(
                      'n', kept.n,
                      'sentence', kept.sentence,
                      'facts', (select jsonb_agg(distinct f) from unnest(kept.facts) f))
                    order by kept.n), '[]'::jsonb),
           coalesce((select jsonb_agg(distinct f) from kept, unnest(kept.facts) f), '[]'::jsonb)
      into v_known, v_sources
      from kept;
  else
    v_known := '[]'::jsonb;
    v_sources := '[]'::jsonb;
  end if;
  v_out := jsonb_build_object(
    'id', v_row.id,
    'state', v_state,
    'found', case when v_state = 'done' then jsonb_array_length(v_known) > 0 end,
    'known', v_known,
    'sources', v_sources);
  perform set_config('hq.all_brains', before, true);
  return v_out;
end $$;

revoke execute on function share_claims_of(uuid), share_guest_spend(uuid, uuid, timestamptz), share_link_spend(uuid),
  share_ask(text, numeric, timestamptz, timestamptz, date), share_answer(uuid) from public;
grant execute on function share_claims_of(uuid) to hq_app;
grant execute on function share_ask(text, numeric, timestamptz, timestamptz, date), share_answer(uuid) to hq_share;
