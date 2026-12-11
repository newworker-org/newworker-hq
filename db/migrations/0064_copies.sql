set local hq.all_brains = 'on';
-- 0064 (plan 3, task U2.1, pulled forward alone on 11 Dec 2026 so the danger acts can be tested): the copy of a Brain.
--
--   brain_copy   one copy of one Brain: when it was made, why, by whom, where it is kept (the key of its folder in the
--                copy store, never in the store of kept files), the rows per table and its size in bytes. Kept 35 days:
--                `kept_until` is the database's, made_at's day (UTC) plus 35. The copy itself is in the bucket
--                hq-copies (a laptop: COPIES_DIR), locked against deletion for those 35 days.
--                Why: by a founder's hand, before a danger act (flush, rebuild, restore, erase), on a Sunday (the night
--                job, held for now), before a re-sort or a batch of more than 50.
--   erased_id    the ids that were erased from a Brain on purpose, kept apart from the copies, ids only: a copy made
--                before must never bring them back (task U2.2 reads it). No text, no name.
--
-- Who may do what:
--   hq_app       reads and adds the copies and erased ids of the Brain it named; changes and deletes none.
--                Reads `schema_migrations.name`, so a copy says which shape of the database it was made from.
--   hq_maint     reads and deletes both (the erase of a Brain takes them; its copies in the bucket wait for their lock).
--   others       nothing. A customer's session reaches neither (the wall of 0052): no copy is shown to a customer.

-- ---------- 1. a Brain's copies ----------
create table brain_copy (
  id          uuid primary key default gen_random_uuid(),
  brain_id    uuid not null references brain (id),
  made_at     timestamptz not null default now(),
  why         text not null constraint brain_copy_why
                check (why in ('hand', 'flush', 'rebuild', 'restore', 'erase', 'sunday', 'resort', 'batch')),
  made_by     uuid references person (id),                  -- empty: made by the night job
  key         text not null unique constraint brain_copy_key
                check (char_length(key) between 1 and 500 and key ~ '^[A-Za-z0-9._/-]+$' and key !~ '(^|/)\.\.?(/|$)'),
  counts      jsonb not null default '{}'
    constraint brain_copy_counts check (jsonb_typeof(counts) = 'object'
      and not jsonb_path_exists(counts, '$.* ? (@.type() != "number" || @ < 0)')),
  bytes       bigint not null constraint brain_copy_bytes check (bytes >= 0),
  kept_until  date not null generated always as (((made_at at time zone 'UTC')::date) + 35) stored,
  constraint brain_copy_hand check (why <> 'hand' or made_by is not null)
);
create index brain_copy_brain on brain_copy (brain_id, made_at desc);
comment on table brain_copy is
  'A copy of one Brain (0064): its folder in the copy store, why, rows per table, bytes. Kept 35 days.';

alter table brain_copy enable row level security;
alter table brain_copy force row level security;
create policy brain_copy_app_read on brain_copy for select to hq_app
  using (brain_id = (select public.current_brain()));
create policy brain_copy_app_add on brain_copy for insert to hq_app
  with check (brain_id = (select public.current_brain()));
create policy brain_copy_maint on brain_copy for select to hq_maint using (true);
create policy brain_copy_maint_erase on brain_copy for delete to hq_maint using (true);
-- The wall of 0052: with a customer's session named, nothing but that Brain; and below, nothing at all.
create policy brain_copy_member_wall on brain_copy as restrictive for all to hq_app
  using (coalesce(current_setting('hq.session', true), '') = '' or brain_id = (select public.member_brain()))
  with check (coalesce(current_setting('hq.session', true), '') = '' or brain_id = (select public.member_brain()));
create policy brain_copy_member_none on brain_copy as restrictive for all to hq_app
  using (coalesce(current_setting('hq.session', true), '') = '')
  with check (coalesce(current_setting('hq.session', true), '') = '');

-- ---------- 2. the ids erased on purpose ----------
create table erased_id (
  id          bigint generated always as identity primary key,
  brain_id    uuid not null references brain (id),
  row_table   text not null constraint erased_id_table check (row_table ~ '^[a-z_]{1,63}$'),
  row_id      uuid not null,
  erased_at   timestamptz not null default now(),
  unique (brain_id, row_table, row_id)
);
create index erased_id_brain on erased_id (brain_id, erased_at);
comment on table erased_id is
  'Ids erased from a Brain on purpose (0064), kept apart from the copies: a restore must not bring them back. Ids only.';

alter table erased_id enable row level security;
alter table erased_id force row level security;
create policy erased_id_app_read on erased_id for select to hq_app
  using (brain_id = (select public.current_brain()));
create policy erased_id_app_add on erased_id for insert to hq_app
  with check (brain_id = (select public.current_brain()));
create policy erased_id_maint on erased_id for select to hq_maint using (true);
create policy erased_id_maint_erase on erased_id for delete to hq_maint using (true);
create policy erased_id_member_wall on erased_id as restrictive for all to hq_app
  using (coalesce(current_setting('hq.session', true), '') = '' or brain_id = (select public.member_brain()))
  with check (coalesce(current_setting('hq.session', true), '') = '' or brain_id = (select public.member_brain()));
create policy erased_id_member_none on erased_id as restrictive for all to hq_app
  using (coalesce(current_setting('hq.session', true), '') = '')
  with check (coalesce(current_setting('hq.session', true), '') = '');

do $$
begin
  execute format('create policy brain_copy_owner on public.brain_copy for all to %I using ((select public.all_brains())) with check ((select public.all_brains()))', current_user);
  execute format('create policy erased_id_owner on public.erased_id for all to %I using ((select public.all_brains())) with check ((select public.all_brains()))', current_user);
end $$;

-- The time and the keep day are the database's: no account writes them.
grant select, insert (id, brain_id, why, made_by, key, counts, bytes) on brain_copy to hq_app;
grant select, insert (brain_id, row_table, row_id) on erased_id to hq_app;
grant select, delete on brain_copy, erased_id to hq_maint;

-- ---------- 3. the shape a copy was made from ----------
grant select (name) on schema_migrations to hq_app;
