// What a plan of each product starts from, the first time: config/hub-templates.json into hub_template (pnpm db:seed,
// pnpm demo). From then on the templates are changed on their page in HQ, so a product that has one is left alone.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { hubTemplateFile } from "@hq/contracts";
import { z } from "zod";
import { CONFIG_DIR } from "./config.js";
import { withClient } from "./db.js";

const startFile = z.strictObject({
  templates: z.array(hubTemplateFile.extend({ product: z.string() })),
});

/** How many products got their first template. */
export async function seedHubTemplates(url: string): Promise<number> {
  const { templates } = startFile.parse(
    JSON.parse(readFileSync(join(CONFIG_DIR, "hub-templates.json"), "utf8")),
  );
  return withClient(url, async (client) => {
    let added = 0;
    await client.query("begin");
    try {
      await client.query(
        "select set_config('hq.all_brains', 'on', true), set_config('hq.customer_who', 'rule:start', true)",
      );
      for (const { product, ...file } of templates) {
        const { rowCount } = await client.query(
          `insert into hub_template (product, n, file) select $1, 1, $2::jsonb
            where not exists (select from hub_template where product = $1)`,
          [product, JSON.stringify(file)],
        );
        added += rowCount ?? 0;
      }
      await client.query("commit");
      return added;
    } catch (cause) {
      await client.query("rollback");
      throw cause;
    }
  });
}
