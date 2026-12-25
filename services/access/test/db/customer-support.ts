// A made-up customer for a test: the one of test/fixtures/customer, under a name and ids of its own.

import { randomUUID } from "node:crypto";
import { join } from "node:path";
import type { CustomerFile } from "../../src/customer/forms.js";
import type { Customers } from "../../src/data/customer/index.js";
import { FIXTURES, version, yaml } from "../customer/sample.js";
import { inHq, unique } from "./support.js";

/** A customer of its own with the invented supplier team. "monthUsd": what its product may spend in a month. */
export async function makeCustomer(db: Customers, monthUsd: number | null = 1000) {
  let text = JSON.stringify(yaml(join(FIXTURES, "customer.yaml")));
  for (const id of new Set(text.match(/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/g)))
    text = text.replaceAll(id, randomUUID());
  const c: CustomerFile = { people: [], ...JSON.parse(text), short: unique() };
  for (const p of c.ours) p.email = `${unique()}@example.com`;
  for (const p of c.products) p.month_usd = monthUsd;
  const by = `ours:${c.ours[0]?.id}`;
  await inHq(c.ours);
  await db.load(c, by);
  const productId = c.products[0]?.id ?? "";
  const file = version();
  file.profile.customer = c.short;
  await db.loadTeam({ productId, folder: "2026-12-25-1", version: file, who: by });
  const newCase = async (name = `Örnek ${unique()}`, address: string | null = null) =>
    (await db.openCase({ productId, mode: "list", name, address, who: by })).id;
  /** Loads the customer again, with its products changed. */
  const load = (state: CustomerFile["state"], month_usd: number | null) =>
    db.load({ ...c, state, products: c.products.map((p) => ({ ...p, month_usd })) }, by);
  return { customer: c, by, productId, newCase, load };
}
