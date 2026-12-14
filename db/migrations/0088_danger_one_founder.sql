set local hq.all_brains = 'on';
-- 0088 (fixes line, 14 Dec 2026; esad's ruling of 14 Dec 18:02 UTC: "skip the second founder thing ... jsut ask for
-- typing something and approval on whats gonna hapen clearly ... our brain needs emptying aswell, remove second founder
-- things we wont build that"): the danger acts need the typed name and nothing more.
--
-- 1. danger_request_guard (0041): Boşalt may be asked on our own Brain. Kalıcı sil still may not: our own Brain is never
--    deleted.
-- 2. danger_clear (0067): Boşalt and Yeniden kur run on our own Brain, and on a customer's Brain without a second
--    founder's confirm. Every other check stays: a copy first, the Brain active or paused, the request not cancelled
--    and not run.
--
-- The confirm columns of danger_request stay, so old rows keep their meaning. No row changes.

create or replace function danger_request_guard() returns trigger language plpgsql security definer
  set search_path = pg_catalog, public, pg_temp as $$
begin
  if tg_op = 'UPDATE' then
    if new.brain_id is distinct from old.brain_id or new.action is distinct from old.action
       or new.asked_by is distinct from old.asked_by or new.counts is distinct from old.counts
       or new.created_at is distinct from old.created_at then
      raise exception 'a danger request keeps its Brain, action, asker, numbers and time' using errcode = '23514';
    end if;
    if old.confirmed_by is not null and (new.confirmed_by, new.confirmed_at) is distinct from (old.confirmed_by, old.confirmed_at) then
      raise exception 'danger request % is confirmed already', old.id using errcode = '23514';
    end if;
    if old.cancelled_by is not null and (new.cancelled_by, new.cancelled_at) is distinct from (old.cancelled_by, old.cancelled_at) then
      raise exception 'danger request % is cancelled already', old.id using errcode = '23514';
    end if;
    if old.snapshot_key is not null and new.snapshot_key is distinct from old.snapshot_key then
      raise exception 'danger request % names its copy already', old.id using errcode = '23514';
    end if;
  else
    if new.action = 'erase' and exists (select from public.brain b where b.id = new.brain_id and b.kind = 'own') then
      raise exception 'our own Brain is never deleted' using errcode = '23514';
    end if;
  end if;
  -- Only the person who acts now is checked: an asker switched off later does not lock the request, so another
  -- founder can still confirm or cancel it. The time of a confirm or a cancel is the database's.
  if exists (select from unnest(array[
                case when tg_op = 'INSERT' then new.asked_by end,
                case when new.confirmed_by is distinct from (case when tg_op = 'UPDATE' then old.confirmed_by end) then new.confirmed_by end,
                case when new.cancelled_by is distinct from (case when tg_op = 'UPDATE' then old.cancelled_by end) then new.cancelled_by end
              ]) as w(p)
              where w.p is not null
                and not exists (select from public.person x where x.id = w.p and x.role = 'founder' and x.disabled_at is null)) then
    raise exception 'only a founder asks, confirms or cancels a danger request' using errcode = '23514';
  end if;
  if new.confirmed_by is not null and (tg_op = 'INSERT' or old.confirmed_by is null) then
    new.confirmed_at := clock_timestamp();
  end if;
  if new.cancelled_by is not null and (tg_op = 'INSERT' or old.cancelled_by is null) then
    new.cancelled_at := clock_timestamp();
  end if;
  return new;
end $$;

create or replace function danger_clear(request_id uuid)
  returns table (records bigint, facts bigint, things bigint, links bigint, kept_files bigint, file_keys text[])
  language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
declare
  before   text := coalesce(current_setting('hq.all_brains', true), '');
  named    text := coalesce(current_setting('hq.brain', true), '');
  req      public.danger_request%rowtype;
  b        public.brain%rowtype;
  n_rec    bigint := 0;
  n_fact   bigint := 0;
  n_thing  bigint := 0;
  n_link   bigint := 0;
  keys     text[] := '{}';
begin
  if coalesce(current_setting('hq.session', true), '') <> '' then
    raise exception 'danger_clear: a customer''s session clears nothing' using errcode = '42501';
  end if;
  perform set_config('hq.all_brains', 'on', true);
  select * into req from public.danger_request d where d.id = request_id;
  if not found or named = '' or req.brain_id::text <> named then
    raise exception 'danger_clear: no such request in the Brain named' using errcode = '23514';
  end if;
  select * into b from public.brain where id = req.brain_id for update;
  -- Read again under the Brain's lock: a cancel or a second run waits for it.
  select * into req from public.danger_request d where d.id = request_id for update;
  if req.action not in ('flush', 'rebuild') then
    raise exception 'danger_clear: the request is not Boşalt or Yeniden kur' using errcode = '23514';
  end if;
  if req.cancelled_by is not null then
    raise exception 'danger_clear: the request was cancelled' using errcode = '23514';
  end if;
  if req.snapshot_key is null
     or not exists (select from public.brain_copy c where c.brain_id = req.brain_id and c.key = req.snapshot_key) then
    raise exception 'danger_clear: no copy was made first' using errcode = '23514';
  end if;
  if b.life not in ('active', 'paused') then
    raise exception 'danger_clear: the Brain is not active or paused' using errcode = '23514';
  end if;
  if exists (select from public.danger_act a where a.brain_id = req.brain_id and a.action = req.action
               and a.at >= req.created_at) then
    raise exception 'danger_clear: the request has run already' using errcode = '23514';
  end if;
  perform set_config('hq.danger_clear', req.brain_id::text, true);

  select count(*) filter (where c.kind <> 'relation'), count(*) filter (where c.kind = 'relation')
    into n_fact, n_link from public.claim c where c.brain_id = req.brain_id;

  -- What hangs on a fact, then the facts. Both acts.
  -- The cards that go: those of a fact, and on Boşalt every card but money. A job waiting on one of
  -- them for a person is stopped (stop_reason 'brain'), and a gold case made from one goes, so no
  -- link to a removed card is left.
  update public.task t set state = 'stopped', stop_reason = 'brain',
         wait_reason = null, wait_since = null, wait_until = null, wait_item = null
   where t.brain_id = req.brain_id and t.state = 'person' and t.wait_item in (
         select q.id from public.queue_item q where q.brain_id = req.brain_id
            and (q.claim_id is not null or (req.action = 'flush' and q.kind not in ('spend', 'allowance'))));
  delete from public.gold_case g where g.brain_id = req.brain_id
     and (req.action = 'flush' or g.claim_id is not null
          or g.queue_item_id in (select q.id from public.queue_item q where q.brain_id = req.brain_id
                                    and q.claim_id is not null));
  delete from public.mark_undo u where u.brain_id = req.brain_id
     and (req.action = 'flush' or exists (select from public.mark m where m.brain_id = u.brain_id and m.id = u.mark_id
                                                and m.claim_id is not null));
  delete from public.mark where brain_id = req.brain_id and (req.action = 'flush' or claim_id is not null);
  delete from public.answer_fact where brain_id = req.brain_id;
  delete from public.output_claim where brain_id = req.brain_id;
  delete from public.report_claim where brain_id = req.brain_id;
  delete from public.change_set_line where brain_id = req.brain_id;
  delete from public.claim_act_undo where brain_id = req.brain_id;
  delete from public.claim_act where brain_id = req.brain_id;
  delete from public.claim_tie where brain_id = req.brain_id;
  delete from public.section_summary where brain_id = req.brain_id;
  delete from public.queue_item where brain_id = req.brain_id
     and (claim_id is not null or (req.action = 'flush' and kind not in ('spend', 'allowance')));
  delete from public.claim where brain_id = req.brain_id;

  if req.action = 'flush' then
    select count(*) into n_thing from public.thing t where t.brain_id = req.brain_id;
    select count(*) into n_rec from public.record r where r.brain_id = req.brain_id;
    select coalesce(array_agg(distinct k), '{}') into keys from (
      select r.storage_key as k from public.record r where r.brain_id = req.brain_id
      union all select r.text_key from public.record r where r.brain_id = req.brain_id
      union all select p.text_key from public.record_part p where p.brain_id = req.brain_id
      union all select u.storage_key from public.upload u where u.brain_id = req.brain_id
      union all select o.storage_key from public.output o where o.brain_id = req.brain_id) x
     where k is not null;
    -- Ask, marks and tests' marks, outputs, then things, then files.
    delete from public.exam_mark where brain_id = req.brain_id;
    delete from public.ask_back_choice where brain_id = req.brain_id;
    delete from public.answer where brain_id = req.brain_id;
    delete from public.conversation where brain_id = req.brain_id;
    delete from public.grade where brain_id = req.brain_id;
    delete from public.output where brain_id = req.brain_id;
    delete from public.group_hint where brain_id = req.brain_id;
    delete from public.thing_match where brain_id = req.brain_id;
    update public.brain_type set examples = '{}' where brain_id = req.brain_id and cardinality(examples) > 0;
    delete from public.thing where brain_id = req.brain_id;
    delete from public.change_set where brain_id = req.brain_id;
    delete from public.clash_group where brain_id = req.brain_id;
    delete from public.passage_word where brain_id = req.brain_id;
    delete from public.passage where brain_id = req.brain_id;
    delete from public.record_seen where brain_id = req.brain_id;
    delete from public.upload_part where brain_id = req.brain_id;
    delete from public.upload where brain_id = req.brain_id;
    delete from public.record_part where brain_id = req.brain_id;
    delete from public.record where brain_id = req.brain_id;
    delete from public.batch where brain_id = req.brain_id;
  end if;

  insert into public.danger_act (brain_id, action, done_by, confirmed_by, counts)
    values (req.brain_id, req.action, req.asked_by, req.confirmed_by,
            jsonb_build_object('records', n_rec, 'facts', n_fact, 'things', n_thing, 'links', n_link,
                               'kept_files', cardinality(keys)));
  perform set_config('hq.danger_clear', '', true);
  perform set_config('hq.all_brains', before, true);
  return query select n_rec, n_fact, n_thing, n_link, cardinality(keys)::bigint, keys;
end $$;
