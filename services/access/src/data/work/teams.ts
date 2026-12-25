// The teams of a workspace: each product that has a version, with the one in use. Its words, stages, gates and places come
// from that version's file (customer/work/), so nothing here names what a team does.

import { WORK_PRODUCTS, type WorkProduct } from "@hq/contracts";
import type { VersionFile } from "../../customer/forms.js";
import { type LineStage, stagesOf } from "../../customer/work/line.js";
import type { CustomerTx } from "../customer/tx.js";

export type Team = {
  key: string;
  productId: string;
  product: WorkProduct;
  version: { id: string; n: number; at: string; who: string };
  file: VersionFile;
  stages: LineStage[];
  /** What the agents may spend in a month, in dollars: the product's own limit. */
  monthUsd: number | null;
};

/** The version in use is the one loaded or published last. One made for a single run is never it. */
export async function loadTeams(tx: CustomerTx): Promise<Team[]> {
  const rows = await tx.query<
    Omit<Team, "product" | "version" | "stages"> & {
      product: string;
      id: string;
      n: number;
      at: string;
      who: string;
    }
  >(
    `select v.team as key, p.id::text as "productId", p.product, v.file, p.month_usd::float8 as "monthUsd",
            v.id::text, v.n, to_json(v.at) #>> '{}' as at, v.who
       from customer_product p
       join lateral (select id, team, n, at, who, file from team_version x
                      where x.product_id = p.id and not x.for_run order by x.at desc, x.n desc limit 1) v on true
      where p.state <> 'ended' order by p.since nulls last, p.id`,
  );
  return rows.map(({ id, n, at, who, product, ...t }) => ({
    ...t,
    // A team of agents is what newshift is: a product with a name of its own stands under it.
    product: WORK_PRODUCTS.find((p) => p === product) ?? "newshift",
    version: { id, n, at, who },
    stages: stagesOf(t.file.team),
  }));
}

export const refOf = (t: Team) => ({
  key: t.key,
  name: t.file.team.words.team,
  product: t.product,
});
