// The templates a plan starts from (hub_template, 0109). A row is written once: a change is the next version, and a plan
// that was laid keeps what it has.
//
// Which version a plan was laid from is a line of the customer's log: the product, "added", with "template/<n>".

import type { HubTemplateFile, HubTemplates } from "@hq/contracts";
import type { DbPool } from "../../../platform/types.js";
import { asWriter, everyCustomer, inCustomer } from "../../customer/tx.js";
import { type Tx, work } from "../../tx.js";
import { rowsOf } from "../tx.js";

type Template = HubTemplates["templates"][number];

const NEWEST = `select t.product, t.n, t.file, t.who, t.at, min(t.at) over (partition by t.product) as first_at,
                       row_number() over (partition by t.product order by t.n desc) as back from hub_template t`;

/** The newest version of every product, without who uses it. */
export const newestTemplates = (tx: Tx) =>
  rowsOf<Omit<Template, "used">>(
    tx,
    `select t.product, t.n, t.file, t.at,
            case when p.id is not null then
              json_build_object('id', p.id, 'name', coalesce(o.name, p.name), 'title', o.title, 'side', 'ours') end as by
       from (${NEWEST}) t
       left join person p on t.who = 'ours:' || p.id::text left join our_card o on o.person_id = p.id
      where t.back = 1 order by t.first_at, t.product`,
  );

type Use = { product: string; n: number; short: string; name: string };
const usedHere = (tx: Tx) =>
  rowsOf<Use>(
    tx,
    `select distinct p.product, split_part(l.result, '/', 2)::int as n, s.short, c.name
       from customer_log l join customer_product p on p.id = l.object_id and p.state <> 'ended'
       join customer c on c.id = p.customer_id and c.state <> 'ended'
       join customer_short_name s on s.customer_id = c.id and s.until is null
      where l.object = 'product' and l.act = 'added' and l.result ~ '^template/[0-9]{1,6}$'`,
  );

/** The seal lets nobody look across customers, so each is asked in a transaction of its own. */
export async function templates(pool: DbPool): Promise<HubTemplates> {
  const newest = await work(pool, newestTemplates);
  const uses = (
    await Promise.all((await everyCustomer(pool)).map((id) => inCustomer(pool, id, null, usedHere)))
  ).flat();
  return {
    templates: newest.map((one) => {
      const mine = uses.filter((u) => u.product === one.product);
      const versions = [...new Set(mine.map((u) => u.n))].sort((a, b) => b - a);
      return {
        ...one,
        used: versions.map((n) => ({
          n,
          customers: mine
            .filter((u) => u.n === n)
            .map(({ short, name }) => ({ short, name }))
            .sort((a, b) => a.name.localeCompare(b.name, "tr")),
        })),
      };
    }),
  };
}

/** Saves a product's next version, and answers the one that stands now. Null: there is no such template. */
export function saveTemplate(
  pool: DbPool,
  me: string,
  { product, from, file }: { product: string; from: number; file: HubTemplateFile },
): Promise<number | null | "changed"> {
  return asWriter(pool, `ours:${me}`, async (tx) => {
    // One save of a product at a time: the version it was changed from is still the newest, or it is told.
    await tx.query("select pg_advisory_xact_lock(hashtext('hub_template/' || $1))", [product]);
    const [newest] = await tx.query<{ n: number; same: boolean }>(
      "select n, file = $2::jsonb as same from hub_template where product = $1 order by n desc limit 1",
      [product, JSON.stringify(file)],
    );
    if (!newest) return null;
    if (newest.same) return newest.n;
    if (newest.n !== from) return "changed";
    await tx.query("insert into hub_template (product, n, file) values ($1, $2, $3::jsonb)", [
      product,
      from + 1,
      JSON.stringify(file),
    ]);
    return from + 1;
  });
}
