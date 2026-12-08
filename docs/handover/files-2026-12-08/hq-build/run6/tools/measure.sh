#!/usr/bin/env bash
# Read-only measure of a run. Uses $DATABASE_URL (owner login). Fixed SELECTs only.
set -euo pipefail
: "${DATABASE_URL:?source an env file first}"
# The sealed tables show rows to the owner login only with hq.all_brains on; the session is read-only.
q() { PGOPTIONS="-c hq.all_brains=on -c default_transaction_read_only=on" psql "$DATABASE_URL" -X -v ON_ERROR_STOP=1 -P pager=off -c "$1"; }
echo "== model steps by worker and model (calls, tokens, dollars, seconds)"
q "select worker, coalesce(model,'-') as model, count(*) as calls,
     coalesce(sum(tokens_in),0) as tok_in, coalesce(sum(tokens_out),0) as tok_out,
     coalesce(sum(tokens_cache_read),0) as cache_read,
     coalesce(sum(coalesce(tokens_cache_write,0)+coalesce(tokens_cache_write_1h,0)),0) as cache_write,
     round(sum(cost_usd),4) as dollars,
     round(avg(ms)/1000.0,2) as avg_s, round(max(ms)/1000.0,2) as max_s
   from run_step where kind = 'model' group by worker, model order by worker, model"
echo "== all steps by kind and state"
q "select kind, state, count(*) from run_step group by 1,2 order by 1,2"
echo "== refused and failed steps"
q "select worker, kind, state, coalesce(reason,'-') as reason, left(coalesce(error,''),70) as error, count(*)
   from run_step where state in ('failed','blocked','skipped') and (kind = 'model' or state <> 'skipped')
   group by 1,2,3,4,5 order by count(*) desc limit 40"
echo "== tasks by worker and state (spent and held dollars)"
q "select worker, state, count(*), round(sum(spent_usd),4) as spent, round(sum(held_usd),4) as held
   from task group by 1,2 order by 1,2"
echo "== files by state"
q "select state, coalesce(meta->>'reason','-') as reason, count(*) from record
   where origin = 'upload' group by 1,2 order by 1,2"
echo "== uploads that did not become files"
q "select state, coalesce(reason,'-') as reason, count(*) from upload where state <> 'kept' group by 1,2 order by 1,2"
echo "== facts by state and trust"
q "select state, trust, count(*) from claim group by 1,2 order by 1,2"
echo "== Teklif 0001.pdf: kept, parsed, first fact"
q "with r as (select rec.id, coalesce(u.ended_at, rec.fetched_at) as kept
        from upload u join record rec on rec.id = u.record_id where u.name = 'Teklif 0001.pdf' order by u.made_at limit 1),
   p as (select max(s.at) as parsed from run_step s join task t on t.id = s.task_id join r on t.input->>'record_id' = r.id::text
         where s.worker = 'parser'),
   f as (select min(c.created_at) as first_fact from claim c join r on c.record_id = r.id)
   select r.kept, p.parsed, f.first_fact,
          round(extract(epoch from p.parsed - r.kept)::numeric,1) as kept_to_parsed_s,
          round(extract(epoch from f.first_fact - r.kept)::numeric,1) as kept_to_first_fact_s
   from r, p, f"
