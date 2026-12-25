// The frame of the hub: whose hub it is, who is signed in, and how many things wait for them.

import type { HubFrame } from "@hq/contracts";
import type { Tx } from "../tx.js";
import { rowsOf } from "./tx.js";

/** The frame without the panel: what stands there is our side's to say (data/panel.ts). */
export async function frame(tx: Tx): Promise<HubFrame> {
  const rows = await rowsOf<Omit<HubFrame, "sides"> & { waits: number }>(
    tx,
    `select current_date as today, c.time_zone,
            json_build_object('name', c.name, 'mark', s.mark, 'first_day', c.first_day) as company,
            json_build_object('id', p.id, 'name', p.name, 'title', p.job_title, 'side', 'theirs',
                              'address_as', p.address_as) as me,
            (select count(*) from hub_waits) as waits
       from customer c join customer_person p on p.id = hub_person()
       left join hub_settings s on s.customer_id = c.id`,
  );
  if (!rows[0]) throw new Error("the hub has no company or no person");
  const { waits, ...frame } = rows[0];
  return { ...frame, sides: { hub: { waits }, panel: null } };
}
