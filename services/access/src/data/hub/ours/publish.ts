// Publishing (contracts/hub-ours-publish.ts): every draft of the customer is written into the rows its people read, in one
// transaction. An agreed day is never written: another day goes out as a question, and the database lets nobody but the
// customer answer it. No mail leaves from here.

import type { HubOursAsked, HubPerson } from "@hq/contracts";
import { names } from "../people.js";
import { rowsOf } from "../tx.js";
import { comparedDrafts, isOrdered, ORDERED, orders, seenNow } from "./changes.js";
import { type Draft, drop, oneAtATime, VALUE } from "./drafts.js";
import { OursRefused, type OursTx } from "./tx.js";

/** The columns of the words a change uses. What is not here is written on its own way. */
const COLUMNS: Record<string, Record<string, string>> = {
  hub_stage: {
    name: "name",
    approver: "approver",
    state: "state",
    reason: "reason",
    ready: "ready",
  },
  hub_delivery: { name: "name", state: "state", line: "line", link: "link" },
  hub_test: { sentence: "sentence", limit: "limit_value" },
  hub_system_access: { until: "until" },
};

/** Writes the words of a change into its row. The names of the columns are the ones above, the values are parameters. */
async function write(tx: OursTx, table: string, id: string, change: Draft["change"]) {
  const words = Object.entries(COLUMNS[table] ?? {}).filter(([word]) => word in change);
  if (words.length === 0) return;
  const sets = words.map(([, column], i) => `${column} = $${i + 2}`).join(", ");
  await tx.query(`update ${table} set ${sets} where id = $1`, [
    id,
    ...words.map(([word]) => change[word]),
  ]);
}

/** Behind all others for now: the order is written once at the end. */
const LAST = (table: string, parent: string) =>
  `(select coalesce(max(o.ord), 0) + 1 from ${table} o where o.${parent} = $3)`;

async function insertRow(tx: OursTx, { id, object, change }: Draft) {
  if (object === "stage") {
    await tx.query(
      `insert into hub_stage (id, customer_id, product_id, ord, name, approver)
       values ($1, $2, $3, ${LAST("hub_stage", "product_id")}, $4, $5)`,
      [id, tx.customerId, change.product_id, change.name, change.approver ?? null],
    );
    await tx.query(
      "insert into hub_stage_date (customer_id, stage_id, day, state) values ($1, $2, $3, 'first')",
      [tx.customerId, id, change.day],
    );
    // How far it is, and that it has begun, may stand in the same draft.
    await write(tx, "hub_stage", id, change);
  }
  if (object === "delivery")
    await tx.query(
      `insert into hub_delivery (id, customer_id, stage_id, ord, name, state, line, link)
       values ($1, $2, $3, ${LAST("hub_delivery", "stage_id")}, $4, coalesce($5, 'planned'), $6, $7)`,
      [
        ...[id, tx.customerId, change.stage_id, change.name],
        ...[change.state ?? null, change.line ?? null, change.link ?? null],
      ],
    );
  if (object === "test")
    await tx.query(
      `insert into hub_test (id, customer_id, stage_id, ord, sentence, limit_value)
       values ($1, $2, $3, ${LAST("hub_test", "stage_id")}, $4, $5)`,
      [id, tx.customerId, change.stage_id, change.sentence, change.limit ?? null],
    );
}

type Result = { day: string; passed: boolean; result: number | null; out_of: number | null };
const addResult = (tx: OursTx, test: string, r: Result) =>
  tx.query(
    `insert into hub_test_result (customer_id, test_id, day, passed, result, out_of) values ($1, $2, $3, $4, $5, $6)`,
    [tx.customerId, test, r.day, r.passed, r.result, r.out_of],
  );

/** What has no order and no stage: a value, the first day's note, who opens a system. */
async function writeOther(tx: OursTx, { object, object_id, change }: Draft) {
  if (object === "measure_value") {
    const [now] = await tx.query<{ id: string }>(VALUE, [change.measure_id, change.day]);
    await tx.query(
      `insert into hub_measure_value (customer_id, measure_id, day, value, corrects) values ($1, $2, $3, $4, $5)`,
      [tx.customerId, change.measure_id, change.day, change.value, now?.id ?? null],
    );
  }
  if (object === "letter") {
    await tx.query("update hub_letter set removed_at = now() where removed_at is null");
    await tx.query("insert into hub_letter (customer_id, text, signed_by) values ($1, $2, $3)", [
      ...[tx.customerId, change.text, change.signed_by],
    ]);
  }
  if (object === "system_access") {
    if (object_id !== null) return write(tx, "hub_system_access", object_id, change);
    await tx.query(
      `insert into hub_system_access (customer_id, our_person, product_id, system, may, since, stops)
       values ($1, $2, $3, $4, $5, $6, $7)`,
      [
        ...[tx.customerId, change.our_person ?? null, change.product_id ?? null],
        ...[change.system, change.may, change.since, change.stops ?? null],
      ],
    );
  }
}

/** Our open question about a day goes: it is taken back, or another day is asked in its place. */
const withdraw = (tx: OursTx, by: "id" | "stage_id", id: unknown) =>
  tx.query(`update hub_stage_date set state = 'withdrawn' where ${by} = $1 and state = 'asked'`, [
    id,
  ]);

const stageOf = (one: Draft) => one.change.stage_id as string;

async function writeAll(tx: OursTx, drafts: Draft[]) {
  const of = (object: Draft["object"], fresh?: boolean) =>
    drafts.filter(
      (one) => one.object === object && (fresh === undefined || (one.object_id === null) === fresh),
    );
  const order = await orders(tx, drafts);
  for (const one of of("stage_date", false)) await withdraw(tx, "id", one.object_id);
  for (const one of of("approval", false))
    await tx.query("update hub_approval set taken_back_at = now() where id = $1", [one.object_id]);

  const givenUp = new Set<string>();
  for (const object of ["stage", "delivery", "test"] as const) {
    const { table } = ORDERED[object];
    for (const one of of(object, true)) await insertRow(tx, one);
    for (const { object_id, change } of of(object, false)) {
      const id = object_id as string;
      if (change.state === "dropped") {
        // Last of all, because a stage that is given up is closed and nothing of it changes any more.
        givenUp.add(id);
        const { state: _, reason: __, ...rest } = change;
        await write(tx, table, id, rest);
      } else await write(tx, table, id, change);
    }
  }
  for (const { object, after } of order) {
    // In one statement: no two stages of a product may stand in one place, and that is asked at the end of it.
    await tx.query(
      `update ${ORDERED[object].table} t set ord = x.ord from unnest($1::uuid[]) with ordinality x (id, ord)
        where t.id = x.id and t.ord <> x.ord`,
      [after],
    );
  }
  for (const one of of("test")) {
    const result = one.change.result as Result | null | undefined;
    if (result) await addResult(tx, one.object_id ?? one.id, result);
  }
  // Taken out after its order was written, because it stood in it.
  for (const one of drafts)
    if (one.change.removed && isOrdered(one.object))
      await tx.query(`update ${ORDERED[one.object].table} set removed_at = now() where id = $1`, [
        one.object_id,
      ]);
  for (const object of ["measure_value", "letter", "system_access"] as const)
    for (const one of of(object)) await writeOther(tx, one);

  // The questions come last: whoever reads one finds everything it is about. A stage that is given up has none.
  const asks = [...of("approval", true), ...of("stage_date", true)];
  const asked = asks.filter((one) => !givenUp.has(stageOf(one)));
  for (const one of asked) {
    if (one.object === "approval")
      await tx.query("insert into hub_approval (customer_id, stage_id) values ($1, $2)", [
        ...[tx.customerId, stageOf(one)],
      ]);
    else {
      await withdraw(tx, "stage_id", stageOf(one));
      await tx.query(
        `insert into hub_stage_date (customer_id, stage_id, day, state, reason) values ($1, $2, $3, 'asked', $4)`,
        [tx.customerId, stageOf(one), one.change.day, one.change.reason],
      );
    }
  }
  for (const one of of("stage", false))
    if (one.change.state === "dropped")
      await write(tx, "hub_stage", one.object_id as string, {
        ...{ state: "dropped", reason: one.change.reason },
      });
  const unasked = asks.filter((one) => givenUp.has(stageOf(one))).map((one) => one.id);
  return { asked, unasked };
}

/** Who may answer these questions and can come in: the stage's approver, and whoever holds the direction there. */
async function whoSees(tx: OursTx, asked: Draft[]): Promise<HubOursAsked[]> {
  const rows = await rowsOf<{
    person: string;
    no: number;
    name: string;
    id: string;
    agreed: string;
  }>(
    tx,
    `select distinct w.person, s.no, s.name, s.id, y.agreed
       from hub_stage s join hub_stage_day y on y.stage_id = s.id
       join lateral (
         select s.approver as person
         union select unnest(array[d.their_person, d.their_deputy]) from customer_duty d
                where d.side = 'theirs' and d.topic = 'direction' and d.since <= current_date and coalesce(d.until >= current_date, true)
       ) w on w.person is not null
      where s.id = any($1::uuid[])
        and exists (select from customer_access a where a.their_person = w.person and a.hub and a.until is null)
      order by s.no`,
    [asked.map(stageOf)],
  );
  const who = await names(tx);
  const people = [...new Set(rows.map((one) => one.person))].map((id) => ({
    person: who.of(id) as HubPerson,
    things: rows
      .filter((one) => one.person === id)
      .flatMap(({ id: stage, no, name, agreed }) =>
        asked
          .filter((one) => stageOf(one) === stage)
          .map((one) => ({
            kind: one.object === "approval" ? ("approval" as const) : ("date" as const),
            on: { kind: "stage" as const, no, name },
            day: one.object === "approval" ? agreed : (one.change.day as string),
          })),
      ),
  }));
  return who.inOrder(people);
}

const end = (tx: OursTx, state: "published" | "clashed", ids: string[]) =>
  tx.query("update hub_draft set state = $2 where id = any($1::uuid[])", [ids, state]);

export const publishActs = {
  publish: async (tx: OursTx, { seen }: { seen: string }) => {
    await oneAtATime(tx);
    // The customer may be answering right now: their answer comes first, or waits until this is written.
    await tx.query("select 1 from hub_stage_date where state = 'asked' order by id for update");
    await tx.query(
      "select 1 from hub_approval where answer is null and taken_back_at is null order by id for update",
    );
    await tx.query("select 1 from hub_stage order by id for update");
    if ((await seenNow(tx)) !== seen) throw new OursRefused("changed_meanwhile");
    const { drafts, found } = await comparedDrafts(tx);
    if (drafts.length === 0) throw new OursRefused("nothing_to_publish");
    const clashed = found.flatMap(({ one, clash }) => (clash ? [one.id] : []));
    if (clashed.length > 0) {
      await end(tx, "clashed", clashed);
      return { ok: true as const, published: 0, clashed, asked: [] };
    }
    const { asked, unasked } = await writeAll(tx, drafts);
    await drop(tx, unasked);
    const done = drafts.map((one) => one.id).filter((id) => !unasked.includes(id));
    await end(tx, "published", done);
    return { ok: true as const, published: done.length, clashed, asked: await whoSees(tx, asked) };
  },
};
