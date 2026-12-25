set local hq.all_brains = 'on';
-- 0100 (engine, group 2, 25 Dec 2026): what the page reader of a customer's team leaves behind (docs/page-reader.md).
-- "case_page": every page opened for a case. "site_first": the sites opened without anybody having read their terms.

-- ---------- the pages ----------
-- One time a page was opened for a case, also when we saw nothing of it. "text" and "beside" (the links of its menu, its
-- channels, its films) are what the reader saw. They are somebody else's words, so they go after some days
-- (config/pages.yaml, words_days): the claims keep their own quotes. Its address, title, day and fingerprint stay.
create table case_page (
  id             uuid primary key default gen_random_uuid(),
  customer_id    uuid not null,
  case_id        uuid not null,
  address        text not null constraint case_page_address check (address ~ '^https?://' and char_length(address) <= 2000),
  opened         text not null constraint case_page_opened check (opened in ('content', 'part', 'refused', 'empty', 'shut', 'failed')),
  why            text constraint case_page_why check (why in ('script', 'cut', 'needs_browser', 'not_a_page', 'no_words', 'address', 'closed', 'ask',
                                                              'terms', 'robots', 'robots_unread', 'network', 'time', 'stopped')),
  status         int constraint case_page_status check (status between 100 and 599),
  final_address  text constraint case_page_final check (final_address ~ '^https?://' and char_length(final_address) <= 2000),
  title          text constraint case_page_title check (char_length(title) between 1 and 300),
  page_day       date,                                          -- the day the page gives for itself
  text           text,
  beside         jsonb constraint case_page_beside check (jsonb_typeof(beside) = 'object'),
  sha256         text constraint case_page_sha256 check (sha256 ~ '^[0-9a-f]{64}$'),   -- of the text, as it was kept
  list_id        uuid,                                          -- the list of sites that stood (site_list). No key: a case may be read back where that list is not
  run_id         uuid,                                          -- the run's first task (task.root_id). No key: the page outlives it
  who            text not null,
  at             timestamptz not null,
  unique (customer_id, id),
  constraint case_page_why_fits check (
    case opened when 'part' then coalesce(why in ('script', 'cut'), false)
                when 'empty' then coalesce(why in ('needs_browser', 'not_a_page', 'no_words'), false)
                when 'shut' then coalesce(why in ('address', 'closed', 'ask', 'terms', 'robots', 'robots_unread'), false)
                when 'failed' then coalesce(why in ('network', 'time', 'stopped'), false)
                else why is null end),
  constraint case_page_words check (
    case when opened in ('content', 'part') then sha256 is not null and (text is null) = (beside is null)
         else title is null and page_day is null and text is null and beside is null and sha256 is null end),
  constraint case_page_case_same_customer foreign key (customer_id, case_id) references customer_case (customer_id, id)
);
create index case_page_case on case_page (case_id, at);
create index case_page_with_words on case_page (customer_id, at) where text is not null;
-- The planner keeps samples of a column's values, and they would stay when the words go. So it takes none of these two.
alter table case_page alter column text set statistics 0;
alter table case_page alter column beside set statistics 0;
comment on table case_page is 'Every page opened for a case (0100). Its words go after some days, the rest stays.';

-- Of a page only the words may go, all of them at once, and never come back. The erase right gets past, as everywhere.
create function case_page_words_go() returns trigger language plpgsql
  set search_path = pg_catalog, public, pg_temp as $$
begin
  if current_user = 'hq_maint' then
    return new;
  end if;
  if new.text is not null or new.beside is not null
     or to_jsonb(new) - array['text', 'beside'] <> to_jsonb(old) - array['text', 'beside'] then
    raise exception 'case_page is written once: only its words go' using errcode = '42501';
  end if;
  return new;
end $$;

-- ---------- the sites nobody has read the terms of ----------
-- Such a site is opened for one brand only, across all customers: the terms bind us. So this table is one for all teams,
-- like site_list, and says which case had it first. The key makes one of two brands that ask at the same moment the first.
create table site_first (
  host     text primary key constraint site_first_host check (host ~ '^[a-z0-9_-]+(\.[a-z0-9_-]+)+$' and host !~ '^www\.' and char_length(host) <= 253),
  case_id  uuid not null references customer_case (id) on delete cascade,   -- a customer that is erased leaves no trace here
  at       timestamptz not null default clock_timestamp(),
  wanted   int not null default 0 constraint site_first_wanted check (wanted >= 0)   -- pages another brand wanted there and did not get
);
create index site_first_case on site_first (case_id);
comment on table site_first is 'Sites opened for one brand before anybody read their terms (0100). Names no customer. A line in site_list ends the wait.';
alter table site_first enable row level security;
alter table site_first force row level security;
-- For our own work only, as with site_list: a customer's sign-in session reads and writes none of it.
create policy site_first_app on site_first for all to hq_app
  using (coalesce(current_setting('hq.session', true), '') = '') with check (coalesce(current_setting('hq.session', true), '') = '');
do $$
begin
  execute format('create policy site_first_owner on site_first for all to %I using ((select public.all_brains())) with check ((select public.all_brains()))', current_user);
end $$;
revoke all on site_first from public;
grant select, insert on site_first to hq_app;
grant update (wanted) on site_first to hq_app;

-- ---------- a claim may say that a page was seen only in part. Then nothing on it can be "not there" ----------
alter table case_claim drop constraint case_claim_looked_at;
alter table case_claim add constraint case_claim_looked_at check (
  jsonb_typeof(looked_at) = 'array' and jsonb_array_length(looked_at) > 0
  and not jsonb_path_exists(looked_at, '$[*] ? (!(@.address like_regex "^https?://") || !(@.opened == "content" || @.opened == "part" || @.opened == "refused" || @.opened == "empty"))'));

-- ---------- the log ----------
alter table customer_log drop constraint customer_log_object;
alter table customer_log add constraint customer_log_object check (object in
  ('customer', 'short_name', 'person', 'duty', 'product', 'version', 'case', 'state', 'claim', 'tie', 'check', 'score', 'work', 'answer', 'page'));

-- 0093's line of each row. New here is the word for a page: how it opened, and why not.
create or replace function customer_log_line() returns trigger language plpgsql
  set search_path = pg_catalog, public, pg_temp as $$
declare
  r jsonb := to_jsonb(new);
begin
  if public.customer_read_back() then return null; end if;
  insert into public.customer_log (customer_id, act, object, object_id, case_id, result, source, version_id, run_id, test)
  values (
    case tg_argv[0] when 'customer' then (r ->> 'id')::uuid else (r ->> 'customer_id')::uuid end,
    case tg_op when 'INSERT' then 'added' else case when r ->> 'erased_at' is null then 'changed' else 'erased' end end,
    tg_argv[0],
    (r ->> 'id')::uuid,
    case tg_argv[0] when 'case' then (r ->> 'id')::uuid else (r ->> 'case_id')::uuid end,
    case tg_argv[0]
      when 'state' then concat_ws('/', r ->> 'state', r ->> 'result')
      when 'claim' then r ->> 'mark'
      when 'tie' then r ->> 'kind'
      when 'check' then r ->> 'verdict'
      when 'score' then concat(r ->> 'proven', '-', r ->> 'possible', '/', r ->> 'outcome')
      when 'duty' then concat(r ->> 'side', '/', r ->> 'topic')
      when 'version' then r ->> 'folder'
      when 'page' then concat_ws('/', r ->> 'opened', r ->> 'why')
      when 'short_name' then null
      when 'person' then null
      else r ->> 'state' end,
    case tg_argv[0] when 'claim' then (r ->> 'id')::uuid else (r ->> 'claim_id')::uuid end,
    case tg_argv[0] when 'version' then (r ->> 'id')::uuid else (r ->> 'version_id')::uuid end,
    (r ->> 'run_id')::uuid,
    coalesce((r ->> 'test')::boolean, false));
  return null;
end $$;

create trigger a_stamp before insert on case_page for each row execute function customer_stamp();
create trigger b_once before delete on case_page for each row execute function customer_written_once();
create trigger b_words before update on case_page for each row execute function case_page_words_go();
create trigger c_never_emptied before truncate on case_page for each statement execute function customer_written_once();
create trigger z_log after insert on case_page for each row execute function customer_log_line('page');

-- ---------- the seal, as in 0093 ----------
alter table case_page enable row level security;
alter table case_page force row level security;
create policy case_page_app on case_page for all to hq_app
  using (customer_id = (select public.current_customer())) with check (customer_id = (select public.current_customer()));
create policy case_page_maint on case_page for all to hq_maint using (true) with check (true);
do $$
begin
  execute format('create policy case_page_owner on case_page for all to %I using ((select public.all_brains())) with check ((select public.all_brains()))', current_user);
end $$;
revoke all on case_page from public;
grant select, insert, update (text, beside) on case_page to hq_app;
-- An erase of a person takes the words of every page of the case, and the name out of what stays.
grant select, delete, update (address, final_address, title, text, beside) on case_page to hq_maint;

revoke execute on function case_page_words_go() from public;
