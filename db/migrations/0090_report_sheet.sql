set local hq.all_brains = 'on';
-- 0090 (contract lines D-R1 and D-R2, his yes of 15 Dec 2026, 2:20 PM Istanbul; the reports build, task R0): a report
-- may be a briefing sheet on one topic, and says its topic.
--
-- 1. report.topic (text, null): the key of the sheet's topic file in config/report-topics/ (the list lives there, not
--    here), one to 40 of a-z, 0-9 and "-". Null on every report of the old form.
-- 2. The body's form. `body ->> 'form'` is null (the old form, { lead, notable[], people[], changed[], gaps[], next[] })
--    or 'sheet' (reportSheet in packages/contracts/src/tables.ts). A sheet has a topic and the old form has none.
-- 3. report_room_has_no_people, replaced: a room edition of the old form keeps `people = []`; a room edition of a
--    sheet has no `view` key ("Bizim görüşümüz" is ours only). People in a guest sheet are counts: the writer
--    ensures that, the database cannot see it.
-- 4. report_guard: the guard of 0065 (its latest version), with `topic` among what a frozen report never changes.
--
-- report_cites_linked (0017) walks every "claims" in the body ($.**.claims), so the claims inside a sheet's blocks
-- are held to the report's links as the old lines are. It does not change. Probe p780.
--
-- No row changes: the old rows have no form and no topic, and every check below holds for them. The file names a
-- sealed table, so it names every Brain for its own transaction, as the runner asks.

alter table report add column topic text;
alter table report add constraint report_topic_shape check (topic ~ '^[a-z0-9-]{1,40}$');
alter table report add constraint report_body_form check (body ->> 'form' is null or body ->> 'form' = 'sheet');
alter table report add constraint report_sheet_has_topic
  check (coalesce(body ->> 'form' = 'sheet', false) = (topic is not null));

alter table report drop constraint report_room_has_no_people;
alter table report add constraint report_room_has_no_people check (
  not room
  or (coalesce(body ->> 'form' = 'sheet', false) and not (body ? 'view'))
  or (body ->> 'form' is null and coalesce(body -> 'people' = '[]'::jsonb, false)));

-- The guard of 0065, now also holding a frozen report's topic.
create or replace function report_guard() returns trigger language plpgsql
  set search_path = pg_catalog, public, pg_temp as $$
declare
  bad int;
begin
  if tg_op = 'INSERT' then
    if new.frozen then
      raise exception 'a report is written first and frozen after: it cannot be inserted frozen' using errcode = '23514';
    end if;
    if new.printed_at is not null then
      raise exception 'a report is printed after it is frozen: it cannot be inserted printed' using errcode = '23514';
    end if;
    return new;
  end if;
  if (new.brain_id, new.scope, new.scope_key, new.edition, new.room, new.number, new.kind)
     is distinct from (old.brain_id, old.scope, old.scope_key, old.edition, old.room, old.number, old.kind) then
    raise exception 'report %: its Brain, scope, edition, room, number and kind never change', old.id using errcode = '23514';
  end if;
  if old.frozen and (new.body, new.frozen, new.written_by, new.written_at, new.topic)
     is distinct from (old.body, old.frozen, old.written_by, old.written_at, old.topic) then
    raise exception 'report % is frozen: its body and its topic cannot change', old.id using errcode = '23514';
  end if;
  if new.printed_at is distinct from old.printed_at
     and (old.printed_at is not null or not new.frozen or new.scope <> 'brain') then
    raise exception 'report %: printed_at is set once, on a frozen report of the whole Brain, and never changed', old.id
      using errcode = '23514';
  end if;
  if new.frozen and not old.frozen and new.room then
    select count(*) into bad from public.report_claim l
     where l.report_id = new.id and not public.claim_room_ok(l.brain_id, l.claim_id);
    if bad > 0 then
      raise exception 'report %: a room edition may be frozen only when every claim it links can be read through a share link today (% cannot)', new.id, bad
        using errcode = '23514';
    end if;
  end if;
  return new;
end $$;
