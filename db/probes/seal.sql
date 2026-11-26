-- Leak probes for the Brain seal (docs/contracts/data.md, rules 2 and 9).
-- Every probe prints one line that starts with its number and ends with "ok".
-- One "LEAK" or "FAIL" fails "pnpm check". Plain SQL, run in one go by scripts/check-db.ts
-- on a freshly migrated database. Everything is rolled back at the end.
-- Sample names start with "Örnek". No real company appears here.
begin;

-- two Brains and three share links, written by the owner (these tables are not sealed)
insert into brain (id, kind, slug, name) values
  ('00000000-0000-0000-0000-00000000000a', 'company', 'ornek-a', 'Örnek A'),
  ('00000000-0000-0000-0000-00000000000b', 'company', 'ornek-b', 'Örnek B');
insert into section (brain_kind, code, name, color, pos, sensitivity_floor) values
  ('company', 'B', 'Business', '#C097E6', 1, 1),
  ('company', 'P', 'People',   '#58C795', 2, 3)
  on conflict (brain_kind, code) do update set sensitivity_floor = excluded.sensitivity_floor;
insert into share_link (brain_id, token_sha256, sections, expires_at) values
  ('00000000-0000-0000-0000-00000000000a', 'good-token',    array['B', 'P'], now() + interval '1 day'),
  ('00000000-0000-0000-0000-00000000000a', 'expired-token', array['B', 'P'], now() - interval '1 day');
insert into share_link (brain_id, token_sha256, sections, expires_at, revoked_at) values
  ('00000000-0000-0000-0000-00000000000a', 'revoked-token', array['B', 'P'], now() + interval '1 day', now());

-- Brain A, written as the app
set local role hq_app;
select set_config('hq.brain', '00000000-0000-0000-0000-00000000000a', true) as _;
insert into record (id, brain_id, kind, origin, title, sensitivity) values
  ('00000000-0000-0000-0000-0000000000a1', current_brain(), 'web',  'crawl',  'public page', 1),
  ('00000000-0000-0000-0000-0000000000a2', current_brain(), 'file', 'upload', 'dropped file', 3);
insert into passage (id, record_id, body) values
  ('00000000-0000-0000-0000-0000000000a3', '00000000-0000-0000-0000-0000000000a1', 'A public sentence.'),
  ('00000000-0000-0000-0000-0000000000a4', '00000000-0000-0000-0000-0000000000a2', 'A private sentence.');
insert into claim (id, brain_id, kind, section_code, short, body, origin, record_id, passage_id, seen_by, sensitivity) values
  ('00000000-0000-0000-0000-0000000000c1', current_brain(), 'fact', 'B', 'public fact',  'x', 'worker', '00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a3', 'room', 1),
  ('00000000-0000-0000-0000-0000000000c2', current_brain(), 'fact', 'B', 'ours only',    'x', 'worker', '00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a3', 'us',   1),
  ('00000000-0000-0000-0000-0000000000c3', current_brain(), 'fact', 'P', 'a person',     'x', 'worker', '00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a3', 'room', 1),
  ('00000000-0000-0000-0000-0000000000c4', current_brain(), 'fact', 'B', 'from the file','x', 'worker', '00000000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-0000000000a4', 'room', 1),
  ('00000000-0000-0000-0000-0000000000c5', current_brain(), 'guess','B', 'our guess',    'x', 'worker', null, null, 'us',   1);

-- Brain B, written as the app
select set_config('hq.brain', '00000000-0000-0000-0000-00000000000b', true) as _;
insert into record (id, brain_id, kind, origin, title, sensitivity) values
  ('00000000-0000-0000-0000-0000000000b1', current_brain(), 'web', 'crawl', 'other page', 1);
insert into passage (id, record_id, body) values
  ('00000000-0000-0000-0000-0000000000b3', '00000000-0000-0000-0000-0000000000b1', 'Another sentence.');
insert into claim (id, brain_id, kind, section_code, short, body, origin, record_id, passage_id, seen_by, sensitivity) values
  ('00000000-0000-0000-0000-0000000000d1', current_brain(), 'fact', 'B', 'b fact', 'x', 'worker', '00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000b3', 'room', 1);

-- 1. the app in Brain B sees only Brain B
select 'p01 app sees its own Brain only: ' || case when (select count(*) from claim) = 1 and (select count(*) from record) = 1 and (select count(*) from passage) = 1 then 'ok' else 'LEAK' end;

-- 2. no Brain set: no rows
select set_config('hq.brain', '', true) as _;
select 'p02 no Brain set, no rows: ' || case when (select count(*) from claim) + (select count(*) from record) + (select count(*) from passage) + (select count(*) from thing) = 0 then 'ok' else 'LEAK' end;

-- 3. a role with no policy sees nothing, even with the right to select. The owner too, unless the server lets it skip policies.
reset role;
create role hq_probe_nobody nologin;
grant hq_probe_nobody to current_user with inherit false, set true;
grant select on claim, record, passage, thing to hq_probe_nobody;
set local role hq_probe_nobody;
select set_config('hq.brain', '00000000-0000-0000-0000-00000000000a', true) as _;
select 'p03 a role with no policy sees nothing: ' || case when (select count(*) from claim) + (select count(*) from record) + (select count(*) from passage) = 0 then 'ok' else 'LEAK' end;
reset role;
select 'p24 the owner alone sees nothing: ' || case
  when (select rolsuper or rolbypassrls from pg_roles where rolname = current_user) then 'ok (not tested: this server lets the owner skip policies)'
  when (select count(*) from claim) + (select count(*) from record) + (select count(*) from passage) = 0 then 'ok' else 'LEAK' end;

-- 4. levels are inherited, never stated lower
set local role hq_maint;
select 'p04 a claim takes its record''s level: ' || case when (select sensitivity from claim where short = 'from the file') = 3 then 'ok' else 'FAIL' end;
select 'p05 the People section is level 3: '    || case when (select sensitivity from claim where short = 'a person') = 3 then 'ok' else 'FAIL' end;
select 'p06 our own thinking is level 2: '       || case when (select sensitivity from claim where short = 'our guess') = 2 then 'ok' else 'FAIL' end;
select 'p07 a passage takes its record''s level: ' || case when (select sensitivity from passage where body = 'A private sentence.') = 3 then 'ok' else 'FAIL' end;

-- 5. a share link: one Brain, level 2 at most, live, shown to the room, listed sections
reset role;
set local role hq_share;
-- a forged Brain setting must not help a share link
select set_config('hq.brain', '00000000-0000-0000-0000-00000000000b', true) as _;
select set_config('hq.share_token', 'good-token', true) as _;
select 'p08 a share link sees exactly the one public claim: ' || case when (select string_agg(short, ',' order by short) from claim) = 'public fact' then 'ok' else 'LEAK ' || coalesce((select string_agg(short, ',' order by short) from claim), 'none') end;
select 'p09 a share link sees no level 3 record or passage: ' || case when (select count(*) from record) = 1 and (select count(*) from passage) = 1 then 'ok' else 'LEAK' end;
select set_config('hq.share_token', 'expired-token', true) as _;
select 'p10 an expired link sees nothing: ' || case when (select count(*) from claim) + (select count(*) from record) = 0 then 'ok' else 'LEAK' end;
select set_config('hq.share_token', 'revoked-token', true) as _;
select 'p11 a revoked link sees nothing: ' || case when (select count(*) from claim) + (select count(*) from record) = 0 then 'ok' else 'LEAK' end;
select set_config('hq.share_token', 'made-up', true) as _;
select 'p12 a made-up token sees nothing: ' || case when (select count(*) from claim) + (select count(*) from record) = 0 then 'ok' else 'LEAK' end;
select set_config('hq.share_token', '', true) as _;
select 'p13 no token sees nothing: ' || case when (select count(*) from claim) + (select count(*) from record) = 0 then 'ok' else 'LEAK' end;

-- 6. writes that must be refused. Each runs in a savepoint and must raise.
reset role;
create function pg_temp.must_fail(label text, stmt text, as_role text, brain text) returns text language plpgsql as $$
begin
  begin
    execute format('set local role %I', as_role);
    perform set_config('hq.brain', brain, true);
    execute stmt;
  exception when others then
    reset role;
    return label || ': ok';
  end;
  reset role;
  return label || ': FAIL, it was allowed';
end $$;

select pg_temp.must_fail('p14 the app cannot write into another Brain',
  $q$insert into record (brain_id, kind, origin, title, sensitivity) values ('00000000-0000-0000-0000-00000000000a', 'web', 'crawl', 'x', 1)$q$,
  'hq_app', '00000000-0000-0000-0000-00000000000b');
select pg_temp.must_fail('p15 a claim cannot cite a record from another Brain',
  $q$insert into claim (brain_id, kind, section_code, short, body, origin, record_id, passage_id) values ('00000000-0000-0000-0000-00000000000b', 'fact', 'B', 'x', 'x', 'worker', '00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a3')$q$,
  'hq_app', '00000000-0000-0000-0000-00000000000b');
select pg_temp.must_fail('p16 a share link cannot write a claim',
  $q$insert into claim (brain_id, kind, section_code, short, body, origin) values ('00000000-0000-0000-0000-00000000000a', 'guess', 'B', 'x', 'x', 'hand')$q$,
  'hq_share', '00000000-0000-0000-0000-00000000000a');
select pg_temp.must_fail('p17 the record service cannot read claims',
  $q$select count(*) from claim$q$, 'hq_ingest', '00000000-0000-0000-0000-00000000000a');
select pg_temp.must_fail('p18 the app cannot delete a claim',
  $q$delete from claim$q$, 'hq_app', '00000000-0000-0000-0000-00000000000a');
select pg_temp.must_fail('p19 the app cannot rewrite the audit trail',
  $q$update audit set action = 'x'$q$, 'hq_app', '00000000-0000-0000-0000-00000000000a');
select pg_temp.must_fail('p20 an unsorted dropped file cannot be below level 3',
  $q$insert into record (brain_id, kind, origin, title, sensitivity, state) values ('00000000-0000-0000-0000-00000000000a', 'file', 'upload', 'x', 2, 'received')$q$,
  'hq_app', '00000000-0000-0000-0000-00000000000a');
select pg_temp.must_fail('p21 a record needs a stated level',
  $q$insert into record (brain_id, kind, origin, title) values ('00000000-0000-0000-0000-00000000000a', 'web', 'crawl', 'x')$q$,
  'hq_app', '00000000-0000-0000-0000-00000000000a');
select pg_temp.must_fail('p22 a tie cannot join two Brains',
  $q$insert into claim_tie (from_id, to_id, tie) values ('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000d1', 'clashes')$q$,
  'hq_maint', '');

select pg_temp.must_fail('p25 a claim cannot cite a passage from another record',
  $q$insert into claim (brain_id, kind, section_code, short, body, origin, record_id, passage_id) values ('00000000-0000-0000-0000-00000000000a', 'fact', 'B', 'x', 'x', 'worker', '00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a4')$q$,
  'hq_app', '00000000-0000-0000-0000-00000000000a');
select pg_temp.must_fail('p26 a record cannot carry an unknown kind of document',
  $q$insert into record (brain_id, kind, origin, title, sensitivity, doc_kind) values ('00000000-0000-0000-0000-00000000000a', 'web', 'crawl', 'x', 1, 'ornek-kind')$q$,
  'hq_app', '00000000-0000-0000-0000-00000000000a');
select pg_temp.must_fail('p27 a claim cannot end before it starts',
  $q$insert into claim (brain_id, kind, section_code, short, body, origin, true_from, true_to) values ('00000000-0000-0000-0000-00000000000a', 'guess', 'B', 'x', 'x', 'hand', '2026-06-01', '2026-01-01')$q$,
  'hq_app', '00000000-0000-0000-0000-00000000000a');
select pg_temp.must_fail('p28 a share link cannot read people, tasks or the audit trail',
  $q$select (select count(*) from person) + (select count(*) from task) + (select count(*) from audit)$q$,
  'hq_share', '');

-- 7. sorting a file down opens its claims to a share link, and only then
set local role hq_app;
select set_config('hq.brain', '00000000-0000-0000-0000-00000000000a', true) as _;
update record set sensitivity = 2, state = 'sorted' where title = 'dropped file';
reset role;
set local role hq_share;
select set_config('hq.share_token', 'good-token', true) as _;
select 'p23 after sorting to level 2 the file''s claim is shareable: ' || case when (select string_agg(short, ',' order by short) from claim) = 'from the file,public fact' then 'ok' else 'FAIL ' || coalesce((select string_agg(short, ',' order by short) from claim), 'none') end;

reset role;
rollback;
