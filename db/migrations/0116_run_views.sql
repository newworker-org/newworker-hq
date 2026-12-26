-- 0116: what a run leaves beside its findings (docs/contracts/data.md, "What a run leaves beside its findings").
--   the opposite view, the ideas and those that try to bring them down are parts of a run
--   a check gives two grades: how good the source is, how sure the thing itself is
--   a point whose only ground is weak doesn't count, and says so
--   every place of the team's list ends a run with one state, a day and a reason
--   the ideas of a run stay with the case, also those that fell, with the reason
set local hq.all_brains = 'on';

alter table case_step drop constraint case_step_part;
alter table case_step add constraint case_step_part
  check (part in ('door', 'terms', 'quick', 'gather', 'check', 'repair', 'recheck', 'sceptic', 'ideas', 'attack', 'write', 'logo', 'file'));

alter table case_claim_check
  add column source_grade text constraint case_claim_check_source_grade check (source_grade in ('A', 'B', 'C', 'D', 'E', 'F')),
  add column fact_grade int constraint case_claim_check_fact_grade check (fact_grade between 1 and 6),
  add column same_text_as int[] constraint case_claim_check_same_text_as check (cardinality(same_text_as) between 1 and 100),   -- numbers of claims whose pages carry the same words
  add constraint case_claim_check_graded check (verdict = 'holds' or (source_grade is null and fact_grade is null));

alter table case_score_answer drop constraint case_score_answer_held_back;
alter table case_score_answer add constraint case_score_answer_held_back
  check (held_back in ('no_claim', 'guess', 'failed_check', 'cannot_open', 'too_old', 'replaced', 'not_yet', 'fell_with', 'weak_grade'));

-- What became of a place of the team's list in a run. Added each time work is handed in or the run ends; the newest row counts.
create table case_place (
  id           uuid primary key default gen_random_uuid(),
  customer_id  uuid not null,
  case_id      uuid not null,
  run_id       uuid not null,
  place        text not null constraint case_place_place check (place ~ '^[a-z][a-z0-9_]{0,59}$'),      -- the place's key in the version's file
  state        text not null constraint case_place_state check (state in ('read', 'not_there', 'shut', 'did_not_open', 'person', 'not_needed', 'not_reached')),
  reason       text constraint case_place_reason check (char_length(reason) between 1 and 300),          -- none for a place that was read
  who          text not null,
  at           timestamptz not null,
  constraint case_place_has_reason check (state = 'read' or reason is not null),
  constraint case_place_case_same_customer foreign key (customer_id, case_id) references customer_case (customer_id, id),
  constraint case_place_run_same_customer foreign key (customer_id, run_id) references case_run (customer_id, id)
);
create index case_place_newest on case_place (case_id, place, at desc);
comment on table case_place is 'What became of each place of the team''s list in a run: one state, a day and a reason (0116).';

-- One idea of a run: kept, or refused with the reason. The words are the team's own, never a page's.
create table case_idea (
  id           uuid primary key default gen_random_uuid(),
  customer_id  uuid not null,
  case_id      uuid not null,
  run_id       uuid not null,
  no           int not null constraint case_idea_no check (no between 1 and 20),
  service      text constraint case_idea_service check (service ~ '^[a-z][a-z0-9_]{0,59}$'),              -- the service's key in the version's file
  text         text not null constraint case_idea_text check (char_length(text) between 1 and 400),
  because      text not null constraint case_idea_because check (char_length(because) between 1 and 400),
  claims       int[] not null constraint case_idea_claims check (cardinality(claims) between 1 and 20),    -- the numbers of the claims it stands on
  state        text not null constraint case_idea_state check (state in ('kept', 'refused')),
  place        int constraint case_idea_place check (place between 1 and 5),                              -- of a kept one: first, second, third
  fell_at      text constraint case_idea_fell_at check (fell_at in ('service_off', 'no_ground', 'fits_anyone', 'exists_already', 'no_link', 'harms', 'vague', 'double', 'weaker')),
  why          text not null constraint case_idea_why check (char_length(why) between 1 and 300),         -- why it stays, or why it fell
  could_break  text constraint case_idea_could_break check (char_length(could_break) between 1 and 300),
  who          text not null,
  at           timestamptz not null,
  unique (run_id, no),
  constraint case_idea_said check ((state = 'kept') = (place is not null) and (state = 'refused') = (fell_at is not null) and (state = 'kept' or could_break is null)),
  constraint case_idea_case_same_customer foreign key (customer_id, case_id) references customer_case (customer_id, id),
  constraint case_idea_run_same_customer foreign key (customer_id, run_id) references case_run (customer_id, id)
);
create unique index case_idea_place_once on case_idea (run_id, place) where state = 'kept';
create index case_idea_newest on case_idea (case_id, at desc);
comment on table case_idea is 'The ideas of a run for a case, those that stayed and those that fell, each with its reason (0116).';

do $$
declare
  t text;
begin
  foreach t in array array['case_place', 'case_idea'] loop
    execute format('create trigger a_stamp before insert on %I for each row execute function customer_stamp()', t);
    execute format('create trigger b_once before update or delete on %I for each row execute function customer_written_once()', t);
    execute format('create trigger c_never_emptied before truncate on %I for each statement execute function customer_written_once()', t);
    execute format('alter table %I enable row level security', t);
    execute format('alter table %I force row level security', t);
    execute format('create policy %I on %I for all to hq_app using (customer_id = (select public.current_customer())) with check (customer_id = (select public.current_customer()))', t || '_app', t);
    execute format('create policy %I on %I for all to hq_maint using (true) with check (true)', t || '_maint', t);
    execute format('create policy %I on %I for all to %I using ((select public.all_brains())) with check ((select public.all_brains()))', t || '_owner', t, current_user);
    execute format('revoke all on %I from public', t);
    execute format('grant select, insert on %I to hq_app', t);
    execute format('grant select, delete on %I to hq_maint', t);
  end loop;
end $$;
grant update (reason) on case_place to hq_maint;
grant update (text, because, why, could_break) on case_idea to hq_maint;
