set local hq.all_brains = 'on';
-- 0021 (contract PR 2, part 4): the counts of a Brain and of a batch, kept by the database as work lands.
--
-- Why: a review page and a Brain card must show counts in a fixed number of reads, however large a drop is.
-- Counting a Brain's facts or a batch's facts on every load grows with the drop. So the database keeps one small
-- row per count, like record_seen (0012), and code can never forget one.
--
-- What holds:
-- - tally (brain_id, batch_id, key, n): one row per count. batch_id null is the whole Brain. A missing row is
--   zero. The summary of a batch or a Brain is its rows, read in one keyed statement (about 60 rows at most).
-- - Only the database's functions write it. hq_app reads the Brain it named. hq_maint reads and deletes (erase).
--   hq_ingest and hq_share get nothing. The owner passes only with hq.all_brains on, like every sealed table.
-- - Statement-level triggers with transition tables on claim, record, thing and queue_item. Each statement works
--   out its changes grouped by (brain, batch, key), drops the zeros and applies them in one upsert ordered by
--   brain, batch (null first) and key, so two writers lock the rows in the same order.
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
-- Applies changes (which may be negative) in one upsert, ordered so two writers lock in the same order.
-- A row that does not exist and would go down is not made (it would be a drift; tally_rebuild repairs it).
-- A count never goes below zero. A key that does not fit the form of tally_key_form is dropped, here and in the rebuild.
create function tally_apply(brains uuid[], batches uuid[], keys text[], deltas bigint[]) returns void
  language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
declare
  before text := coalesce(current_setting('hq.all_brains', true), '');
begin
  perform set_config('hq.all_brains', 'on', true);
  with d as (
    select x.brain_id, x.batch_id, x.key, x.delta
      from unnest(brains, batches, keys, deltas) as x (brain_id, batch_id, key, delta)
     where x.delta <> 0 and x.brain_id is not null and x.key ~ '^[a-z_]+(:[A-Za-z0-9_-]+)*$'
     order by x.brain_id, x.batch_id nulls first, x.key)
  insert into public.tally as t (brain_id, batch_id, key, n)
  select d.brain_id, d.batch_id, d.key, greatest(d.delta, 0) from d
   where d.delta > 0
      or exists (select 1 from public.tally e
                  where e.brain_id = d.brain_id and e.batch_id is not distinct from d.batch_id and e.key = d.key)
  on conflict (brain_id, batch_id, key) do update
    set n = greatest(t.n + (select d2.delta from d d2
                             where d2.brain_id = excluded.brain_id and d2.batch_id is not distinct from excluded.batch_id
                               and d2.key = excluded.key), 0),
        updated_at = now();
  perform set_config('hq.all_brains', before, true);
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
  delete from public.tally where brain_id = of_brain;
  insert into public.tally (brain_id, batch_id, key, n)
    select c.brain_id, c.batch_id, c.key, c.n from public.tally_counts(of_brain) c
     order by c.brain_id, c.batch_id nulls first, c.key;
  perform set_config('hq.all_brains', before, true);
end $$;

revoke all on function tally_apply(uuid[], uuid[], text[], bigint[]) from public;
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
