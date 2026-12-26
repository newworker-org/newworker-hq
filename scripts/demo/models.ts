// The names of the made-up models, which stand on every piece of work of the invented customers, and their prices. No key
// and no provider belongs to them. The play that answers in their place is world.ts.

import { withClient } from "../lib/db.js";

/** One setup, under names no provider has: the page of a run names them. Each takes the price of a real one, for the count. */
export const SETUP = "deneme";
export const MODELS = {
  gather: "ornek-model-toplar",
  check: "ornek-model-denetler",
  write: "ornek-model-yazar",
};
export const PRICED_AS: Record<keyof typeof MODELS, string> = {
  gather: "claude-opus-5-6",
  check: "claude-sonnet-5-6",
  write: "claude-opus-5-6",
};

/** The made-up models cost what a real one of the same kind costs. */
export async function fillPrices(owner: string) {
  await withClient(owner, async (client) => {
    for (const [part, model] of Object.entries(MODELS))
      await client.query(
        `insert into model_price (model, valid_from, usd_in, usd_out, usd_cache_read, usd_cache_write, usd_cache_write_1h)
         select $1, valid_from, usd_in, usd_out, usd_cache_read, usd_cache_write, usd_cache_write_1h
           from model_price where model = $2 on conflict do nothing`,
        [model, PRICED_AS[part as keyof typeof MODELS]],
      );
  });
}
