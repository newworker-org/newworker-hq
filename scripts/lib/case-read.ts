// Puts a written-out case (services/access/src/data/customer/written.ts) into a database, with its own times and writers.
//
// It signs in as the owner of the tables: no service may set a time in the log, and nobody else can say "this is read
// back" (hq.customer_read_back, migration 0093). It only adds. A case that is here already is refused, never overwritten.
// The one line it writes itself says who read the case back, and when.

import { z } from "zod";
import { withClient } from "./db.js";

const id = z.guid();
const row = z.record(z.string(), z.unknown());
const written = z.strictObject({
  format: z.literal("case/1"),
  customer: id,
  product: id,
  versions: z.array(row.and(z.object({ id }))).min(1),
  case: row.and(z.object({ id, no: z.number() })),
  claims: z.array(row),
  ties: z.array(row),
  checks: z.array(row),
  scores: z.array(row),
  answers: z.array(row),
  answer_claims: z.array(row),
  states: z.array(row).min(1),
  log: z.array(row).min(1),
});

/** The parts that go into a table as they are, in an order in which every row finds what it points to. */
const PARTS = [
  ["claims", "case_claim"],
  ["ties", "case_claim_tie"],
  ["checks", "case_claim_check"],
  ["scores", "case_score"],
  ["answers", "case_score_answer"],
  ["answer_claims", "case_score_claim"],
  ["states", "case_state"],
] as const;

export async function readBack(url: string, text: string, who: string) {
  const w = written.parse(JSON.parse(text));
  return withClient(url, async (client) => {
    const put = (table: string, rows: unknown[]) =>
      client.query(
        `insert into ${client.escapeIdentifier(table)} select * from json_populate_recordset(null::${client.escapeIdentifier(table)}, $1::json)`,
        [JSON.stringify(rows)],
      );
    await client.query("begin");
    try {
      await client.query(
        `select set_config('hq.all_brains', 'on', true), set_config('hq.customer_read_back', 'on', true)`,
      );
      const there = async (sql: string, value: unknown) =>
        (await client.query<{ id: string }>(sql, [value])).rows.map((r) => r.id);
      const product = await there(
        "select customer_id as id from customer_product where id = $1",
        w.product,
      );
      if (product[0] !== w.customer)
        throw new Error("This customer or product is not here. Load it first: pnpm customer:load");
      if ((await there("select id from customer_case where id = $1", w.case.id)).length > 0)
        throw new Error(`Case ${w.case.id} is here already. Nothing was changed`);

      const known = await there(
        "select id from team_version where id = any($1::uuid[])",
        w.versions.map((v) => v.id),
      );
      const versions = w.versions.filter((v) => !known.includes(v.id));
      await put("team_version", versions);
      await put("customer_case", [w.case]);
      for (const [part, table] of PARTS) await put(table, w[part]);
      // Without "seq": the database gives each line its place, in the order of the file.
      await client.query(
        `insert into customer_log (id, customer_id, at, who, act, object, object_id, case_id, result, source, version_id, run_id, ms, cost_usd, test, corrects, ended_at)
         select l.id, l.customer_id, l.at, l.who, l.act, l.object, l.object_id, l.case_id, l.result, l.source, l.version_id, l.run_id, l.ms, l.cost_usd, l.test, l.corrects, l.ended_at
           from rows from (json_populate_recordset(null::customer_log, $1::json)) with ordinality as l order by l.ordinality`,
        [JSON.stringify(w.log)],
      );

      // From here on the database writes who and when again. The line hangs on the customer, not on the case, so the case
      // written out again is the same file.
      await client.query(
        "select set_config('hq.customer_read_back', '', true), set_config('hq.customer_who', $1, true)",
        [who],
      );
      await client.query(
        "insert into customer_log (customer_id, act, object, object_id) values ($1, 'read_back', 'case', $2)",
        [w.customer, w.case.id],
      );
      await client.query("commit");
      return { id: w.case.id, no: w.case.no, versions: versions.length, lines: w.log.length };
    } catch (cause) {
      await client.query("rollback");
      throw cause;
    }
  });
}
