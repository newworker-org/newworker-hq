set local hq.all_brains = 'on';
-- 0105 (engine, group 2, 25 Dec 2026): the terms of a site that a program read, before it read anything else there
-- (docs/page-reader.md, "The terms of a site"; docs/case-run.md).
--
-- Beside site_list, which people write. The terms bind us, whoever we work for: so a row counts for every team, it names no
-- customer and has no customer_id, and it doesn't say which run read it. A person's line always wins over one of these.
-- (No row of a sealed table changes. The first line is there because the file names some.)
create table site_terms (
  id        uuid primary key default gen_random_uuid(),
  host      text not null constraint site_terms_host check (host ~ '^[a-z0-9_-]+(\.[a-z0-9_-]+)+$' and host !~ '^www\.' and char_length(host) <= 253),
  verdict   text not null constraint site_terms_verdict check (verdict in ('open', 'ask', 'closed')),
  why       text not null constraint site_terms_why check (why in ('programs', 'copying', 'private', 'robots', 'not_seen', 'not_proven', 'nothing_said', 'no_terms')),
  address   text constraint site_terms_address check (address ~ '^https?://' and char_length(address) <= 2000),
  sentence  text constraint site_terms_sentence check (char_length(sentence) between 1 and 600),
  looked    jsonb not null constraint site_terms_looked check (coalesce(jsonb_typeof(looked) = 'array', false)),  -- each page that was asked for, and how it opened
  model     text constraint site_terms_model check (char_length(model) between 1 and 100),                        -- empty: code alone decided
  who       text not null,
  at        timestamptz not null,
  -- "open" is only for terms that say nothing against us, and what forbids us something is quoted.
  constraint site_terms_fits check (
    case verdict when 'open' then why in ('nothing_said', 'no_terms') and model is not null
                 when 'closed' then why in ('programs', 'robots')
                 else why in ('copying', 'private', 'not_seen', 'not_proven') end),
  constraint site_terms_quoted check ((sentence is not null) = (why in ('programs', 'copying', 'private')) and (sentence is null or address is not null))
);
create index site_terms_newest on site_terms (host, at desc);
comment on table site_terms is 'What a program read in the terms of a site, one list for all teams (0105). Never changed: the newest row of a site counts, for so many days.';

-- Only the program that reads terms writes one. An agent does not, and a person writes into site_list.
create function site_terms_by_rule() returns trigger language plpgsql
  set search_path = pg_catalog, public, pg_temp as $$
begin
  if new.who is distinct from 'rule:site_terms' then
    raise exception 'only the program that reads the terms of a site writes here' using errcode = '42501';
  end if;
  return new;
end $$;

create trigger a_stamp before insert on site_terms for each row execute function customer_stamp();
create trigger b_by_rule before insert on site_terms for each row execute function site_terms_by_rule();
create trigger b_once before update or delete on site_terms for each row execute function customer_written_once();
create trigger c_never_emptied before truncate on site_terms for each statement execute function customer_written_once();

-- For our own work only, like site_list: a customer's sign-in session reads and writes none of it.
alter table site_terms enable row level security;
alter table site_terms force row level security;
create policy site_terms_app on site_terms for all to hq_app
  using (coalesce(current_setting('hq.session', true), '') = '') with check (coalesce(current_setting('hq.session', true), '') = '');
do $$
begin
  execute format('create policy site_terms_owner on site_terms for all to %I using ((select public.all_brains())) with check ((select public.all_brains()))', current_user);
end $$;
revoke all on site_terms from public;
grant select, insert on site_terms to hq_app;
revoke execute on function site_terms_by_rule() from public;

-- Reading the terms of a site is a part of a run of its own, with its own steps and its own cost.
alter table case_step drop constraint case_step_part;
alter table case_step add constraint case_step_part check (part in ('door', 'terms', 'quick', 'gather', 'check', 'repair', 'recheck', 'write', 'file'));
