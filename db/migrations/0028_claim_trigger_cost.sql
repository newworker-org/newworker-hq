set local hq.all_brains = 'on';
-- 0028 (contract PR 4, C13): the triggers on claim cost less on a large write.
--
-- Seen by T9b (queue-scale.test.ts, PR 214): a decide of 3,000 items writes 6,000 claims, and about 1.2 to 1.4 s of it was
-- the triggers on claim, whatever the row changed. Three changes, no table and no row changes:
--   1. claim_level runs only when a column it reads is written: brain_id, record_id, passage_id, about_id, to_id,
--      section_code, sensitivity_stated and sensitivity. Every path that moves a fact's level already writes
--      `set sensitivity = sensitivity` (0002, 0022), so it stays covered; a change of state or trust no longer reads the
--      record, the passage and the things again for each row. A level written by code is still ignored: a write of
--      sensitivity fires the trigger, which works the level out again.
--   2. tally_claim_keys loses its `set search_path`, which stopped PostgreSQL from inlining it. It is `language sql
--      immutable`, reads no table and calls no function of ours: its body is built-in text operators only, and no role
--      but the owner may call it (0021). Probe p75 names it as the one function without the fixed path; p477 holds why.
--   3. tally_claims_changed counts only the rows whose counted columns changed (brain_id, state, trust, kind,
--      section_code, change_kind, record_id, about_id). A row that changed none of them adds minus one and plus one to the same keys,
--      which summed to zero before: the result is the same, the work is not.

drop trigger claim_level on claim;
create trigger claim_level before insert or update of brain_id, record_id, passage_id, about_id, to_id, section_code,
                                                     sensitivity_stated, sensitivity on claim
  for each row execute function claim_level();

create or replace function tally_claim_keys(c_state text, c_trust text, c_kind text, c_area text, c_change text,
                                            c_in_batch boolean, c_type text)
  returns table (key text, in_batch boolean) language sql immutable parallel safe as $$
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

create or replace function tally_claims_changed() returns trigger language plpgsql security definer
  set search_path = pg_catalog, public, pg_temp as $$
declare
  before text := coalesce(current_setting('hq.all_brains', true), '');
begin
  perform set_config('hq.all_brains', 'on', true);
  -- One statement, run through `execute` so that it is planned at each call with the true sizes of the two
  -- transition tables. A plain statement in plpgsql keeps its first plan for the connection: when that was made for an
  -- update of one row, the join of old to new rows became a nested loop, and a later update of 5,000 rows (a file's
  -- level) took 5,000 x 5,000 steps. The text is fixed: no value is joined into it.
  execute $sql$
  select public.tally_apply(array_agg(y.brain_id), array_agg(y.batch_id), array_agg(y.key), array_agg(y.d))
    from (select x.brain_id, x.batch_id, x.key, sum(x.d)::bigint as d
            from (select c.brain_id, case when k.in_batch then r.batch_id end as batch_id, k.key, -1 as d
                    from tally_old_claims c
                    join tally_new_claims m on m.id = c.id
                     and (c.brain_id, c.state, c.trust, c.kind, c.section_code, c.change_kind, c.record_id, c.about_id)
                         is distinct from (m.brain_id, m.state, m.trust, m.kind, m.section_code, m.change_kind, m.record_id, m.about_id)
                    left join public.record r on r.id = c.record_id
                    left join public.thing t on t.id = c.about_id
                    cross join lateral public.tally_claim_keys(c.state, c.trust, c.kind, c.section_code, c.change_kind,
                                                                r.batch_id is not null, t.type_key) k
                  union all
                  select c.brain_id, case when k.in_batch then r.batch_id end, k.key, 1
                    from tally_new_claims c
                    join tally_old_claims o on o.id = c.id
                     and (c.brain_id, c.state, c.trust, c.kind, c.section_code, c.change_kind, c.record_id, c.about_id)
                         is distinct from (o.brain_id, o.state, o.trust, o.kind, o.section_code, o.change_kind, o.record_id, o.about_id)
                    left join public.record r on r.id = c.record_id
                    left join public.thing t on t.id = c.about_id
                    cross join lateral public.tally_claim_keys(c.state, c.trust, c.kind, c.section_code, c.change_kind,
                                                                r.batch_id is not null, t.type_key) k) x
           group by x.brain_id, x.batch_id, x.key
          having sum(x.d) <> 0) y
  $sql$;
  perform set_config('hq.all_brains', before, true);
  return null;
end $$;
