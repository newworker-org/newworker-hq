// A company as it stands in every row, and the pictures of the companies.

import { COMPANY_LOGO_TYPES } from "@hq/contracts";
import type { CustomerTx } from "../customer/tx.js";

/** The address of a stored picture. The route is GET /api/c/work/logos/:id. */
const LOGO = (id: string) => `'/api/c/work/logos/' || ${id}`;

/** The face of the case "c", as JSON. Its newest logo counts. */
export const FACE = `json_build_object('no', c.no, 'name', c.name, 'sector', c.fields ->> 'sector',
  'logo', (select ${LOGO("l.id")} from company_logo l where l.customer_id = c.customer_id and l.case_id = c.id order by l.at desc limit 1))`;

/** The company's own logo, or null. */
export async function ownLogo(tx: CustomerTx): Promise<string | null> {
  const rows = await tx.query<{ logo: string }>(
    `select ${LOGO("l.id")} as logo from company_logo l where l.case_id is null order by l.at desc limit 1`,
  );
  return rows[0]?.logo ?? null;
}

export type Picture = {
  type: (typeof COMPANY_LOGO_TYPES)[number];
  bytes: Uint8Array;
  sha256: string;
};

/** A picture's bytes. The seal of the rows makes another company's answer like one that is not there. */
export async function picture(tx: CustomerTx, id: string): Promise<Picture | null> {
  const rows = await tx.query<Picture>(
    "select type, bytes, sha256 from company_logo where id::text = $1",
    [id],
  );
  const found = rows[0];
  return found && COMPANY_LOGO_TYPES.includes(found.type) ? found : null;
}
