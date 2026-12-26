// Puts a written-out case (services/access/src/data/customer/written.ts) into a database, with its own times and writers.
//
// It signs in as the owner of the tables: no service may set a time in the log, and nobody else can say "this is read
// back" (hq.customer_read_back, migration 0093). It only adds. A case that is here already is refused, never overwritten.
// The one line it writes itself says who read the case back, and when.
//
// Every machine counts from 1, so a number can be taken here: of the case, or of a version it used. Then it gets the next
// free one. A number is only a place in one database, and everything points at ids.

import { randomUUID } from "node:crypto";
import type pg from "pg";
import { z } from "zod";
import { withClient } from "./db.js";

const id = z.guid();
const row = z.record(z.string(), z.unknown());
const written = z.strictObject({
  format: z.literal("case/1"),
  customer: id,
  product: id,
  versions: z.array(row.and(z.object({ id, n: z.number() }))).min(1),
  case: row.and(z.object({ id, no: z.number(), address_key: z.string().nullable() })),
  claims: z.array(row),
  ties: z.array(row),
  checks: z.array(row),
  /** Every answer as it was handed in. A file from before migration 0097 has none. */
  said: z.array(row).optional(),
  scores: z.array(row),
  answers: z.array(row),
  answer_claims: z.array(row),
  /** The pages it read, without their words. A file from before migration 0100 has none. */
  pages: z.array(row).optional(),
  /** Its runs and their steps, without what was said. A file from before migration 0101 has none. */
  runs: z.array(row).optional(),
  steps: z.array(row).optional(),
  /** The gates that asked a person. A file from before migration 0115 has none. */
  gates: z.array(row).optional(),
  /** What became of each place, and its ideas. A file from before migration 0116 has none. */
  places: z.array(row).optional(),
  ideas: z.array(row).optional(),
  states: z.array(row).min(1),
  log: z.array(row).min(1),
});

/** The parts that go into a table as they are, in an order in which every row finds what it points to. */
const PARTS = [
  ["claims", "case_claim"],
  ["ties", "case_claim_tie"],
  ["checks", "case_claim_check"],
  ["said", "case_answer"],
  ["scores", "case_score"],
  ["answers", "case_score_answer"],
  ["answer_claims", "case_score_claim"],
  ["pages", "case_page"],
  ["runs", "case_run"],
  ["steps", "case_step"],
  ["gates", "work_gate"],
  ["places", "case_place"],
  ["ideas", "case_idea"],
  ["states", "case_state"],
] as const;

/** Their own numbers while all of them are free here. Otherwise the next free ones, in the same order. */
function numbers(own: number[], taken: number[]): number[] {
  if (!own.some((n) => taken.includes(n))) return own;
  const last = taken.reduce((a, b) => Math.max(a, b), 0);
  return own.map((_, i) => last + 1 + i);
}

/**
 * The answers of a file that kept only those behind each score: the ones of its last score that name a claim, by whoever
 * wrote the newest of those claims. A line without a claim was the score's own.
 */
function saidBefore(w: z.infer<typeof written>): z.infer<typeof row>[] {
  const last = w.scores.at(-1)?.id;
  const numbers = new Map(w.claims.map((c, i) => [c.id, i]));
  return w.answers
    .filter((a) => a.score_id === last)
    .flatMap((a) => {
      const on = w.answer_claims
        .filter((x) => x.score_id === last && x.kind === a.kind && x.key === a.key)
        .map((x) => numbers.get(x.claim_id) ?? 0)
        .toSorted((x, y) => x - y)
        .map((i) => w.claims[i]);
      const newest = on.at(-1);
      if (!newest) return [];
      const { customer_id, case_id, kind, key, said, why } = a;
      const { who, at } = newest;
      return [
        { customer_id, case_id, kind, key, said, why, claims: on.map((c) => c?.id), who, at },
      ];
    })
    .map((a, i) => ({ ...a, id: randomUUID(), no: i + 1 }));
}

/** loadTeam says the same of a version that comes in by itself. "Newest" is what newestVersion() takes. */
async function everyCaseFits(client: pg.Client, productId: string, caseId: string) {
  const { rows } = await client.query<{ no: number; mine: boolean; what: string; n: number }>(
    `select c.no, c.id = $2 as mine, u.what || ' "' || u.key || '"' as what, v.n
       from (select n, file -> 'team' as team from team_version where product_id = $1 and not for_run order by at desc, n desc limit 1) v,
            customer_case c join case_state s on s.case_id = c.id and s.until is null,
            lateral (values ('state', s.state, v.team -> 'states'), ('mode', c.mode, v.team -> 'modes')) u (what, key, known)
      where c.product_id = $1 and not jsonb_path_exists(u.known, '$[*] ? (@.key == $key)', jsonb_build_object('key', u.key))
      order by mine desc, c.no`,
    [productId, caseId],
  );
  if (rows.length > 0)
    throw new Error(
      rows
        .map(
          ({ no, mine, what, n }) =>
            `${mine ? "This case would stand" : `Case ${no} here stands`} in the ${what}, which the newest team here, version ${n}, does not know`,
        )
        .concat("Nothing was changed")
        .join(". "),
    );
}

export async function readBack(url: string, text: string, who: string) {
  const w = written.parse(JSON.parse(text));
  w.said ??= saidBefore(w);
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

      // Whoever opens a case or loads a team of this product now waits, so no number is given twice.
      await client.query("select 1 from customer_product where id = $1 for update", [w.product]);
      const cases = await client.query<{ id: string; no: number; address_key: string | null }>(
        "select id, no, address_key from customer_case where product_id = $1",
        [w.product],
      );
      const twin = cases.rows.find(
        (c) => c.address_key !== null && c.address_key === w.case.address_key,
      );
      if (twin)
        throw new Error(
          `This address has a case already: case ${twin.no}, ${twin.id}. Nothing was changed`,
        );
      const [no = w.case.no] = numbers(
        [w.case.no],
        cases.rows.map((c) => c.no),
      );

      const loaded = await client.query<{ id: string; n: number }>(
        "select id, n from team_version where product_id = $1",
        [w.product],
      );
      const added = w.versions.filter((v) => !loaded.rows.some((l) => l.id === v.id));
      const own = added.filter((v) => v.for_run !== true);
      const ns = numbers(
        own.map((v) => v.n),
        loaded.rows.map((l) => l.n),
      );
      const placed = new Map(loaded.rows.map((l) => [l.id, l.n]));
      for (const [i, v] of own.entries()) placed.set(v.id, ns[i] ?? v.n);
      // A run's own version carries the number of the one it was made from. A file of before 0115 says nothing of it.
      const versions = added.map((v) => ({
        ...v,
        n: placed.get(v.for_run === true ? String(v.made_from) : v.id) ?? v.n,
        for_run: v.for_run ?? false,
      }));
      await put("team_version", versions);
      await put("customer_case", [{ ...w.case, no }]);
      // A run keeps its number while that is free here. Otherwise the database gives it the next one.
      const runs = await client.query<{ no: number }>(
        "select no from case_run where customer_id = $1",
        [w.customer],
      );
      const clash = runs.rows.some((r) => w.runs?.some((own) => own.no === r.no));
      if (clash) w.runs = w.runs?.map((own) => ({ ...own, no: null }));
      for (const [part, table] of PARTS) await put(table, w[part] ?? []);
      await everyCaseFits(client, w.product, w.case.id);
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
      return {
        ...{ id: w.case.id, no, was: w.case.no },
        ...{ versions: versions.length, renumbered: versions.some((v, i) => v.n !== added[i]?.n) },
        lines: w.log.length,
      };
    } catch (cause) {
      await client.query("rollback");
      throw cause;
    }
  });
}
