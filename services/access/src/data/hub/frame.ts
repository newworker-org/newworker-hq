// The frame of the hub: whose hub it is, who is signed in, and how many things wait for them.

import type { HubFrame } from "@hq/contracts";
import type { Tx } from "../tx.js";

/** Today in this time zone, as YYYY-MM-DD. */
export const dayIn = (timeZone: string, at: Date) =>
  new Intl.DateTimeFormat("en-CA", { timeZone, dateStyle: "short" }).format(at);

/** The frame without the panel: what stands there is our side's to say (data/panel.ts). */
export async function frame(tx: Tx, now: Date): Promise<HubFrame> {
  const rows = await tx.query<{
    time_zone: string;
    company: HubFrame["company"];
    me: HubFrame["me"];
    waits: number;
  }>(
    `select c.time_zone,
            json_build_object('name', c.name, 'mark', s.mark, 'first_day', c.first_day) as company,
            json_build_object('id', p.id, 'name', p.name, 'title', p.job_title, 'side', 'theirs',
                              'address_as', p.address_as) as me,
            (select count(*)::int from hub_waits) as waits
       from customer c join customer_person p on p.id = hub_person()
       left join hub_settings s on s.customer_id = c.id`,
  );
  const row = rows[0];
  if (!row) throw new Error("the hub has no company or no person");
  const { time_zone, company, me, waits } = row;
  return {
    today: dayIn(time_zone, now),
    time_zone,
    company,
    me,
    sides: { hub: { waits }, panel: null },
  };
}
