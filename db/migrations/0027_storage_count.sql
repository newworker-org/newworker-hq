set local hq.all_brains = 'on';
-- 0027 (contract PR 3, change 20): the bytes a Brain keeps, counted as work lands.
--
-- A new Brain-scope key, `storage:bytes`: the bytes of every record of the Brain that has a stored copy (`storage_key` set),
-- removed files included (their copy stays until the Brain is erased). The count is kept by the database like the others
-- (data.md, "Counts kept as work lands"): never summed on load. The allowance (50 GB) and the warning (80%) are in
-- values.ts; GET storage reads `tally_sum` and the upload calls refuse a file that would pass it (api.md, "Storage").
--
-- What changes: a new helper, the three record triggers (copied from 0021 and 0022, with one more branch for the
-- Brain-scope rows, `batch_id` empty) and tally_counts (copied from 0022, with the same branch). It ends with the recount
-- of every Brain, as 0021 did, so a Brain that already holds files starts with its true count.
-- The recount runs in the same transaction: writes to the counts wait until the migration ends. On a large Brain, run it
-- at a quiet hour.

-- A file with a stored copy counts its bytes in the Brain. A file with no stored copy, or none to count, counts nothing.
create function tally_record_brain_keys(r_storage_key text, r_bytes bigint)
  returns table (key text, n bigint) language sql immutable parallel safe
  set search_path = pg_catalog, public, pg_temp as $$
  select 'storage:bytes', r_bytes where r_storage_key is not null and coalesce(r_bytes, 0) > 0
$$;

create or replace function tally_records_added() returns trigger language plpgsql security definer
  set search_path = pg_catalog, public, pg_temp as $$
declare
  before text := coalesce(current_setting('hq.all_brains', true), '');
begin
  perform set_config('hq.all_brains', 'on', true);
  perform public.tally_apply(array_agg(x.brain_id), array_agg(x.batch_id), array_agg(x.key), array_agg(x.d))
    from (select s.brain_id, s.batch_id, s.key, sum(s.n)::bigint as d
            from (select r.brain_id, r.batch_id, k.key, k.n
                    from tally_new_records r
                    cross join lateral public.tally_record_keys(r.batch_id, r.state, r.bytes, r.pages) k
                  union all
                  select r.brain_id, null::uuid, k.key, k.n
                    from tally_new_records r
                    cross join lateral public.tally_record_brain_keys(r.storage_key, r.bytes) k) s
           group by 1, 2, 3) x;
  perform set_config('hq.all_brains', before, true);
  return null;
end $$;

create or replace function tally_records_erased() returns trigger language plpgsql security definer
  set search_path = pg_catalog, public, pg_temp as $$
declare
  before text := coalesce(current_setting('hq.all_brains', true), '');
begin
  perform set_config('hq.all_brains', 'on', true);
  perform public.tally_apply(array_agg(x.brain_id), array_agg(x.batch_id), array_agg(x.key), array_agg(-x.d))
    from (select s.brain_id, s.batch_id, s.key, sum(s.n)::bigint as d
            from (select r.brain_id, r.batch_id, k.key, k.n
                    from tally_old_records r
                    cross join lateral public.tally_record_keys(r.batch_id, r.state, r.bytes, r.pages) k
                  union all
                  select r.brain_id, null::uuid, k.key, k.n
                    from tally_old_records r
                    cross join lateral public.tally_record_brain_keys(r.storage_key, r.bytes) k) s
           group by 1, 2, 3) x;
  perform set_config('hq.all_brains', before, true);
  return null;
end $$;

create or replace function tally_records_changed() returns trigger language plpgsql security definer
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
                  -- the bytes of the stored copy count in the Brain, whatever the batch
                  select r.brain_id, null::uuid, k.key, -k.n
                    from tally_old_records r
                    cross join lateral public.tally_record_brain_keys(r.storage_key, r.bytes) k
                  union all
                  select r.brain_id, null::uuid, k.key, k.n
                    from tally_new_records r
                    cross join lateral public.tally_record_brain_keys(r.storage_key, r.bytes) k
                  union all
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
                   where k.in_batch and n.batch_id is not null
                  union all
                  -- the passages with personal data of a file that left a batch (minus) and entered one (plus)
                  select p.brain_id, o.batch_id, 'pii', -1
                    from tally_old_records o
                    join tally_new_records n on n.id = o.id and n.batch_id is distinct from o.batch_id
                    join public.passage p on p.record_id = o.id
                   where o.batch_id is not null
                     and case when jsonb_typeof(p.pii) = 'array' then jsonb_array_length(p.pii) > 0 else false end
                  union all
                  select p.brain_id, n.batch_id, 'pii', 1
                    from tally_old_records o
                    join tally_new_records n on n.id = o.id and n.batch_id is distinct from o.batch_id
                    join public.passage p on p.record_id = o.id
                   where n.batch_id is not null
                     and case when jsonb_typeof(p.pii) = 'array' then jsonb_array_length(p.pii) > 0 else false end) x
           group by x.brain_id, x.batch_id, x.key
          having sum(x.d) <> 0) y;
  perform set_config('hq.all_brains', before, true);
  return null;
end $$;

create or replace function tally_counts(of_brain uuid)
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
        select r.brain_id, null::uuid, k.key, k.n
          from public.record r
          cross join lateral public.tally_record_brain_keys(r.storage_key, r.bytes) k
         where r.brain_id = of_brain
        union all
        select t.brain_id, null::uuid, public.tally_thing_key(t.type_key, t.merged_into), 1::bigint
          from public.thing t where t.brain_id = of_brain
        union all
        select q.brain_id, k.batch_id, k.key, 1::bigint
          from public.queue_item q
          cross join lateral public.tally_queue_keys(q.state, q.kind, q.decision, q.payload) k
         where q.brain_id = of_brain
        union all
        select u.brain_id, u.batch_id, k.key, 1::bigint
          from public.upload u
          cross join lateral public.tally_upload_keys(u.state, u.reason) k
         where u.brain_id = of_brain
        union all
        select p.brain_id, r.batch_id, 'pii', 1::bigint
          from public.passage p join public.record r on r.id = p.record_id
         where p.brain_id = of_brain and r.batch_id is not null
           and case when jsonb_typeof(p.pii) = 'array' then jsonb_array_length(p.pii) > 0 else false end) s
     where s.key ~ '^[a-z_]+(:[A-Za-z0-9_-]+)*$'
     group by s.brain_id, s.batch_id, s.key
    having sum(s.n) > 0;
  perform set_config('hq.all_brains', before, true);
end $$;

-- Every Brain is counted again, so the key starts right for files already kept.
select public.tally_rebuild(b.id) from public.brain b;
