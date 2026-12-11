set local hq.all_brains = 'on';
-- 0067 (plan 6, task S4.2; Muhammed's yes on 11 Dec 2026, "a guarded database door"): Boşalt and Yeniden kur.
--
-- The access service may delete no knowledge row, and its login may never step into hq_maint (checkLogin). Boşalt
-- and Yeniden kur must delete facts. So one door does it, in the database, with every check inside:
--
--   danger_clear(request_id)   runs as the owner of the tables. Only hq_app may call it. It refuses (23514), under the
--                              lock of the Brain's row, unless all of these hold:
--                              - no customer's session is named (the wall of 0052);
--                              - the request is the Brain's that the caller named (hq.brain), its action is flush or
--                                rebuild, it is not cancelled, and its copy is made: snapshot_key is set and a
--                                brain_copy of that Brain has that key;
--                              - on a customer's Brain a second founder confirmed it;
--                              - the Brain is not our own, and its life is active or paused;
--                              - the request has not run yet: no danger_act line of its action on the Brain since
--                                the request was made. The door writes that line itself, so a request runs once.
--                              It answers the numbers it removed and the keys of the kept files that went, so the
--                              service removes those files from the store after the commit. No text, no name.
--
--   flush (Boşalt)             removes the Brain's knowledge and what hangs on it: facts and links, things, passages,
--                              records and their parts, uploads and batches, conversations and answers, marks, the
--                              live parts of reports and outputs, summaries, Queue cards about knowledge. It keeps the
--                              shell: the Brain's row, sections, rules, types (their examples are cleared: they were
--                              things), link words, package and lifts, people and invitations, reports and share
--                              links, tests (exam_question, exam_run, measure_result), tasks and steps, Geçmiş, copies,
--                              danger requests and acts, Queue cards about money (spend, allowance).
--   rebuild (Yeniden kur)      removes the facts and links and what hangs on them only. Files, passages and things
--                              stay; the service queues every file to be read again.
--
-- A frozen report's links may be deleted by the erase right only (0017). The door runs as the owner, so the guard also
-- lets the owner through while the door names that Brain in hq.danger_clear (set inside the door, for its transaction).

-- ---------- 1. the guard of a report's links lets the door through ----------
create or replace function report_claim_guard() returns trigger language plpgsql
  set search_path = pg_catalog, public, pg_temp as $$
declare
  of_report public.report%rowtype;
begin
  if tg_op = 'DELETE' then
    if current_user = 'hq_maint' then return old; end if;
    -- 0067: danger_clear, as the owner of the table, for the Brain it names.
    if current_user = (select pg_catalog.pg_get_userbyid(c.relowner) from pg_catalog.pg_class c
                        where c.oid = 'public.report_claim'::regclass)
       and coalesce(current_setting('hq.danger_clear', true), '') = old.brain_id::text then
      return old;
    end if;
    select * into of_report from public.report r where r.id = old.report_id and r.brain_id = old.brain_id;
    if found and of_report.frozen then
      raise exception 'report % is frozen: its links cannot change', old.report_id using errcode = '23514';
    end if;
    return old;
  end if;
  if tg_op = 'UPDATE' and (new.report_id, new.brain_id, new.claim_id) is distinct from (old.report_id, old.brain_id, old.claim_id) then
    raise exception 'a link of a report is never moved to another report or claim' using errcode = '23514';
  end if;
  select * into of_report from public.report r where r.id = new.report_id and r.brain_id = new.brain_id;
  if not found then
    return new;     -- the key report_claim_report_same_brain refuses the row
  end if;
  if of_report.frozen then
    raise exception 'report % is frozen: its links cannot change', new.report_id using errcode = '23514';
  end if;
  if of_report.room and not public.claim_room_ok(new.brain_id, new.claim_id) then
    raise exception 'report % is a room edition: it may link only claims that a share link may read today', new.report_id
      using errcode = '23514';
  end if;
  return new;
end $$;

-- ---------- 2. the door ----------
create function danger_clear(request_id uuid)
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
  if b.kind = 'own' then
    raise exception 'danger_clear: our own Brain is never emptied or rebuilt' using errcode = '23514';
  end if;
  if b.life not in ('active', 'paused') then
    raise exception 'danger_clear: the Brain is not active or paused' using errcode = '23514';
  end if;
  if b.state = 'customer' and req.confirmed_by is null then
    raise exception 'danger_clear: a customer''s Brain needs a second founder' using errcode = '23514';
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

revoke all on function danger_clear(uuid) from public;
grant execute on function danger_clear(uuid) to hq_app;
