set local hq.all_brains = 'on';
-- 0021 (contract PR 2, part 4): the counts of a Brain and of a batch, kept by the database as work lands.
--
-- Why: a review page and a Brain card must show counts in a fixed number of reads, however large a drop is.
-- Counting a Brain's facts or a batch's facts on every load grows with the drop. So the database keeps the counts
-- as work lands, and code can never forget one.
--
-- The design is a sharded counter: no row is shared between writers. A counter row that every writer updates
-- serialises them until commit, and deadlocks them when they meet in opposite orders. The cure is to insert one delta
-- row a change and add them up on read. (The standard pattern: the PostgreSQL wiki "Slow Counting", and the sharded
-- counter of Google Cloud's Firestore guide, https://cloud.google.com/firestore/docs/solutions/counters .)
--
-- What holds:
-- - tally_delta (brain_id, batch_id, key, n, at): one row a change, insert only, n may be negative. A writer never
--   updates or locks a row another writer holds, so counts never make two writers wait for each other or deadlock.
--   batch_id null is the whole Brain.
-- - tally (brain_id, batch_id, key, n): the compacted counts. Only tally_compact and tally_rebuild write it.
-- - tally_sum (a view, security invoker): the count of a key is tally plus its deltas. A missing row is zero. The
--   summary of a batch or a Brain is its rows, read in one keyed statement. Read this, never tally alone.
-- - tally_compact(brain) folds the deltas of one Brain into tally, taking rows with for update skip locked, so it
--   never blocks a writer. A later job's handler runs it (not this migration).
-- - Only the database's functions write them. hq_app reads the Brain it named. hq_maint reads and deletes (erase).
--   hq_ingest and hq_share get nothing. The owner passes only with hq.all_brains on, like every sealed table.
-- - Statement-level triggers with transition tables on claim, record, thing and queue_item. Each statement works
--   out its changes grouped by (brain, batch, key), drops the zeros and inserts the deltas.
-- - The keys are in TALLY_KEYS (packages/contracts/src/values.ts) and in docs/contracts/data.md.
-- - A truncate is the owner's only. After one, or after a restore, the owner runs tally_rebuild.

create table tally (
  brain_id    uuid not null references brain (id),
  batch_id    uuid,
  key         text not null constraint tally_key_form check (key ~ '^[a-z_]+(:[A-Za-z0-9_-]+)*$'),
  n           bigint not null constraint tally_n check (n >= 0),
  updated_at  timestamptz not null default now(),
  constraint tally_key unique nulls not distinct (brain_id, batch_id, key)
);

alter table tally enable row level security;
alter table tally force row level security;
create policy tally_app on tally for select to hq_app
  using (brain_id = (select public.current_brain()));
create policy tally_maint on tally for select to hq_maint using (true);
create policy tally_maint_erase on tally for delete to hq_maint using (true);
do $$ begin
  execute format('create policy tally_owner on public.tally for all to %I
                    using ((select public.all_brains())) with check ((select public.all_brains()))', current_user);
end $$;
grant select on tally to hq_app;
grant select, delete on tally to hq_maint;

-- The deltas. Insert only (by tally_apply). No unique key: two writers' rows never meet.
create table tally_delta (
  brain_id    uuid not null references brain (id),
  batch_id    uuid,
  key         text not null constraint tally_delta_key_form check (key ~ '^[a-z_]+(:[A-Za-z0-9_-]+)*$'),
  n           bigint not null constraint tally_delta_n check (n <> 0),
  at          timestamptz not null default clock_timestamp()
);
create index tally_delta_read on tally_delta (brain_id, batch_id, key);

alter table tally_delta enable row level security;
alter table tally_delta force row level security;
create policy tally_delta_app on tally_delta for select to hq_app
  using (brain_id = (select public.current_brain()));
create policy tally_delta_maint on tally_delta for select to hq_maint using (true);
create policy tally_delta_maint_erase on tally_delta for delete to hq_maint using (true);
do $$ begin
  execute format('create policy tally_delta_owner on public.tally_delta for all to %I
                    using ((select public.all_brains())) with check ((select public.all_brains()))', current_user);
end $$;
grant select on tally_delta to hq_app;
grant select, delete on tally_delta to hq_maint;

-- What a read uses: the compacted count plus the deltas not yet folded in. It runs with the reader's own rights, so the
-- seal of both tables applies to it. A key that adds up to zero is not shown.
create view tally_sum with (security_invoker = true) as
  select s.brain_id, s.batch_id, s.key, sum(s.n)::bigint as n
    from (select t.brain_id, t.batch_id, t.key, t.n from tally t
          union all
          select d.brain_id, d.batch_id, d.key, d.n from tally_delta d) s
   group by s.brain_id, s.batch_id, s.key
  having sum(s.n) <> 0;
grant select on tally_sum to hq_app, hq_maint;

-- ---------- what each row of each table counts under ----------
-- A fact. in_batch marks the keys of the fact's batch (its record's batch); the others are the Brain's.
create function tally_claim_keys(c_state text, c_trust text, c_kind text, c_area text, c_change text,
                                 c_in_batch boolean, c_type text)
  returns table (key text, in_batch boolean) language sql immutable parallel safe
  set search_path = pg_catalog, public, pg_temp as $$
  select 'facts:live', false where c_state = 'live'
  union all select 'facts:checked', false where c_state = 'live' and c_trust in ('checked', 'confirmed')
  union all select 'facts:confirmed', false where c_state = 'live' and c_trust = 'confirmed'
  union all select 'facts:proposed', false where c_state = 'proposed'
  union all select 'gaps:live', false where c_state = 'live' and c_kind = 'gap'
  union all select 'area:' || c_area, false where c_state = 'live'
  union all select 'group:' || c_type || ':facts', false where c_state = 'live' and c_type is not null
  union all select 'facts', true where c_in_batch
  union all select 'facts:live', true where c_in_batch and c_state = 'live'
  union all select 'facts:proposed', true where c_in_batch and c_state = 'proposed'
  union all select 'change:' || c_change, true where c_in_batch and c_change is not null
  union all select 'area:' || c_area, true where c_in_batch and c_state = 'live'
$$;

-- A file. Only a file in a batch counts, in that batch.
create function tally_record_keys(r_batch uuid, r_state text, r_bytes bigint, r_pages int)
  returns table (key text, n bigint) language sql immutable parallel safe
  set search_path = pg_catalog, public, pg_temp as $$
  select 'files', 1::bigint where r_batch is not null
  union all select 'file:' || r_state, 1::bigint where r_batch is not null
  union all select 'bytes', coalesce(r_bytes, 0)::bigint where r_batch is not null
  union all select 'pages', coalesce(r_pages, 0)::bigint where r_batch is not null
$$;

-- A queue item with a Brain. A spot check carries its batch and its area in its payload (ids and codes only).
create function tally_queue_keys(q_state text, q_kind text, q_decision text, q_payload jsonb)
  returns table (batch_id uuid, key text) language sql immutable parallel safe
  set search_path = pg_catalog, public, pg_temp as $$
  with p as (
    select case when q_payload ->> 'batch_id' ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
                then (q_payload ->> 'batch_id')::uuid end as b,
           q_payload ->> 'area' as area)
  select null::uuid, 'queue:open' where q_state = 'open'
  union all select null::uuid, 'queue:open:' || q_kind where q_state = 'open'
  union all select null::uuid, 'spot:right' where q_kind = 'score' and q_state = 'done' and q_decision = 'right'
  union all select null::uuid, 'spot:wrong' where q_kind = 'score' and q_state = 'done' and q_decision = 'wrong'
  union all select p.b, 'spot' from p where q_kind = 'score' and p.b is not null
  union all select p.b, 'spot:area:' || p.area from p where q_kind = 'score' and p.b is not null and p.area is not null
  union all select p.b, 'spot:right' from p where q_kind = 'score' and p.b is not null and q_state = 'done' and q_decision = 'right'
  union all select p.b, 'spot:wrong' from p where q_kind = 'score' and p.b is not null and q_state = 'done' and q_decision = 'wrong'
$$;

-- A thing counts once under its type, until it is merged into another.
create function tally_thing_key(t_type text, t_merged uuid) returns text language sql immutable parallel safe
  set search_path = pg_catalog, public, pg_temp as $$
  select case when t_type is not null and t_merged is null then 'group:' || t_type || ':things' end
$$;

-- ---------- the one place that writes ----------
-- Inserts one delta row for each change (which may be negative). Nothing is updated, so no writer waits for another.
-- A key that does not fit the form of tally_key_form is dropped, here and in the rebuild.
create function tally_apply(brains uuid[], batches uuid[], keys text[], deltas bigint[]) returns void
  language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
declare
  before text := coalesce(current_setting('hq.all_brains', true), '');
begin
  perform set_config('hq.all_brains', 'on', true);
  insert into public.tally_delta (brain_id, batch_id, key, n)
  select x.brain_id, x.batch_id, x.key, x.delta
    from unnest(brains, batches, keys, deltas) as x (brain_id, batch_id, key, delta)
   where x.delta <> 0 and x.brain_id is not null and x.key ~ '^[a-z_]+(:[A-Za-z0-9_-]+)*$';
  perform set_config('hq.all_brains', before, true);
end $$;

-- Folds the deltas of one Brain into tally. It takes the delta rows with for update skip locked and a try-lock per
-- Brain, so two compactions never wait for each other, and a writer is never blocked (writers only insert).
-- Returns how many delta rows it folded (0 when another compaction of the Brain is running). This form takes any Brain
-- and is for the owner and the maintenance role only (execute is revoked from every other role). The access service
-- calls tally_compact() below, which has no argument. The existing loop's upkeep runs it (docs/contracts/data.md,
-- "Counts"; job F1 wires it); none does yet.
create function tally_compact(of_brain uuid) returns bigint
  language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
declare
  before text := coalesce(current_setting('hq.all_brains', true), '');
  folded bigint;
begin
  if before <> 'on' and of_brain is distinct from public.current_brain() then
    raise exception 'tally_compact: not this Brain' using errcode = '42501';
  end if;
  perform set_config('hq.all_brains', 'on', true);
  if not pg_try_advisory_xact_lock(hashtextextended('tally_compact:' || of_brain::text, 0)) then
    perform set_config('hq.all_brains', before, true);
    return 0;
  end if;
  with taken as (
    delete from public.tally_delta d
     where d.ctid in (select e.ctid from public.tally_delta e where e.brain_id = of_brain for update skip locked)
    returning d.brain_id, d.batch_id, d.key, d.n),
  sums as (
    select t.brain_id, t.batch_id, t.key, sum(t.n)::bigint as n, count(*) as c from taken t
     group by t.brain_id, t.batch_id, t.key),
  put as (
    insert into public.tally as g (brain_id, batch_id, key, n)
    select s.brain_id, s.batch_id, s.key, s.n from sums s where s.n > 0
    on conflict (brain_id, batch_id, key) do update set n = g.n + excluded.n, updated_at = now()
    returning 1),
  down as (
    update public.tally g set n = greatest(g.n + s.n, 0), updated_at = now()
      from sums s
     where s.n < 0 and g.brain_id = s.brain_id and g.batch_id is not distinct from s.batch_id and g.key = s.key
    returning 1)
  select coalesce(sum(c), 0) into folded from sums;
  delete from public.tally g where g.brain_id = of_brain and g.n = 0;
  perform set_config('hq.all_brains', before, true);
  return folded;
end $$;

-- The access service's form: it always folds the Brain that hq.brain names, and it never reads hq.all_brains, which any
-- caller can set for itself. No Brain named is 42501.
create function tally_compact() returns bigint
  language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
declare
  me uuid := public.current_brain();
begin
  if me is null then
    raise exception 'tally_compact: no Brain named' using errcode = '42501';
  end if;
  return public.tally_compact(me);
end $$;

-- ---------- the recount: what every row of a Brain should be ----------
create function tally_counts(of_brain uuid)
  returns table (brain_id uuid, batch_id uuid, key text, n bigint) language plpgsql security definer stable
  set search_path = pg_catalog, public, pg_temp as $$
declare
  before text := coalesce(current_setting('hq.all_brains', true), '');
begin
  perform set_config('hq.all_brains', 'on', true);
  return query
    select s.brain_id, s.batch_id, s.key, sum(s.n)::bigint
      from (
        select c.brain_id, case when k.in_batch then r.batch_id end as batch_id, k.key, 1::bigint as n
          from public.claim c
          left join public.record r on r.id = c.record_id
          left join public.thing t on t.id = c.about_id
          cross join lateral public.tally_claim_keys(c.state, c.trust, c.kind, c.section_code, c.change_kind,
                                                      r.batch_id is not null, t.type_key) k
         where c.brain_id = of_brain
        union all
        select r.brain_id, r.batch_id, k.key, k.n
          from public.record r
          cross join lateral public.tally_record_keys(r.batch_id, r.state, r.bytes, r.pages) k
         where r.brain_id = of_brain
        union all
        select t.brain_id, null::uuid, public.tally_thing_key(t.type_key, t.merged_into), 1::bigint
          from public.thing t where t.brain_id = of_brain
        union all
        select q.brain_id, k.batch_id, k.key, 1::bigint
          from public.queue_item q
          cross join lateral public.tally_queue_keys(q.state, q.kind, q.decision, q.payload) k
         where q.brain_id = of_brain) s
     where s.key ~ '^[a-z_]+(:[A-Za-z0-9_-]+)*$'
     group by s.brain_id, s.batch_id, s.key
    having sum(s.n) > 0;
  perform set_config('hq.all_brains', before, true);
end $$;

-- The owner's repair: replaces every row of a Brain with the recount.
create function tally_rebuild(of_brain uuid) returns void
  language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
declare
  before text := coalesce(current_setting('hq.all_brains', true), '');
begin
  perform set_config('hq.all_brains', 'on', true);
  -- the same lock tally_compact tries, but waited for, so a rebuild never runs beside a compaction of the Brain
  perform pg_advisory_xact_lock(hashtextextended('tally_compact:' || of_brain::text, 0));
  delete from public.tally where brain_id = of_brain;
  delete from public.tally_delta where brain_id = of_brain;
  insert into public.tally (brain_id, batch_id, key, n)
    select c.brain_id, c.batch_id, c.key, c.n from public.tally_counts(of_brain) c
     order by c.brain_id, c.batch_id nulls first, c.key;
  perform set_config('hq.all_brains', before, true);
end $$;

revoke all on function tally_apply(uuid[], uuid[], text[], bigint[]) from public;
revoke all on function tally_compact(uuid) from public;
revoke all on function tally_compact() from public;
grant execute on function tally_compact() to hq_app;
grant execute on function tally_compact(uuid) to hq_maint;
revoke all on function tally_counts(uuid) from public;
revoke all on function tally_rebuild(uuid) from public;

-- ---------- the triggers ----------
-- Facts.
create function tally_claims_added() returns trigger language plpgsql security definer
  set search_path = pg_catalog, public, pg_temp as $$
declare
  before text := coalesce(current_setting('hq.all_brains', true), '');
begin
  perform set_config('hq.all_brains', 'on', true);
  perform public.tally_apply(array_agg(x.brain_id), array_agg(x.batch_id), array_agg(x.key), array_agg(x.d))
    from (select c.brain_id, case when k.in_batch then r.batch_id end as batch_id, k.key, count(*)::bigint as d
            from tally_new_claims c
            left join public.record r on r.id = c.record_id
            left join public.thing t on t.id = c.about_id
            cross join lateral public.tally_claim_keys(c.state, c.trust, c.kind, c.section_code, c.change_kind,
                                                        r.batch_id is not null, t.type_key) k
           group by 1, 2, 3) x;
  perform set_config('hq.all_brains', before, true);
  return null;
end $$;
create trigger tally_claims_added after insert on claim
  referencing new table as tally_new_claims for each statement execute function tally_claims_added();

create function tally_claims_erased() returns trigger language plpgsql security definer
  set search_path = pg_catalog, public, pg_temp as $$
declare
  before text := coalesce(current_setting('hq.all_brains', true), '');
begin
  perform set_config('hq.all_brains', 'on', true);
  perform public.tally_apply(array_agg(x.brain_id), array_agg(x.batch_id), array_agg(x.key), array_agg(-x.d))
    from (select c.brain_id, case when k.in_batch then r.batch_id end as batch_id, k.key, count(*)::bigint as d
            from tally_old_claims c
            left join public.record r on r.id = c.record_id
            left join public.thing t on t.id = c.about_id
            cross join lateral public.tally_claim_keys(c.state, c.trust, c.kind, c.section_code, c.change_kind,
                                                        r.batch_id is not null, t.type_key) k
           group by 1, 2, 3) x;
  perform set_config('hq.all_brains', before, true);
  return null;
end $$;
create trigger tally_claims_erased after delete on claim
  referencing old table as tally_old_claims for each statement execute function tally_claims_erased();

create function tally_claims_changed() returns trigger language plpgsql security definer
  set search_path = pg_catalog, public, pg_temp as $$
declare
  before text := coalesce(current_setting('hq.all_brains', true), '');
begin
  perform set_config('hq.all_brains', 'on', true);
  perform public.tally_apply(array_agg(y.brain_id), array_agg(y.batch_id), array_agg(y.key), array_agg(y.d))
    from (select x.brain_id, x.batch_id, x.key, sum(x.d)::bigint as d
            from (select c.brain_id, case when k.in_batch then r.batch_id end as batch_id, k.key, -1 as d
                    from tally_old_claims c
                    left join public.record r on r.id = c.record_id
                    left join public.thing t on t.id = c.about_id
                    cross join lateral public.tally_claim_keys(c.state, c.trust, c.kind, c.section_code, c.change_kind,
                                                                r.batch_id is not null, t.type_key) k
                  union all
                  select c.brain_id, case when k.in_batch then r.batch_id end, k.key, 1
                    from tally_new_claims c
                    left join public.record r on r.id = c.record_id
                    left join public.thing t on t.id = c.about_id
                    cross join lateral public.tally_claim_keys(c.state, c.trust, c.kind, c.section_code, c.change_kind,
                                                                r.batch_id is not null, t.type_key) k) x
           group by x.brain_id, x.batch_id, x.key
          having sum(x.d) <> 0) y;
  perform set_config('hq.all_brains', before, true);
  return null;
end $$;
create trigger tally_claims_changed after update on claim
  referencing old table as tally_old_claims new table as tally_new_claims
  for each statement execute function tally_claims_changed();

-- Files.
create function tally_records_added() returns trigger language plpgsql security definer
  set search_path = pg_catalog, public, pg_temp as $$
declare
  before text := coalesce(current_setting('hq.all_brains', true), '');
begin
  perform set_config('hq.all_brains', 'on', true);
  perform public.tally_apply(array_agg(x.brain_id), array_agg(x.batch_id), array_agg(x.key), array_agg(x.d))
    from (select r.brain_id, r.batch_id, k.key, sum(k.n)::bigint as d
            from tally_new_records r
            cross join lateral public.tally_record_keys(r.batch_id, r.state, r.bytes, r.pages) k
           group by 1, 2, 3) x;
  perform set_config('hq.all_brains', before, true);
  return null;
end $$;
create trigger tally_records_added after insert on record
  referencing new table as tally_new_records for each statement execute function tally_records_added();

create function tally_records_erased() returns trigger language plpgsql security definer
  set search_path = pg_catalog, public, pg_temp as $$
declare
  before text := coalesce(current_setting('hq.all_brains', true), '');
begin
  perform set_config('hq.all_brains', 'on', true);
  perform public.tally_apply(array_agg(x.brain_id), array_agg(x.batch_id), array_agg(x.key), array_agg(-x.d))
    from (select r.brain_id, r.batch_id, k.key, sum(k.n)::bigint as d
            from tally_old_records r
            cross join lateral public.tally_record_keys(r.batch_id, r.state, r.bytes, r.pages) k
           group by 1, 2, 3) x;
  perform set_config('hq.all_brains', before, true);
  return null;
end $$;
create trigger tally_records_erased after delete on record
  referencing old table as tally_old_records for each statement execute function tally_records_erased();

-- A file that changes state, size or batch moves its own counts. A file that changes batch also moves the batch counts of
-- its facts (the facts' keys that are kept per batch).
create function tally_records_changed() returns trigger language plpgsql security definer
  set search_path = pg_catalog, public, pg_temp as $$
declare
  before text := coalesce(current_setting('hq.all_brains', true), '');
begin
  perform set_config('hq.all_brains', 'on', true);
  perform public.tally_apply(array_agg(y.brain_id), array_agg(y.batch_id), array_agg(y.key), array_agg(y.d))
    from (select x.brain_id, x.batch_id, x.key, sum(x.d)::bigint as d
            from (select r.brain_id, r.batch_id, k.key, -k.n as d
                    from tally_old_records r
                    cross join lateral public.tally_record_keys(r.batch_id, r.state, r.bytes, r.pages) k
                  union all
                  select r.brain_id, r.batch_id, k.key, k.n
                    from tally_new_records r
                    cross join lateral public.tally_record_keys(r.batch_id, r.state, r.bytes, r.pages) k
                  union all
                  -- the facts of a file that left a batch (minus) and entered one (plus)
                  select c.brain_id, o.batch_id, k.key, -1
                    from tally_old_records o
                    join tally_new_records n on n.id = o.id and n.batch_id is distinct from o.batch_id
                    join public.claim c on c.record_id = o.id
                    left join public.thing t on t.id = c.about_id
                    cross join lateral public.tally_claim_keys(c.state, c.trust, c.kind, c.section_code, c.change_kind,
                                                                o.batch_id is not null, t.type_key) k
                   where k.in_batch and o.batch_id is not null
                  union all
                  select c.brain_id, n.batch_id, k.key, 1
                    from tally_old_records o
                    join tally_new_records n on n.id = o.id and n.batch_id is distinct from o.batch_id
                    join public.claim c on c.record_id = o.id
                    left join public.thing t on t.id = c.about_id
                    cross join lateral public.tally_claim_keys(c.state, c.trust, c.kind, c.section_code, c.change_kind,
                                                                n.batch_id is not null, t.type_key) k
                   where k.in_batch and n.batch_id is not null) x
           group by x.brain_id, x.batch_id, x.key
          having sum(x.d) <> 0) y;
  perform set_config('hq.all_brains', before, true);
  return null;
end $$;
create trigger tally_records_changed after update on record
  referencing old table as tally_old_records new table as tally_new_records
  for each statement execute function tally_records_changed();

-- Things. A thing counts once under its type until it is merged. A thing whose type changes also moves the counts of
-- the live facts about it (fact counts follow the type of the thing a fact names, merged or not).
create function tally_things_added() returns trigger language plpgsql security definer
  set search_path = pg_catalog, public, pg_temp as $$
declare
  before text := coalesce(current_setting('hq.all_brains', true), '');
begin
  perform set_config('hq.all_brains', 'on', true);
  perform public.tally_apply(array_agg(x.brain_id), array_agg(null::uuid), array_agg(x.key), array_agg(x.d))
    from (select t.brain_id, public.tally_thing_key(t.type_key, t.merged_into) as key, count(*)::bigint as d
            from tally_new_things t group by 1, 2) x where x.key is not null;
  perform set_config('hq.all_brains', before, true);
  return null;
end $$;
create trigger tally_things_added after insert on thing
  referencing new table as tally_new_things for each statement execute function tally_things_added();

create function tally_things_erased() returns trigger language plpgsql security definer
  set search_path = pg_catalog, public, pg_temp as $$
declare
  before text := coalesce(current_setting('hq.all_brains', true), '');
begin
  perform set_config('hq.all_brains', 'on', true);
  perform public.tally_apply(array_agg(x.brain_id), array_agg(null::uuid), array_agg(x.key), array_agg(-x.d))
    from (select t.brain_id, public.tally_thing_key(t.type_key, t.merged_into) as key, count(*)::bigint as d
            from tally_old_things t group by 1, 2) x where x.key is not null;
  perform set_config('hq.all_brains', before, true);
  return null;
end $$;
create trigger tally_things_erased after delete on thing
  referencing old table as tally_old_things for each statement execute function tally_things_erased();

create function tally_things_changed() returns trigger language plpgsql security definer
  set search_path = pg_catalog, public, pg_temp as $$
declare
  before text := coalesce(current_setting('hq.all_brains', true), '');
begin
  perform set_config('hq.all_brains', 'on', true);
  perform public.tally_apply(array_agg(y.brain_id), array_agg(null::uuid), array_agg(y.key), array_agg(y.d))
    from (select x.brain_id, x.key, sum(x.d)::bigint as d
            from (select o.brain_id, public.tally_thing_key(o.type_key, o.merged_into) as key, -1 as d
                    from tally_old_things o
                  union all
                  select n.brain_id, public.tally_thing_key(n.type_key, n.merged_into), 1
                    from tally_new_things n
                  union all
                  -- live facts about a thing whose type changed
                  select o.brain_id, 'group:' || o.type_key || ':facts', -f.n
                    from tally_old_things o
                    join tally_new_things n on n.id = o.id and n.type_key is distinct from o.type_key
                    cross join lateral (select count(*)::int as n from public.claim c
                                         where c.about_id = o.id and c.state = 'live') f
                   where o.type_key is not null and f.n > 0
                  union all
                  select n.brain_id, 'group:' || n.type_key || ':facts', f.n
                    from tally_old_things o
                    join tally_new_things n on n.id = o.id and n.type_key is distinct from o.type_key
                    cross join lateral (select count(*)::int as n from public.claim c
                                         where c.about_id = n.id and c.state = 'live') f
                   where n.type_key is not null and f.n > 0) x
           where x.key is not null
           group by x.brain_id, x.key
          having sum(x.d) <> 0) y;
  perform set_config('hq.all_brains', before, true);
  return null;
end $$;
create trigger tally_things_changed after update on thing
  referencing old table as tally_old_things new table as tally_new_things
  for each statement execute function tally_things_changed();

-- Queue items. An item with no Brain counts nowhere.
create function tally_queue_added() returns trigger language plpgsql security definer
  set search_path = pg_catalog, public, pg_temp as $$
declare
  before text := coalesce(current_setting('hq.all_brains', true), '');
begin
  perform set_config('hq.all_brains', 'on', true);
  perform public.tally_apply(array_agg(x.brain_id), array_agg(x.batch_id), array_agg(x.key), array_agg(x.d))
    from (select q.brain_id, k.batch_id, k.key, count(*)::bigint as d
            from tally_new_queue q
            cross join lateral public.tally_queue_keys(q.state, q.kind, q.decision, q.payload) k
           where q.brain_id is not null
           group by 1, 2, 3) x;
  perform set_config('hq.all_brains', before, true);
  return null;
end $$;
create trigger tally_queue_added after insert on queue_item
  referencing new table as tally_new_queue for each statement execute function tally_queue_added();

create function tally_queue_erased() returns trigger language plpgsql security definer
  set search_path = pg_catalog, public, pg_temp as $$
declare
  before text := coalesce(current_setting('hq.all_brains', true), '');
begin
  perform set_config('hq.all_brains', 'on', true);
  perform public.tally_apply(array_agg(x.brain_id), array_agg(x.batch_id), array_agg(x.key), array_agg(-x.d))
    from (select q.brain_id, k.batch_id, k.key, count(*)::bigint as d
            from tally_old_queue q
            cross join lateral public.tally_queue_keys(q.state, q.kind, q.decision, q.payload) k
           where q.brain_id is not null
           group by 1, 2, 3) x;
  perform set_config('hq.all_brains', before, true);
  return null;
end $$;
create trigger tally_queue_erased after delete on queue_item
  referencing old table as tally_old_queue for each statement execute function tally_queue_erased();

create function tally_queue_changed() returns trigger language plpgsql security definer
  set search_path = pg_catalog, public, pg_temp as $$
declare
  before text := coalesce(current_setting('hq.all_brains', true), '');
begin
  perform set_config('hq.all_brains', 'on', true);
  perform public.tally_apply(array_agg(y.brain_id), array_agg(y.batch_id), array_agg(y.key), array_agg(y.d))
    from (select x.brain_id, x.batch_id, x.key, sum(x.d)::bigint as d
            from (select q.brain_id, k.batch_id, k.key, -1 as d
                    from tally_old_queue q
                    cross join lateral public.tally_queue_keys(q.state, q.kind, q.decision, q.payload) k
                   where q.brain_id is not null
                  union all
                  select q.brain_id, k.batch_id, k.key, 1
                    from tally_new_queue q
                    cross join lateral public.tally_queue_keys(q.state, q.kind, q.decision, q.payload) k
                   where q.brain_id is not null) x
           group by x.brain_id, x.batch_id, x.key
          having sum(x.d) <> 0) y;
  perform set_config('hq.all_brains', before, true);
  return null;
end $$;
create trigger tally_queue_changed after update on queue_item
  referencing old table as tally_old_queue new table as tally_new_queue
  for each statement execute function tally_queue_changed();

-- ---------- fill every Brain that exists ----------
select public.tally_rebuild(b.id) from brain b;
