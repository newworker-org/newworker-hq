// A new customer with its whole plan, in one transaction or not at all: its name and short name, its first person, who
// answers for what on both sides, the products with their stages, deliveries and tests, the note and the settings.
//
// Nobody is invited by it and no mail leaves. The customer sees nothing until a founder invites somebody.

import type { HubPlanReply, hubNewCustomerBody, hubPlanBody } from "@hq/contracts";
import type { z } from "zod";
import { layPlan, yearsWithout } from "../../../customer/working-days.js";
import { normalEmail } from "../../../email.js";
import type { DbPool } from "../../../platform/types.js";
import { type CustomerTx, inCustomer } from "../../customer/tx.js";
import { type Tx, work } from "../../tx.js";
import { newestTemplates } from "./templates.js";

type Ask = z.output<typeof hubPlanBody>;
type New = z.output<typeof hubNewCustomerBody>;
type File = Awaited<ReturnType<typeof newestTemplates>>[number]["file"];

async function lay(tx: Tx, ask: Ask) {
  const templates = await newestTemplates(tx);
  const off = new Set(
    (
      await tx.query<{ day: string }>("select day::text from day_off where time_zone = $1", [
        ask.time_zone,
      ])
    ).map((row) => row.day),
  );
  const found = ask.products.map((one) => templates.find((t) => t.product === one.product));
  const days = layPlan(
    ask.start,
    ask.products.map((one, i) => ({
      start: one.start ?? null,
      stages: found[i]?.file.stages ?? [],
      end: !found[i] && one.end ? { name: one.stage ?? "", date: one.end } : null,
    })),
    off,
  );
  const products = days.map(({ start, stages }, i) => ({
    product: ask.products[i]?.product as string,
    n: found[i]?.n ?? null,
    start,
    stages: stages.map(
      (
        stage,
        s,
      ): (typeof stages)[number] & Omit<File["stages"][number], "name" | "working_days"> => ({
        ...stage,
        deliveries: found[i]?.file.stages[s]?.deliveries ?? [],
        tests: found[i]?.file.stages[s]?.tests ?? [],
      }),
    ),
  }));
  const all = days.flatMap(({ start, stages }) => [start, ...stages.map((s) => s.date)]);
  return { products, years_without: yearsWithout(all, off) };
}

/** What the plan would be. Writes nothing. */
export const planOf = (pool: DbPool, ask: Ask): Promise<HubPlanReply> =>
  work(pool, (tx) => lay(tx, ask));

/** It was not made, and nothing was written. */
class NotMade extends Error {
  constructor(readonly word: "short_taken" | "changed") {
    super(word);
  }
}

const TOPICS = ["direction", "daily"] as const;

async function write(tx: CustomerTx, me: string, body: New, email: string) {
  const { products } = await lay(tx, {
    ...body,
    products: body.products.map(({ n: _, ...p }) => p),
  });
  if (products.some((p, i) => p.n !== body.products[i]?.n)) throw new NotMade("changed");
  const id = tx.customerId;
  const one = async (sql: string, values: unknown[]) =>
    (await tx.query<{ id: string }>(`${sql} returning id::text`, values))[0]?.id as string;
  const said = (object: string, about: string | null, result: string | null = null) =>
    tx.query(
      "insert into customer_log (customer_id, act, object, object_id, result) values ($1, 'added', $2, $3, $4)",
      [id, object, about, result],
    );

  await tx.query("insert into customer (id, name, time_zone, first_day) values ($1, $2, $3, $4)", [
    ...[id, body.name, body.time_zone],
    products.map((p) => p.start).sort()[0],
  ]);
  await said("customer", id);
  const short = await tx.query(
    "insert into customer_short_name (short, customer_id) values ($1, $2) on conflict (short) do nothing returning short",
    [body.short, id],
  );
  if (short.length === 0) throw new NotMade("short_taken");
  await said("short_name", null, body.short);
  const person = await one(
    `insert into customer_person (customer_id, name, job_title, email, active_from) values ($1, $2, $3, $4, customer_day($5))`,
    [id, body.person.name, body.person.title, email, body.time_zone],
  );
  await said("person", person);
  // The first ones answer for everything until somebody else is named.
  for (const [side, theirs, ours] of [
    ["theirs", person, null],
    ["ours", null, me],
  ])
    for (const topic of TOPICS) {
      const duty = await one(
        `insert into customer_duty (customer_id, side, topic, their_person, our_person, since)
         values ($1, $2, $3, $4, $5, customer_day($6))`,
        [id, side, topic, theirs, ours, body.time_zone],
      );
      await said("duty", duty);
    }
  await tx.query("insert into hub_settings (customer_id) values ($1)", [id]);
  for (const p of products) {
    const product = await one(
      "insert into customer_product (customer_id, product, since) values ($1, $2, $3)",
      [id, p.product, p.start],
    );
    await said("product", product, p.n === null ? null : `template/${p.n}`);
    for (const [i, s] of p.stages.entries()) {
      const stage = await one(
        "insert into hub_stage (customer_id, product_id, ord, name) values ($1, $2, $3, $4)",
        [id, product, i + 1, s.name],
      );
      await tx.query(
        "insert into hub_stage_date (customer_id, stage_id, day, state) values ($1, $2, $3, 'first')",
        [id, stage, s.date],
      );
      await tx.query(
        `insert into hub_delivery (customer_id, stage_id, ord, name)
         select $1, $2, ord, name from unnest($3::text[]) with ordinality as d (name, ord)`,
        [id, stage, s.deliveries],
      );
      await tx.query(
        `insert into hub_test (customer_id, stage_id, ord, sentence, limit_value)
         select $1, $2, ord, sentence, bound from unnest($3::text[], $4::numeric[]) with ordinality as t (sentence, bound, ord)`,
        [id, stage, s.tests.map((t) => t.sentence), s.tests.map((t) => t.limit ?? null)],
      );
    }
  }
  await tx.query("insert into hub_letter (customer_id, text, signed_by) values ($1, $2, $3)", [
    ...[id, body.note, me],
  ]);
}

/** Null: made. Else the word that says why nothing was. */
export async function makeCustomer(
  pool: DbPool,
  me: string,
  body: New,
): Promise<null | "bad_request" | NotMade["word"]> {
  const email = normalEmail(body.person.email);
  if (!email) return "bad_request";
  try {
    await inCustomer(pool, crypto.randomUUID(), `ours:${me}`, (tx) => write(tx, me, body, email));
    return null;
  } catch (cause) {
    if (cause instanceof NotMade) return cause.word;
    throw cause;
  }
}
