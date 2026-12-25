set local hq.all_brains = 'on';
-- 0099 (engine, group 2, 25 Dec 2026): the sites whose terms somebody read, and a customer's own site
-- (docs/contracts/customer-files.md, "The list of sites"; docs/page-reader.md).
--
-- The terms bind us, whoever we work for. So the list is one for all teams: it names no customer and has no customer_id.
-- A site opened for a second brand is a standing source, and that needs a line here. "ask" and "closed" hold for the first
-- brand too. (No row of a sealed table changes. The first line is there because the file names some.)

-- Whole and never changed, like a team's version. The newest number is the list that counts.
create table site_list (
  id      uuid primary key default gen_random_uuid(),
  n       int not null unique constraint site_list_n check (n > 0),
  sha256  text not null constraint site_list_sha256 check (sha256 ~ '^[0-9a-f]{64}$'),
  file    jsonb not null constraint site_list_file check (coalesce(jsonb_typeof(file -> 'sources') = 'array', false)),
  who     text not null,
  at      timestamptz not null
);
comment on table site_list is 'The sites whose terms somebody read, one list for all teams (0099). Never changed: each load is a row.';

-- One of us loads it. A customer's person, an agent or a rule does not.
create function site_list_by_us() returns trigger language plpgsql
  set search_path = pg_catalog, public, pg_temp as $$
begin
  if new.who not like 'ours:%' or not public.customer_who_exists(new.who, null) then
    raise exception 'the list of sites is loaded by one of us' using errcode = '42501';
  end if;
  return new;
end $$;

create trigger a_stamp before insert on site_list for each row execute function customer_stamp();
create trigger b_by_us before insert on site_list for each row execute function site_list_by_us();
create trigger b_once before update or delete on site_list for each row execute function customer_written_once();
create trigger c_never_emptied before truncate on site_list for each statement execute function customer_written_once();

-- For our own work only: a customer's sign-in session reads and writes none of it. It says where a team looks.
alter table site_list enable row level security;
alter table site_list force row level security;
create policy site_list_app on site_list for all to hq_app
  using (coalesce(current_setting('hq.session', true), '') = '') with check (coalesce(current_setting('hq.session', true), '') = '');
do $$
begin
  execute format('create policy site_list_owner on site_list for all to %I using ((select public.all_brains())) with check ((select public.all_brains()))', current_user);
end $$;
revoke all on site_list from public;
grant select, insert on site_list to hq_app;

-- The customer's own site: a host such as "ornek.example". Its team may read it for every case.
alter table customer add column site text constraint customer_site check (site ~ '^[a-z0-9-]+(\.[a-z0-9-]+)+$' and site !~ '^www\.' and char_length(site) <= 253);
grant update (site) on customer to hq_app;

revoke execute on function site_list_by_us() from public;
