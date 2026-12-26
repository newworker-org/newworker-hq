// The demo's agency in a test's own database: the hub's two invented customers, and for one of them the whole workspace
// that "pnpm demo" shows (scripts/demo/workspace.ts). So the tests read the same rows a person sees, and a story the demo
// can't tell any more fails here first.

import { expect } from "vitest";
import { MODELS, PRICED_AS } from "../../../../scripts/demo/models.js";
import { fillWorkspace } from "../../../../scripts/demo/workspace.js";
import { withClient } from "../../../../scripts/lib/db.js";
import { loadHubSamples } from "../../../../scripts/lib/hub-samples.js";
import { seedHubTemplates } from "../../../../scripts/lib/hub-templates.js";
import { readCaseRunConfig } from "../../src/case-run/config.js";
import { hubHarness } from "./hub-support.js";
import { asOwner, cookieFrom, OWNER_URL } from "./support.js";

export const TEAM = "/teams/marka-arastirma";
export const DERYA = "derya@ornek-ajans.example";
export const KEREM = "kerem@ornek-ajans.example";
export const NIL = "nil@ornek-ajans.example";
/** Of the other company. */
export const ORHAN = "orhan@ornek-uretim.example";

/** Changes who may open the workspace as the owner can, past the rules of the table: a test's own shortcut. */
export const workRole = (email: string, role: "manager" | "decider" | "viewer" | null) =>
  withClient(OWNER_URL, async (client) => {
    await client.query("begin");
    await client.query("set local hq.all_brains = 'on'");
    await client.query("alter table customer_access disable trigger user");
    const { rowCount } = await client.query(
      `update customer_access a set work_role = $2 from customer_person p
        where p.id = a.their_person and p.email = $1 and a.until is null`,
      [email, role],
    );
    await client.query("alter table customer_access enable trigger user");
    await client.query("commit");
    expect(rowCount).toBe(1);
  });

export async function agency() {
  await seedHubTemplates(OWNER_URL);
  await loadHubSamples(OWNER_URL);
  for (const [part, model] of Object.entries(MODELS))
    await asOwner(
      `insert into model_price (model, valid_from, usd_in, usd_out, usd_cache_read, usd_cache_write, usd_cache_write_1h)
       select $1, valid_from, usd_in, usd_out, usd_cache_read, usd_cache_write, usd_cache_write_1h
         from model_price where model = $2 on conflict do nothing`,
      [model, PRICED_AS[part as keyof typeof MODELS]],
    );
  const h = await hubHarness();
  await withClient(OWNER_URL, (client) =>
    fillWorkspace({
      ...{ client, pool: h.pool, models: MODELS },
      searchPriced: readCaseRunConfig().search.validFrom,
    }),
  );
  const enter = async (email: string) => {
    const reply = await h.signIn(email, await h.codeFor(email));
    expect(reply.status, reply.text).toBe(200);
    return { cookie: cookieFrom(reply.setCookie) as string, place: reply.json };
  };
  const get = (path: string, cookie: string | null, headers: Record<string, string> = {}) =>
    h.call(`/api/c/work${path}`, { cookie, headers });
  return { ...h, enter, get };
}
