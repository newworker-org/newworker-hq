set local hq.all_brains = 'on';
-- 0097 (engine, the second check of group 1, 25 Dec 2026): every answer as it was handed in.
--
-- Until now only the answers that counted were kept, under each score. So when a correction fell in its check, the answer
-- before it was gone, with its points. Now each answer has a row of its own, and code decides at every score which one
-- counts (docs/contracts/customer-files.md, "The score").
-- (No row of a sealed table changes here. The first line is there because the file names some. No case stands in a
-- database of ours yet, so nothing is carried over. A written-out case from before gets its rows when it is read back.)

create table case_answer (
  id           uuid primary key default gen_random_uuid(),
  customer_id  uuid not null,
  case_id      uuid not null,
  no           int not null constraint case_answer_no check (no > 0),            -- its place in the case
  kind         text not null constraint case_answer_kind check (kind in ('signal', 'rule')),
  key          text not null constraint case_answer_key check (key ~ '^[a-z][a-z0-9_]{0,59}$'),
  said         text not null constraint case_answer_said check (said in ('full', 'half', 'none', 'yes', 'no', 'unknown')),
  claims       uuid[] not null default '{}',                                     -- of this case: case_answer_claims() looks
  why          text constraint case_answer_why check (char_length(why) between 1 and 1000),
  who          text not null,
  at           timestamptz not null,
  unique (case_id, no),
  constraint case_answer_words check (said = 'unknown' or (kind = 'rule') = (said in ('yes', 'no'))),
  constraint case_answer_case_same_customer foreign key (customer_id, case_id) references customer_case (customer_id, id)
);
comment on table case_answer is 'One answer to a signal or a stop rule, as it was handed in (0097). Which one counts is the score''s to say.';

-- The claims an answer names are this case's.
create function case_answer_claims() returns trigger language plpgsql
  set search_path = pg_catalog, public, pg_temp as $$
begin
  if exists (select from unnest(new.claims) c(id)
              where not exists (select from public.case_claim x where x.id = c.id and x.case_id = new.case_id)) then
    raise exception 'an answer names a claim that is not in its case' using errcode = '23503';
  end if;
  return new;
end $$;
revoke execute on function case_answer_claims() from public;

-- It stands under the log line of the work or the claim that brought it, so it has no line of its own. An erase has one.
alter table customer_log drop constraint customer_log_object;
alter table customer_log add constraint customer_log_object check (object in
  ('customer', 'short_name', 'person', 'duty', 'product', 'version', 'case', 'state', 'claim', 'tie', 'check', 'score', 'work', 'answer'));

create trigger a_stamp before insert on case_answer for each row execute function customer_stamp();
create trigger b_claims before insert on case_answer for each row execute function case_answer_claims();
create trigger b_once before update or delete on case_answer for each row execute function customer_written_once();
create trigger c_never_emptied before truncate on case_answer for each statement execute function customer_written_once();

-- ---------- the seal, as in 0093 ----------
alter table case_answer enable row level security;
alter table case_answer force row level security;
create policy case_answer_app on case_answer for all to hq_app
  using (customer_id = (select public.current_customer())) with check (customer_id = (select public.current_customer()));
create policy case_answer_maint on case_answer for all to hq_maint using (true) with check (true);
do $$
begin
  execute format('create policy case_answer_owner on case_answer for all to %I using ((select public.all_brains())) with check ((select public.all_brains()))', current_user);
end $$;
revoke all on case_answer from public;
grant select, insert on case_answer to hq_app;
grant select, delete, update (why) on case_answer to hq_maint;
