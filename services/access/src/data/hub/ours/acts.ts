// What one of us does in a customer's hub (docs/contracts/api.md, "Our side of the hub"). The rules live in the database;
// this turns its refusal into the contract's word. Each part of our side keeps its acts in a file of its own and adds them
// to the list below: meetings.ts, setup.ts.

import type { HUB_OURS_ACTS, HubOursAct, HubOursRefusal } from "@hq/contracts";
import { meetingActs } from "./meetings.js";
import { setupActs } from "./setup.js";
import type { OursTx } from "./tx.js";

/** It was not done, and nothing was written. */
export class OursRefused extends Error {
  constructor(readonly word: HubOursRefusal) {
    super(`refused: ${word}`);
  }
}

type Body<A extends HubOursAct> = ReturnType<(typeof HUB_OURS_ACTS)[A]["body"]["parse"]>;
type Done<A extends HubOursAct> = ReturnType<(typeof HUB_OURS_ACTS)[A]["answer"]["parse"]>;
type Acts = { [A in HubOursAct]: (tx: OursTx, body: Body<A>) => Promise<Done<A>> };

/** What a text can hold that no column takes. A row that names something of nobody here (23503) is not there. */
const NOT_A_VALUE = new Set(["22003", "22007", "22008", "22021", "22P05"]);
export function refusalOfOurs(cause: unknown): HubOursRefusal | null {
  if (cause instanceof OursRefused) return cause.word;
  const { code = "" } = (cause ?? {}) as { code?: string };
  return code === "23503" ? "not_found" : NOT_A_VALUE.has(code) ? "bad_request" : null;
}

async function addNote(tx: OursTx, b: Body<"add_note">): Promise<Done<"add_note">> {
  const rows = await tx.query<{ id: string }>(
    `insert into hub_private_note (customer_id, text, their_person, stage_id, meeting_id, request_id, corrects)
     select $1, $2, $3, s.id, m.id, r.id, $7
       from (select) one left join hub_stage s on s.no = $4 left join hub_meeting m on m.no = $5 left join hub_request r on r.no = $6
      where (s.id is null) = ($4::int is null) and (m.id is null) = ($5::int is null) and (r.id is null) = ($6::int is null)
     returning id::text`,
    [tx.customerId, b.text, b.person, b.stage, b.meeting, b.request, b.corrects],
  );
  if (!rows[0]) throw new OursRefused("not_found");
  return { ok: true, id: rows[0].id };
}

export const oursActs: Acts = { add_note: addNote, ...meetingActs, ...setupActs };
export const isOursAct = (name: string): name is HubOursAct => Object.hasOwn(oursActs, name);
