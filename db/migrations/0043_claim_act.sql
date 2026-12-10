-- 0043 (contract line C3, his yes of 10 Dec 2026, 9:51 PM, "Yes to all six", ledger W30; the work area, W5.3):
-- a person's acts on one fact, each kept, each one that can be taken back.
--
-- Four acts, from the fact's sheet (plan-thursday/contract-c3-c4-wording.md):
--   confirm  Onayla: a live fact becomes confirmed. Never by the person who wrote it (the claim's own check, 0006,
--            and the trigger below, so the rule holds on the fact and on the act).
--   wrong    Yanlış, with one of three reasons: misread and source_wrong reject the fact; no_longer_true closes its
--            period (it was true, it is no longer) and keeps it live.
--   close    Eski: the fact's period ends on a date. It stays live; the Map reads it as old.
--   move     Başka konuya taşı: the fact is about another thing of the same Brain. Its area does not change.
--
-- An act keeps the values it changed as they were before it, so Geri al (undo) can put them back. An undo is a row of
-- its own in claim_act_undo, keyed by the act, so an act is undone at most once (the pattern of mark and mark_undo,
-- 0013). Which act may be undone (the newest on its fact, while the fact still holds what it wrote) is decided by the
-- access service under the fact's lock.
--
-- No row of a sealed table changes here; the file names sealed tables, so it says so first.
set local hq.all_brains = 'on';

create table claim_act (
  id                     uuid primary key default gen_random_uuid(),
  brain_id               uuid not null references brain (id),
  claim_id               uuid not null,
  act                    text not null constraint claim_act_act check (act in ('confirm', 'wrong', 'close', 'move')),
  reason                 text constraint claim_act_reason check (reason in ('misread', 'source_wrong', 'no_longer_true')),
  true_to                date,
  from_thing             uuid,
  to_thing               uuid,
  before_trust           text check (before_trust in ('draft', 'checked', 'confirmed')),
  before_state           text check (before_state in ('proposed', 'live', 'closed', 'superseded', 'rejected')),
  before_true_to         date,
  before_date_basis      text check (before_date_basis in ('stated', 'relative', 'assumed', 'file')),
  before_retired_reason  text,
  by_person              uuid not null references person (id),
  at                     timestamptz not null default now(),
  constraint claim_act_brain_id_key     unique (brain_id, id),
  constraint claim_act_claim_same_brain foreign key (brain_id, claim_id)   references claim (brain_id, id),
  constraint claim_act_from_same_brain  foreign key (brain_id, from_thing) references thing (brain_id, id),
  constraint claim_act_to_same_brain    foreign key (brain_id, to_thing)   references thing (brain_id, id),
  -- Each act's shape. coalesce: a null makes a check pass, so a missing field must fail it.
  constraint claim_act_shape check (coalesce(case act
    when 'confirm' then reason is null and true_to is null and from_thing is null and to_thing is null
                        and before_trust in ('draft', 'checked') and before_state is null
    when 'wrong'   then reason is not null and from_thing is null and to_thing is null and before_trust is null
                        and before_state = 'live'
                        and (reason = 'no_longer_true') = (true_to is not null)
    when 'close'   then reason is null and true_to is not null and from_thing is null and to_thing is null
                        and before_trust is null and before_state = 'live'
    when 'move'    then reason is null and true_to is null and to_thing is not null and to_thing is distinct from from_thing
                        and before_trust is null and before_state = 'live'
  end, false))
);
create index claim_act_claim on claim_act (brain_id, claim_id, at desc);

create table claim_act_undo (
  brain_id   uuid not null references brain (id),
  act_id     uuid not null,
  by_person  uuid not null references person (id),
  at         timestamptz not null default now(),
  primary key (brain_id, act_id),
  constraint claim_act_undo_same_brain foreign key (brain_id, act_id) references claim_act (brain_id, id)
);

-- A fact's writer is never its approver: a confirm act by the person who wrote the fact is refused.
create function claim_act_not_writer() returns trigger language plpgsql
  set search_path = pg_catalog, public, pg_temp as $$
begin
  if new.act = 'confirm' and exists (
       select from public.claim c where c.brain_id = new.brain_id and c.id = new.claim_id and c.created_by = new.by_person) then
    raise exception 'a fact is never confirmed by the person who wrote it' using errcode = '23514';
  end if;
  return new;
end $$;
revoke execute on function claim_act_not_writer() from public;
create trigger claim_act_not_writer before insert on claim_act
  for each row execute function claim_act_not_writer();

-- The seal, exactly as 0013 sets it for mark and mark_undo.
do $$
declare t text;
begin
  foreach t in array array['claim_act', 'claim_act_undo'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
    execute format('create policy %I on public.%I for all to hq_app using (brain_id = (select public.current_brain())) with check (brain_id = (select public.current_brain()))', t || '_app', t);
    execute format('create policy %I on public.%I for select to hq_maint using (true)', t || '_maint', t);
    execute format('create policy %I on public.%I for delete to hq_maint using (true)', t || '_maint_erase', t);
    execute format('create policy %I on public.%I for all to %I using ((select public.all_brains())) with check ((select public.all_brains()))', t || '_owner', t, current_user);
  end loop;
end $$;

-- The access service reads and adds them in the Brain it named. It never changes or deletes one.
-- The erase right reads and deletes them. The record service and a share link get nothing.
revoke all on claim_act, claim_act_undo from public;
grant select, insert on claim_act, claim_act_undo to hq_app;
grant select, delete on claim_act, claim_act_undo to hq_maint;
