#!/usr/bin/env bash
# R4.1's paid run: the second reader on the invented fixture (fixture.sql), with the real model of the "check" route.
# Spends money: run it only with the lead's go and a cap (a run of five facts costs about a cent).
#
#   eval/denetle/run.sh            load the fixture into the local database "hq", run the Checker on both pages,
#                                  print each fact's label and verdict, and the run's cost in USD
#
# Needs the local database (scripts/db-local.sh start, pnpm db:migrate, db:seed, db:logins), the key in HQ_MODEL_KEY
# or ANTHROPIC_API_KEY, and ACCESS_DATABASE_URL (the hq_access login). The fixture is loaded once; run it again on a
# fresh database (pnpm db:reset) to repeat it. Nothing of it goes into the repository's history.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../.."
OWNER="${DATABASE_URL:-postgres://hq:hq@localhost:54329/hq}"
export ACCESS_DATABASE_URL="${ACCESS_DATABASE_URL:-postgres://hq_access:hq_access@localhost:54329/hq}"
psql "$OWNER" -q -v ON_ERROR_STOP=1 -f eval/denetle/fixture.sql
pnpm -s workers:sync
for record in 0000000d-0000-4000-8000-0000000000a1 0000000d-0000-4000-8000-0000000000a2; do
  pnpm -s engine:check "$record" --brain ornek-franchise-denetle --no-run
done
psql "$OWNER" -q -A -F ' | ' -c "begin; set local hq.all_brains = 'on';
  select short as fact, coalesce(check_verdict, 'none') as verdict, trust,
         coalesce(split_part(retired_reason, ' The model says: ', 1), '') as reason
    from claim where brain_id = '0000000d-0000-4000-8000-0000000000b1' order by id;
  select coalesce(sum(s.cost_usd), 0) as cost_usd from run_step s join task t on t.id = s.task_id
   where t.brain_id = '0000000d-0000-4000-8000-0000000000b1';
  commit;"
