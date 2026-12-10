set local hq.all_brains = 'on';
-- 0032 (contract yes of 10 Dec, line 11; page 2 "measuring", M1): one result row for every measure.
--
-- Every measure writes one row here when it ends: an exam, a quick check of 20 questions on a change, the Sunday run, a
-- count on an invented company, a search or reading measure, the safety drills, a freshness check. The row says which
-- set, which Brain, which code and config it ran on, what it counted, what it cost, how long it took, and who or what
-- started it. The counts are a JSON object: each measure keeps its own keys there (the seven numbers of page 2 and the
-- marks of an exam), so a new measure needs no new column.
--
-- `kind` says what was measured (answers, facts, files...). How often it runs is not a kind: `set_name` says which set
-- (for example "quick-20" or "sunday") and `started_how` what started it. `change_ref` names the change behind an
-- on-change run (a commit or the files it touched), `brain_state` the state of the Brain's files it ran on (for the
-- reuse rule), and `exam_run_id` the exam run whose marks it counts.
--
-- `compared_to` names the earlier result this one is weighed against (the keep rule of page 2: old and new on the same
-- questions). `verdict` is what the rule said: keep, drop, or needs_yes (a question went from right to wrong). It is
-- written with the row and never changed. A needs_yes row takes a person's decision once: `decision` (yes, no),
-- `decided_by`, `decided_at`. That is the only change a row ever takes.
--
-- Erasing a Brain: delete all its rows in one statement, because a row can point at an earlier row of the same Brain.
--
-- The access service reads and adds rows of its own Brain, gives a needs_yes row its decision once, and never deletes one. The erase right
-- reads and deletes, as for every sealed table. The record service and a share link have no right on it.
-- No row of a sealed table changes here (the first line is there because the file names sealed tables).

create table measure_result (
  id              uuid primary key default gen_random_uuid(),
  brain_id        uuid not null references brain (id),
  kind            text not null check (kind in ('answers', 'exam', 'facts', 'files', 'reading', 'search', 'freshness', 'safety', 'research', 'team', 'maker')),
  set_name        text not null constraint measure_result_set_name check (char_length(set_name) between 1 and 200),
  code_version    text not null constraint measure_result_code_version check (char_length(code_version) >= 1),
  config_version  text not null constraint measure_result_config_version check (char_length(config_version) >= 1),
  brain_state     text,
  change_ref      text,
  exam_run_id     uuid,
  counts          jsonb not null constraint measure_result_counts_object check (jsonb_typeof(counts) = 'object'),
  cost_usd        numeric not null default 0 constraint measure_result_cost check (cost_usd >= 0 and cost_usd < 'Infinity'),
  seconds         numeric not null default 0 constraint measure_result_seconds check (seconds >= 0 and seconds < 'Infinity'),
  started_how     text not null check (started_how in ('hand', 'change', 'schedule')),
  started_by      uuid references person (id),
  started_at      timestamptz not null,
  ended_at        timestamptz not null default now(),
  compared_to     uuid,
  verdict         text check (verdict in ('keep', 'drop', 'needs_yes')),
  decision        text check (decision in ('yes', 'no')),
  decided_by      uuid references person (id),
  decided_at      timestamptz,
  created_at      timestamptz not null default now(),
  constraint measure_result_brain_id_key unique (brain_id, id),
  constraint measure_result_compared_same_brain foreign key (brain_id, compared_to) references measure_result (brain_id, id),
  constraint measure_result_exam_run_same_brain foreign key (brain_id, exam_run_id) references exam_run (brain_id, id),
  constraint measure_result_not_itself check (compared_to is null or compared_to <> id),
  constraint measure_result_decided check ((decision is null) = (decided_by is null) and (decision is null) = (decided_at is null)),
  constraint measure_result_decision_needs_yes check (decision is null or coalesce(verdict, '') = 'needs_yes'),
  constraint measure_result_by_hand check (started_how <> 'hand' or started_by is not null),
  constraint measure_result_verdict_needs_compare check (verdict is null or compared_to is not null),
  constraint measure_result_ends_after_start check (ended_at >= started_at)
);
-- A decision is given once and never changed.
create function measure_result_decided_once() returns trigger language plpgsql
  set search_path = pg_catalog, public, pg_temp as $$
begin
  if old.decision is not null then
    raise exception 'measure result % already has its decision', old.id using errcode = '23514';
  end if;
  return new;
end $$;
revoke execute on function measure_result_decided_once() from public;
create trigger measure_result_decided_once before update on measure_result
  for each row execute function measure_result_decided_once();

create index measure_result_set on measure_result (brain_id, set_name, ended_at desc);
create index measure_result_kind on measure_result (brain_id, kind, ended_at desc);

-- The seal, as for every Brain table since 0006.
alter table measure_result enable row level security;
alter table measure_result force row level security;
create policy measure_result_app on measure_result for all to hq_app
  using (brain_id = (select public.current_brain())) with check (brain_id = (select public.current_brain()));
create policy measure_result_maint on measure_result for select to hq_maint using (true);
create policy measure_result_maint_erase on measure_result for delete to hq_maint using (true);
do $$
begin
  execute format('create policy measure_result_owner on public.measure_result for all to %I using ((select public.all_brains())) with check ((select public.all_brains()))', current_user);
end $$;
grant select, delete on measure_result to hq_maint;
grant select, insert on measure_result to hq_app;
grant update (decision, decided_by, decided_at) on measure_result to hq_app;
