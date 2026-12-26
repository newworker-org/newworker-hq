// The results: what both sides agreed to measure, with every value, and the hours those measures turn into.

import type { HubMeasure, HubResults } from "@hq/contracts";
import { hoursOf } from "./hours.js";
import { type HubTx, PRODUCT, rowsOf } from "./tx.js";

export async function results(tx: HubTx): Promise<HubResults> {
  const measures = await rowsOf<HubMeasure>(
    tx,
    `select m.id, m.no, m.name, m.unit, m.goal, m.direction, m.every, ${PRODUCT}, m.source,
            case when m.times_a_week is not null
                 then json_build_object('times_a_week', m.times_a_week, 'minutes_each', m.minutes_each) end as saves,
            (select coalesce(json_agg(json_build_object('on', r.day, 'value', r.value) order by r.day), '[]')
               from hub_measure_reading r where r.measure_id = m.id) as values
       from hub_measure m left join customer_product p on p.id = m.product_id
      where m.removed_at is null order by m.no`,
  );
  const saving = measures.flatMap(({ no, name, product, values, saves }) =>
    saves ? [{ no, name, product: product?.product ?? null, values, ...saves }] : [],
  );
  return { measures, hours: hoursOf(saving) };
}
