set local hq.all_brains = 'on';
-- 0035 (contract yes of 10 Dec, lines 16 and 21; sitting 3, task S3-10): a Brain's package and its lifts.
--
-- `package` holds what a customer signed: the work allowance of a month, an allowance per team, the small reserve
-- that keeps Ask answering, the storage, seats, teams and research rounds, the start and end, and the paper it comes
-- from. A Brain has at most one open package (no `ends_on`). A new package closes the old one in the same
-- transaction, so the rows of a Brain are its history. A Brain with no package (a prospect's) runs on the house
-- numbers, and its storage is the default of config/packages.yaml (50 GB).
--
-- `package_lift` is a founder's lift of the work allowance for one UTC calendar month, with one line of reason.
-- `month` is the first day of that month.
--
-- The access service reads and adds rows of the Brain it named, and closes an open package (it changes `ends_on`
-- only). It deletes nothing. The erase right reads and deletes, as for every sealed table. The record service and
-- a share link have no right on either table.
-- No row of a sealed table changes here (the first line is there because the file names sealed tables).

create table package (
  id               uuid primary key default gen_random_uuid(),
  brain_id         uuid not null references brain (id),
  month_usd        numeric not null constraint package_month check (month_usd >= 0 and month_usd < 'Infinity'),
  per_team_usd     numeric constraint package_per_team check (per_team_usd >= 0 and per_team_usd < 'Infinity'),
  ask_reserve_usd  numeric not null default 0 constraint package_ask_reserve check (ask_reserve_usd >= 0 and ask_reserve_usd <= month_usd),
  storage_bytes    bigint not null constraint package_storage check (storage_bytes > 0),
  seats            int constraint package_seats check (seats >= 0),
  teams            int constraint package_teams check (teams >= 0),
  rounds           int constraint package_rounds check (rounds >= 0),
  starts_on        date not null,
  ends_on          date constraint package_ends_after_start check (ends_on > starts_on),
  paper            text constraint package_paper check (char_length(paper) between 1 and 500),
  created_by       uuid references person (id),
  created_at       timestamptz not null default now()
);
-- A package is closed once. A closed package is never opened again or given another end.
create function package_closed_once() returns trigger language plpgsql
  set search_path = pg_catalog, public, pg_temp as $$
begin
  if old.ends_on is not null then
    raise exception 'package % is closed already', old.id using errcode = '23514';
  end if;
  return new;
end $$;
revoke execute on function package_closed_once() from public;
create trigger package_closed_once before update on package
  for each row execute function package_closed_once();

-- One open package a Brain. It also serves the read of the open package.
create unique index package_open on package (brain_id) where ends_on is null;
create index package_history on package (brain_id, starts_on desc);

create table package_lift (
  id          uuid primary key default gen_random_uuid(),
  brain_id    uuid not null references brain (id),
  month       date not null constraint package_lift_month check (extract(day from month) = 1),
  amount_usd  numeric not null constraint package_lift_amount check (amount_usd > 0 and amount_usd < 'Infinity'),
  reason      text not null constraint package_lift_reason check (char_length(btrim(reason)) between 1 and 500),
  created_by  uuid not null references person (id),
  created_at  timestamptz not null default now()
);
create index package_lift_month on package_lift (brain_id, month);

-- The seal, as for every Brain table since 0006.
alter table package enable row level security;
alter table package force row level security;
create policy package_app on package for all to hq_app
  using (brain_id = (select public.current_brain())) with check (brain_id = (select public.current_brain()));
create policy package_maint on package for select to hq_maint using (true);
create policy package_maint_erase on package for delete to hq_maint using (true);

alter table package_lift enable row level security;
alter table package_lift force row level security;
create policy package_lift_app on package_lift for all to hq_app
  using (brain_id = (select public.current_brain())) with check (brain_id = (select public.current_brain()));
create policy package_lift_maint on package_lift for select to hq_maint using (true);
create policy package_lift_maint_erase on package_lift for delete to hq_maint using (true);

do $$
begin
  execute format('create policy package_owner on public.package for all to %I using ((select public.all_brains())) with check ((select public.all_brains()))', current_user);
  execute format('create policy package_lift_owner on public.package_lift for all to %I using ((select public.all_brains())) with check ((select public.all_brains()))', current_user);
end $$;

grant select, delete on package, package_lift to hq_maint;
grant select, insert on package, package_lift to hq_app;
grant update (ends_on) on package to hq_app;
