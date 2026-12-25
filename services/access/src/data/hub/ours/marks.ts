// What only we see of a hub: changes that are not published, what is not shown yet, and our private notes.

import type { HubOursDraft, HubOursMarks, HubOursNote } from "@hq/contracts";
import { type Names, names } from "../people.js";
import { rowsOf } from "../tx.js";
import type { OursTx } from "./tx.js";

/** All of it, or what belongs to one page. */
export type Of = "all" | "people" | { stage: number };

/** The stage a draft stands in: its own row, the one its row hangs on, or the one a new row will hang on. */
const DRAFTS = `
  select d.id, d.object, d.object_id, d.change, d.was, d.state, d.who as by, d.at, s.no as stage
    from hub_draft d
    left join hub_stage s on s.id = case d.object
      when 'stage' then d.object_id
      when 'stage_date' then coalesce((select x.stage_id from hub_stage_date x where x.id = d.object_id), (d.change ->> 'stage_id')::uuid)
      when 'approval' then coalesce((select x.stage_id from hub_approval x where x.id = d.object_id), (d.change ->> 'stage_id')::uuid)
      when 'delivery' then coalesce((select x.stage_id from hub_delivery x where x.id = d.object_id), (d.change ->> 'stage_id')::uuid)
      when 'test' then coalesce((select x.stage_id from hub_test x where x.id = d.object_id), (d.change ->> 'stage_id')::uuid) end
   where d.state in ('waiting', 'clashed')`;

const NOTES = `
  select n.id, n.text, n.who as by, n.at, n.their_person as person, s.no as stage, m.no as meeting, r.no as request
    from hub_private_note n
    left join hub_stage s on s.id = n.stage_id
    left join hub_meeting m on m.id = n.meeting_id
    left join hub_request r on r.id = n.request_id
   where not exists (select from hub_private_note c where c.corrects = n.id)`;

const HIDDEN = `
  select 'meeting' as kind, m.no, m.title as name from hub_meeting m
   where m.state = 'held' and m.note_state <> 'shared'
  union all
  select 'file', f.no, f.name from hub_file f where not f.shown`;

export async function marks(tx: OursTx, of: Of, known?: Names): Promise<HubOursMarks> {
  const only = (all: string, people: string) =>
    of === "all" ? `(${all}) x` : `(${all}) x where ${of === "people" ? people : "x.stage = $1"}`;
  const values = typeof of === "object" ? [of.stage] : [];
  type Draft = Omit<HubOursDraft, "by" | "person"> & { by: string };
  const drafts = await rowsOf<Draft>(
    tx,
    `select * from ${only(DRAFTS, "x.object = 'system_access'")} order by x.at, x.id`,
    values,
  );
  type Note = Omit<HubOursNote, "by"> & { by: string };
  const notes = await rowsOf<Note>(
    tx,
    `select * from ${only(NOTES, "x.person is not null")} order by x.at desc, x.id`,
    values,
  );
  const hidden = of === "all" ? await rowsOf<HubOursMarks["hidden"][number]>(tx, HIDDEN) : [];
  const who = known ?? (await names(tx));
  const named = <T extends { by: string }>(one: T) => ({ ...one, by: who.by(one.by) });
  /** The one person a change names, of either side. */
  const personOf = ({ change }: Draft) => {
    const text = (value: unknown) => (typeof value === "string" ? value : null);
    return who.of(text(change.approver), text(change.our_person) ?? text(change.signed_by));
  };
  return {
    drafts: drafts.map((one) => ({ ...named(one), person: personOf(one) })),
    hidden,
    notes: notes.map(named),
  };
}
