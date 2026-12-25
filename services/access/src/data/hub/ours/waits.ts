// What waits for one of us in a customer's hub, and what waits for somebody of the customer, as we see it.

import type { HubOursWait } from "@hq/contracts";
import { rowsOf } from "../tx.js";
import type { OursTx } from "./tx.js";

/** Two weeks without anybody of the customer here is worth a call. */
const AWAY = "interval '14 days'";

/** One row a thing. A stage that came back is said once, as such, also when its day has passed. */
const OURS = `
  select 'late' as kind, 'stage' as thing, s.no, s.name, s.product_id, y.agreed as day, null::timestamptz as at
    from hub_stage s join hub_stage_day y on y.stage_id = s.id
   where s.state in ('planned', 'working') and y.agreed < current_date and y.asked is null
     and not exists (select from sent_back b where b.stage_id = s.id)
  union all
  select 'answer', 'request', r.no, r.title, r.product_id, null, r.answer_due
    from hub_request r where r.first_answer_at is null and r.state <> 'done'
  union all
  select 'sent_back', 'stage', s.no, s.name, s.product_id, y.agreed, b.answered_at
    from sent_back b join hub_stage s on s.id = b.stage_id join hub_stage_day y on y.stage_id = s.id
  union all
  select 'no_meeting', null, null, null, null, null, (select max(m.starts_at) from hub_meeting m where m.state = 'held')
    from customer c
   where c.state = 'active' and exists (select from hub_stage s where s.state not in ('done', 'dropped'))
     and not exists (select from hub_meeting m where m.state = 'planned' and m.starts_at + m.minutes * interval '1 minute' > now())
  union all
  select 'away', null, null, null, null, null, v.last
    from customer c, lateral (select max(h.seen_at) as last from hub_visit h) v
   where c.state = 'active' and coalesce(v.last, '-infinity') < now() - ${AWAY}
     and exists (select from customer_access a where a.hub and a.until is null and a.since < now() - ${AWAY})`;

/** The work went back to a stage whose newest question was answered with a correction. */
const SENT_BACK = `
  select s.id as stage_id, a.answered_at from hub_stage s
    join lateral (select x.answer, x.answered_at from hub_approval x
                   where x.stage_id = s.id and x.taken_back_at is null order by x.at desc limit 1) a on true
   where s.state = 'working' and a.answer = 'sent_back'`;

export const oursWaits = (tx: OursTx): Promise<HubOursWait[]> =>
  rowsOf(
    tx,
    `with sent_back as (${SENT_BACK}), w as (${OURS})
     select w.kind, case when w.no is not null then json_build_object('kind', w.thing, 'no', w.no, 'name', w.name) end as on,
            case when p.id is not null then json_build_object('id', p.id, 'product', p.product, 'line', p.line) end as product,
            w.day, w.at
       from w left join customer_product p on p.id = w.product_id
      order by array_position(array['late', 'answer', 'sent_back', 'no_meeting', 'away'], w.kind), w.day, w.at, w.no`,
  );
