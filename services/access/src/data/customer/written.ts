// A whole case as one file: its rows as they stand, with their own times and writers, the team's versions they name and
// the log. scripts/lib/case-read.ts puts it into another database. Everyone's machine is temporary, so until the live
// system holds cases, this file is what lasts.
//
// It is made in one statement, so it is one moment. The same case gives the same text, letter by letter, here and after
// it was read back: rows are in a fixed order, and times are written in UTC with all their digits. People stand in it by
// id only; their names are in the customer's own file. A page stands in it without its words, and a step of a run without
// what was said: those go after some days, and this file stays. So a run that was still open stands in it as one that
// ended, because nobody could go on with it from here.

import { type CustomerTx, refuse } from "./tx.js";

export const WRITTEN = "case/1";

export async function writeOut(tx: CustomerTx, caseId: string): Promise<string> {
  await tx.query("set local time zone 'UTC'");
  const rows = await tx.query<{ written: unknown }>(
    `with recursive used as (
       select v.id, v.made_from from customer_case c, team_version v where c.id = $1 and v.id in
         (select c.version_id union select version_id from case_claim where case_id = c.id
          union select version_id from case_score where case_id = c.id union select version_id from case_state where case_id = c.id
          union select version_id from case_run where case_id = c.id
          union select version_id from customer_log where case_id = c.id)
       union select v.id, v.made_from from used u join team_version v on v.id = u.made_from)
     select json_build_object(
              'format', $2::text,
              'customer', c.customer_id,
              'product', c.product_id,
              'versions', (select json_agg(v order by v.at, v.id) from team_version v where v.id in (select id from used)),
              'case', to_json(c),
              'claims', (select coalesce(json_agg(x order by x.no), '[]') from case_claim x where x.case_id = c.id),
              'ties', (select coalesce(json_agg(x order by x.at, x.id), '[]') from case_claim_tie x where x.case_id = c.id),
              'checks', (select coalesce(json_agg(x order by x.at, x.id), '[]') from case_claim_check x where x.case_id = c.id),
              'said', (select coalesce(json_agg(x order by x.no), '[]') from case_answer x where x.case_id = c.id),
              'scores', (select coalesce(json_agg(x order by x.n), '[]') from case_score x where x.case_id = c.id),
              'answers', (select coalesce(json_agg(x order by z.n, x.kind desc, x.key), '[]')
                            from case_score_answer x join case_score z on z.id = x.score_id where x.case_id = c.id),
              'answer_claims', (select coalesce(json_agg(x order by z.n, x.kind desc, x.key, x.claim_id), '[]')
                                  from case_score_claim x join case_score z on z.id = x.score_id where x.case_id = c.id),
              'pages', (select coalesce(json_agg(to_jsonb(x) - 'text' - 'beside' order by x.at, x.id), '[]') from case_page x where x.case_id = c.id),
              'runs', (select coalesce(json_agg(to_jsonb(x) || case when x.has_words then '{"has_words": false}' else '{}' end::jsonb
                                                    || case when x.ended_at is null then jsonb_build_object('state', 'stopped', 'reason', 'words_gone', 'detail', null, 'lease_until', null,
                                                         'ended_at', coalesce((select max(y.at) from case_step y where y.run_id = x.id), x.at)) else '{}' end order by x.at, x.id), '[]')
                         from case_run x where x.case_id = c.id),
              'steps', (select coalesce(json_agg(to_jsonb(y) - 'message' order by x.at, x.id, y.n), '[]') from case_run x join case_step y on y.run_id = x.id where x.case_id = c.id),
              'places', (select coalesce(json_agg(x order by x.at, x.id), '[]') from case_place x where x.case_id = c.id),
              'ideas', (select coalesce(json_agg(x order by x.at, x.run_id, x.no), '[]') from case_idea x where x.case_id = c.id),
              'gates', (select coalesce(json_agg(x order by x.at, x.id), '[]') from work_gate x where x.case_id = c.id),
              'states', (select json_agg(x order by x.at) from case_state x where x.case_id = c.id),
              'log', (select json_agg(to_jsonb(l) - 'seq' order by l.at, l.seq) from customer_log l where l.case_id = c.id)) as written
       from customer_case c where c.id = $1`,
    [caseId, WRITTEN],
  );
  if (!rows[0]) return refuse(`There is no such case: ${caseId}`);
  return `${JSON.stringify(rows[0].written, null, 1)}\n`;
}
