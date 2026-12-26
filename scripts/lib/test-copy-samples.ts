// The invented customers of the test copy: an agency at work, a studio on its first day, and a maker who has only the hub.
// They are the ones of "pnpm demo" (scripts/demo). Only their data comes here: the demo's played model and web stay on a
// machine of ours (scripts/demo/guard.ts).
//
// One real person looks at all of them. An address belongs to one sign-in, so each invented person gets an address of
// its own in the same mailbox: name+kerem@… Mail programs that know this put all of them into the inbox of name@…

import type pg from "pg";
import { readCaseRunConfig } from "../../services/access/src/case-run/config.js";
import { nodePool } from "../../services/access/src/platform/node.js";
import { fillPrices, MODELS } from "../demo/models.js";
import { NEW_COMPANY } from "../demo/new-company.js";
import { fillWorkspace } from "../demo/workspace.js";
import { withClient } from "./db.js";
import { loadHubSamples } from "./hub-samples.js";
import { seedHubTemplates } from "./hub-templates.js";

/** name@place and "kerem": name+kerem@place. */
export function plus(address: string, word: string): string {
  const at = address.lastIndexOf("@");
  const name = address.slice(0, at);
  return `${name}${name.includes("+") ? "." : "+"}${word}${address.slice(at)}`;
}

/** Whose sign-in stands behind each invented person. No word: the address itself. */
export const LOOKS_AS = [
  ["derya@ornek-ajans.example", null],
  ["kerem@ornek-ajans.example", "kerem"],
  ["nil@ornek-ajans.example", "nil"],
  [NEW_COMPANY.person.email, "ilkgun"],
  ["orhan@ornek-uretim.example", "hub"],
] as const;

/** Loads the invented customers once and points their sign-ins at the person. Returns whether they were new. */
export async function fillSamples(
  owner: string,
  access: string,
  person: string,
): Promise<"loaded" | "there"> {
  // The owner is held to the seal too, on a server where it may not skip row rules.
  const asOwner = <T>(work: (c: pg.Client) => Promise<T>) =>
    withClient(owner, async (c) => {
      await c.query("begin");
      await c.query("select set_config('hq.all_brains', 'on', true)");
      const done = await work(c);
      await c.query("commit");
      return done;
    });
  const { rows: shorts } = await asOwner((c) =>
    c.query("select short from customer_short_name where short = any($1::text[])", [
      ["ornek-ajans", NEW_COMPANY.short],
    ]),
  );
  if (shorts.length === 1)
    throw new Error("The invented customers are half there. Empty the database and deploy again");
  if (shorts.length === 0) {
    await seedHubTemplates(owner);
    await fillPrices(owner);
    await loadHubSamples(owner);
    const pool = nodePool(access, () => {});
    try {
      await withClient(owner, (client) =>
        fillWorkspace({
          ...{ client, pool, models: MODELS, ended: true },
          searchPriced: readCaseRunConfig().search.validFrom,
        }),
      );
    } finally {
      await pool.end();
    }
  }
  await asOwner(async (c) => {
    for (const [invented, word] of LOOKS_AS) {
      const { rowCount } = await c.query(
        `update person p set email = $2 from customer_access a, customer_person t
          where t.email = $1 and a.their_person = t.id and a.customer_id = t.customer_id and a.person_id = p.id`,
        [invented, word === null ? person : plus(person, word)],
      );
      if (rowCount !== 1) throw new Error("An invented person has no sign-in");
    }
  });
  return shorts.length === 0 ? "loaded" : "there";
}
