// The meetings: the list, and one meeting whole. What was planned (points), talked (notes), decided and tasked, and what
// the meetings before left open. Notes, decisions and tasks of a meeting that are not shared are not asked for by their
// state here: the database does not show them to a customer at all (0110).

import type {
  HubDecision,
  HubMeeting,
  HubMeetingSearch,
  HubMeetingShort,
  HubMeetings,
} from "@hq/contracts";
import type { Tx } from "../tx.js";
import { type Names, names } from "./people.js";
import { FILE, type FileRow, fileOut, type TaskRow, tasksOut } from "./rows.js";
import { type HubTx, PRODUCT, rowsOf } from "./tx.js";

type PersonRow = Omit<HubMeetingShort["people"][number], "person"> & {
  their_person: string | null;
  our_person: string | null;
};
type MeetingRow = Omit<HubMeetingShort, "people"> & {
  started_at: string | null;
  ended_at: string | null;
  shared_at: string | null;
  shared_by: string | null;
  people: PersonRow[];
};

/** The meetings of `sql` ("where", "order by", "limit": a text of this folder), as short as a list shows them. */
async function meetingRows(tx: Tx, who: Names, sql: string, values: unknown[] = []) {
  const rows = await rowsOf<MeetingRow>(
    tx,
    `select m.id, m.no, m.title, ${PRODUCT}, m.starts_at, m.minutes, m.place, m.link, m.state, m.moved_from,
            m.note_state as notes, m.started_at, m.ended_at, m.shared_at, m.shared_by,
            (select n.text from hub_meeting_note n
              where n.meeting_id = m.id and n.topic is null
                and not exists (select from hub_meeting_note c where c.corrects = n.id)) as about,
            (select count(*) from hub_meeting_point q where q.meeting_id = m.id and q.removed_at is null) as points,
            (select count(*) from hub_decision d
              where d.meeting_id = m.id and d.removed_at is null
                and not exists (select from hub_decision c where c.corrects = d.id and c.removed_at is null)) as decisions,
            (select coalesce(json_agg(json_build_object('their_person', w.their_person, 'our_person', w.our_person,
                                                        'coming', w.coming, 'joined', w.joined)), '[]')
               from hub_meeting_person w where w.meeting_id = m.id and w.removed_at is null) as people
       from hub_meeting m left join customer_product p on p.id = m.product_id ${sql}`,
    values,
  );
  return rows.map((row) => ({
    ...row,
    people: who.inOrder(
      row.people.flatMap(({ their_person, our_person, ...p }) => {
        const person = who.of(their_person, our_person);
        return person ? [{ ...p, person }] : [];
      }),
    ),
  }));
}

/** The next planned meeting that is not over yet, for the main page. */
export async function nextMeeting(tx: Tx, who: Names): Promise<HubMeetingShort | null> {
  const [next] = await meetingRows(
    tx,
    who,
    `where m.state = 'planned' and m.starts_at + m.minutes * interval '1 minute' > now()
      order by m.starts_at, m.no limit 1`,
  );
  return next ?? null;
}

/** All of them, the newest start first. */
export async function meetings(tx: HubTx): Promise<HubMeetings> {
  return {
    meetings: await meetingRows(tx, await names(tx), "order by m.starts_at desc, m.no desc"),
  };
}

type Point = HubMeeting["points"][number];
type PointRow = Omit<Point, "by" | "file"> & {
  meeting: number;
  who: string;
  file: FileRow | null;
};

async function points(tx: Tx, who: Names, sql: string, values: unknown[]) {
  const rows = await rowsOf<PointRow>(
    tx,
    `select q.id, q.text, q.who, q.state, m.no as meeting,
            case when t.id is not null then json_build_object('no', t.no, 'starts_at', t.starts_at) end as moved_to,
            ${FILE} as file
       from hub_meeting_point q
       join hub_meeting m on m.id = q.meeting_id
       left join hub_meeting t on t.id = q.moved_to
       left join hub_file f on f.id = q.file_id and f.shown ${sql}`,
    values,
  );
  return rows.map(({ who: wrote, file, ...p }) => ({
    ...p,
    by: who.by(wrote),
    file: file && fileOut(file, who),
  }));
}

/** The decisions of one meeting, each with the stage it touches and the day it asked to move. */
const decisions = (tx: Tx, meetingId: string) =>
  rowsOf<HubDecision>(
    tx,
    `select d.id, d.no, d.text, d.reason, d.state, d.at, m.no as meeting,
            case when s.id is not null then json_build_object('no', s.no, 'name', s.name, 'product', p.product) end as stage,
            case when a.id is not null then json_build_object('to', a.day, 'state', a.state,
              -- The day that was agreed when it was asked: the newest first or accepted one by then.
              'from', coalesce((select x.day from hub_stage_date x
                                 where x.stage_id = a.stage_id and x.state in ('first', 'accepted')
                                   and coalesce(x.answered_at, x.at) <= a.at
                                 order by coalesce(x.answered_at, x.at) desc limit 1),
                               (select y.first from hub_stage_day y where y.stage_id = a.stage_id))) end as date
       from hub_decision d
       join hub_meeting m on m.id = d.meeting_id
       left join hub_stage s on s.id = d.stage_id
       left join customer_product p on p.id = s.product_id
       left join hub_stage_date a on a.id = d.date_id
      where d.meeting_id = $1 and not exists (select from hub_decision c where c.corrects = d.id)
      order by d.at, d.no`,
    [meetingId],
  );

const TASK = `t.id, t.no, t.text, t.their_person, t.our_person, t.due, t.done_at, t.done_by, m.no as meeting, r.no as request`;
const TASKS = `hub_task t join hub_meeting m on m.id = t.meeting_id left join hub_request r on r.id = t.request_id`;

/** What the meetings before this one left open. Null: there was none before it. */
async function lastTime(
  tx: Tx,
  who: Names,
  m: Pick<MeetingRow, "no" | "starts_at" | "started_at">,
): Promise<HubMeeting["last_time"]> {
  const at = [m.starts_at, m.no];
  const [last] = await rowsOf<{
    no: number;
    title: string;
    starts_at: string;
    notes: HubMeeting["notes"]["state"];
  }>(
    tx,
    `select no, title, starts_at, note_state as notes from hub_meeting
      where state = 'held' and (starts_at, no) < ($1::timestamptz, $2::int)
      order by starts_at desc, no desc limit 1`,
    at,
  );
  if (!last) return null;
  const before = `m.state = 'held' and m.note_state = 'shared' and (m.starts_at, m.no) < ($1::timestamptz, $2::int)`;
  // Still open when this one began: never talked about, or moved to this one or a later one. Done since counts as open.
  const open = await points(
    tx,
    who,
    `where ${before} and (q.state = 'open' or (q.state = 'moved' and t.starts_at >= $1::timestamptz))
      order by m.starts_at, m.no, q.ord, q.id`,
    at,
  );
  const tasks = await rowsOf<TaskRow>(
    tx,
    `select ${TASK} from ${TASKS}
      where ${before} and (t.done_at is null or t.done_at >= $3::timestamptz)
      order by m.starts_at, m.no, t.no`,
    [...at, m.started_at ?? m.starts_at],
  );
  return { ...last, points: open, tasks: tasksOut(tasks, who) };
}

/** One meeting whole, by its number. Null: this customer has no such meeting. */
export async function meeting(tx: HubTx, no: number): Promise<HubMeeting | null> {
  const who = await names(tx);
  const [m] = await meetingRows(tx, who, "where m.no = $1", [no]);
  if (!m) return null;
  const items = await rowsOf<HubMeeting["notes"]["items"][number]>(
    tx,
    `select n.id, n.topic, n.text, n.point_id as point from hub_meeting_note n
      where n.meeting_id = $1 and not exists (select from hub_meeting_note c where c.corrects = n.id)
      order by n.topic is not null, n.ord, n.id`,
    [m.id],
  );
  const tasks = await rowsOf<TaskRow>(
    tx,
    `select ${TASK} from ${TASKS} where t.meeting_id = $1 order by t.no`,
    [m.id],
  );
  const files = await rowsOf<FileRow>(
    tx,
    // A file that hangs on a point of the agenda stands there, not a second time.
    `select f.id, f.no, f.name, f.type, f.bytes, f.at, f.who as by from hub_file f
      where f.meeting_id = $1 and f.shown
        and not exists (select from hub_meeting_point q where q.meeting_id = $1 and q.file_id = f.id)
      order by f.no`,
    [m.id],
  );
  const [next] = await rowsOf<{ no: number; starts_at: string }>(
    tx,
    `select no, starts_at from hub_meeting
      where state = 'planned' and (starts_at, no) > ($1::timestamptz, $2::int)
        and starts_at + minutes * interval '1 minute' > now()
      order by starts_at, no limit 1`,
    [m.starts_at, m.no],
  );
  const { shared_at, shared_by, notes: state } = m;
  const planned = m.state === "planned";
  return {
    ...m,
    points: await points(tx, who, "where q.meeting_id = $1 order by q.ord, q.id", [m.id]),
    notes: { state, shared_at, shared_by: who.by(shared_by), items },
    decisions: await decisions(tx, m.id),
    tasks: tasksOut(tasks, who),
    files: files.map((f) => fileOut(f, who)),
    last_time: await lastTime(tx, who, m),
    next: next ?? null,
    // The database takes a point and a file for a planned meeting only (0110, 0112).
    can: { add_point: planned, add_file: planned },
  };
}

/**
 * The rule of the HQ's bar (apps/hq/src/ui/fold.ts) in SQL: capitals are small letters, and a Turkish letter is found by
 * its plain one, so "istanbul", "İstanbul" and "ISTANBUL" are the same word. It does not lean on the database's collation.
 */
const fold = (text: string) =>
  `lower(translate(normalize(${text}, NFC), 'İIıŞşĞğÜüÖöÇçÂâÎîÛû', 'iiissgguuooccaaiiuu'))`;

/**
 * A word in what was said and decided. Only shared notes: the database shows a customer no other, and the query says it
 * itself for our side, whom the rules of the rows do not hold. A decision's reason counts too, and is told when the word
 * stands there and not in the decision. `words` is a parameter, and is looked for as it stands: no sign in it means
 * anything.
 */
export async function search(tx: Tx, words: string): Promise<HubMeetingSearch> {
  const found = await rowsOf<HubMeetingSearch["found"][number]>(
    tx,
    `select json_build_object('no', m.no, 'title', m.title, 'starts_at', m.starts_at) as meeting,
            x.kind, x.topic, x.text,
            case when strpos(${fold("x.text")}, ${fold("$1::text")}) = 0 then x.reason end as reason
       from (select meeting_id, case when topic is null then 'summary' else 'note' end as kind, topic, text,
                    null::text as reason, concat_ws(' ', topic, text) as words, 1 as part, ord, id from hub_meeting_note n
              where removed_at is null and not exists (select from hub_meeting_note c where c.corrects = n.id)
             union all
             select meeting_id, 'decision', null, text, reason, concat_ws(' ', text, reason), 0, no, id from hub_decision d
              where removed_at is null and not exists (select from hub_decision c where c.corrects = d.id)) x
       join hub_meeting m on m.id = x.meeting_id and m.note_state = 'shared'
      where strpos(${fold("x.words")}, ${fold("$1::text")}) > 0
      order by m.starts_at desc, m.no desc, x.part, x.ord, x.id
      limit 30`,
    [words],
  );
  return { found };
}
