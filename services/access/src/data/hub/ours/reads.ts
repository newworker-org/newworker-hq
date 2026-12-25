// Our side's reads: the customer's own (../), and beside each what only we see.

import type {
  HubOursCustomers,
  HubOursFrame,
  HubOursHome,
  HubOursPeople,
  HubOursPlan,
  HubOursStage,
} from "@hq/contracts";
import type { DbPool } from "../../../platform/types.js";
import { everyCustomer, inCustomer } from "../../customer/tx.js";
import type { Tx } from "../../tx.js";
import { type HomeOf, home } from "../home.js";
import { people } from "../people.js";
import { plan, stage } from "../plan.js";
import { rowsOf } from "../tx.js";
import { marks } from "./marks.js";
import type { OursTx } from "./tx.js";
import { oursWaits } from "./waits.js";

export async function oursFrame(tx: OursTx): Promise<HubOursFrame> {
  const [row] = await rowsOf<Omit<HubOursFrame, "sides">>(
    tx,
    `select current_date as today, c.time_zone, n.short,
            json_build_object('name', c.name, 'mark', s.mark, 'first_day', c.first_day) as company,
            json_build_object('id', p.id, 'name', coalesce(o.name, p.name), 'title', o.title, 'side', 'ours',
                              'address_as', null) as me
       from customer c join customer_short_name n on n.customer_id = c.id and n.until is null
       join person p on p.id = $1 left join our_card o on o.person_id = p.id
       left join hub_settings s on s.customer_id = c.id`,
    [tx.me],
  );
  if (!row) throw new Error("the customer has no short name, or the reader is no person");
  return { ...row, sides: { hub: { waits: (await oursWaits(tx)).length }, panel: null } };
}

/**
 * The rows of hub_waits and hub_news as they are for the customer as a whole. Those two views ask who is signed in and
 * answer only their role (0111), so what they say is said here once more. hub-ours-reads.test.ts holds the two together.
 */
const OURS: HomeOf = {
  since: "date_trunc('second', now() - interval '7 days')",
  putAway: false,
  waits: `(
    select 'date' as kind, 'stage' as thing, s.no, s.name, s.product_id, d.at as since, null::date as due, y.agreed as from_day, d.day as to_day, d.reason
      from hub_stage_date d join hub_stage s on s.id = d.stage_id join hub_stage_day y on y.stage_id = s.id where d.state = 'asked'
    union all
    select 'approval', 'stage', s.no, s.name, s.product_id, a.at, y.agreed, null, null, null
      from hub_approval a join hub_stage s on s.id = a.stage_id join hub_stage_day y on y.stage_id = s.id
     where a.answer is null and a.taken_back_at is null
    union all
    select 'task', 'task', t.no, t.text, null, t.at, t.due, null, null, null
      from hub_task t left join hub_meeting m on m.id = t.meeting_id
     where t.their_person is not null and t.done_at is null and t.removed_at is null and (m.id is null or m.note_state = 'shared')
    union all
    select 'answer', 'request', r.no, r.title, r.product_id, coalesce((select max(l.at) from hub_request_line l where l.request_id = r.id), r.at), null, null, null, null
      from hub_request r where r.state = 'waits_for_you')`,
  news: `(
    select l.at, l.seq, w.kind, l.who, x.thing, x.no, x.name
      from customer_log l
      join (values
        ('approval', 'added', null, 'stage_asked'), ('approval', 'changed', 'sent_back', 'stage_sent_back'),
        ('stage', 'changed', 'done', 'stage_done'), ('stage', 'changed', 'dropped', 'stage_dropped'),
        ('stage_date', 'added', 'asked', 'date_asked'), ('stage_date', 'changed', 'accepted', 'date_accepted'), ('stage_date', 'changed', 'declined', 'date_declined'),
        ('meeting', 'added', 'planned', 'meeting_planned'), ('meeting', 'changed', 'moved', 'meeting_moved'),
        ('meeting', 'changed', 'cancelled', 'meeting_cancelled'), ('meeting', 'changed', 'notes_shared', 'notes_shared'),
        ('request', 'added', 'sent', 'request_sent'), ('request_line', 'added', 'ours', 'request_answered'), ('request', 'changed', 'done', 'request_done'),
        ('task', 'changed', 'done', 'task_done'), ('document', 'added', null, 'document_added'),
        ('file', 'added', 'shown', 'file_added'), ('file', 'changed', 'shown', 'file_added')
      ) w(object, act, result, kind) on w.object = l.object and w.act = l.act and (w.result is null or w.result = l.result)
      join (
        select 'stage' as object, s.id, 'stage' as thing, s.no, s.name from hub_stage s
        union all select 'approval', a.id, 'stage', s.no, s.name from hub_approval a join hub_stage s on s.id = a.stage_id where a.taken_back_at is null
        union all select 'stage_date', d.id, 'stage', s.no, s.name from hub_stage_date d join hub_stage s on s.id = d.stage_id
        union all select 'meeting', m.id, 'meeting', m.no, m.title from hub_meeting m
        union all select 'request', r.id, 'request', r.no, r.title from hub_request r
        union all select 'request_line', n.id, 'request', r.no, r.title from hub_request_line n join hub_request r on r.id = n.request_id
        union all select 'task', t.id, 'task', t.no, t.text from hub_task t left join hub_meeting m on m.id = t.meeting_id
          where t.removed_at is null and (m.id is null or m.note_state = 'shared')
        union all select 'document', p.id, 'document', p.no, p.title from hub_document p where p.removed_at is null
        union all select 'file', f.id, 'file', f.no, f.name from hub_file f
          where f.shown and f.request_id is null and not exists (select from hub_document p where p.file_id = f.id) and not exists (select from hub_delivery d where d.file_id = f.id)
            and not exists (select from hub_meeting_point q where q.file_id = f.id) and not exists (select from hub_request_line n where n.file_id = f.id)
      ) x on x.object = l.object and x.id = l.object_id)`,
};

export async function oursHome(tx: OursTx): Promise<HubOursHome> {
  const found = await home(tx, OURS);
  return { ...found, marks: { ...(await marks(tx, "all")), waits: await oursWaits(tx) } };
}

export async function oursPlan(tx: OursTx): Promise<HubOursPlan> {
  return { ...(await plan(tx)), marks: await marks(tx, "all") };
}

export async function oursStage(tx: OursTx, no: number): Promise<HubOursStage | null> {
  const found = await stage(tx, no);
  return found && { ...found, marks: await marks(tx, { stage: no }) };
}

export async function oursPeople(tx: OursTx): Promise<HubOursPeople> {
  return { ...(await people(tx)), marks: await marks(tx, "people") };
}

/** Every customer by name. The seal lets nobody look across them, so each is asked in a transaction of its own. */
export async function oursCustomers(pool: DbPool): Promise<HubOursCustomers> {
  const all = await Promise.all(
    (await everyCustomer(pool)).map((id) => inCustomer(pool, id, null, inShort)),
  );
  return { customers: all.flat().sort((a, b) => a.name.localeCompare(b.name, "tr")) };
}

const inShort = (tx: Tx) =>
  rowsOf<HubOursCustomers["customers"][number]>(
    tx,
    `select n.short, c.name, s.mark, c.state
       from customer c join customer_short_name n on n.customer_id = c.id and n.until is null
       left join hub_settings s on s.customer_id = c.id`,
  );
