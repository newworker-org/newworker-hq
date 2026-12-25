// The main page: the products, the next meeting, what waits, the hours given back, and what is new. One query a part, so
// ten products cost as many as one (docs/contracts/data.md, "The hub").

import type { HubHome, HubMeetingShort, HubNews, HubWait } from "@hq/contracts";
import { hoursOf, type SavingMeasure } from "./hours.js";
import { type Names, names } from "./people.js";
import { products } from "./plan.js";
import { type HubTx, rowsOf } from "./tx.js";

/** The most lines of news one answer holds: a first visit months after the start would bring them all. */
const NEWS_MOST = 50;

const PRODUCT = `case when p.id is not null then json_build_object('id', p.id, 'product', p.product, 'line', p.line) end as product`;

/** Where the parts that are not the same for both sides come from, as SQL of this folder. */
export type HomeOf = {
  /** Since when the news are new, as a value. */
  since: string;
  /** Rows of the shape of hub_waits, and of hub_news. */
  waits: string;
  news: string;
  /** The letter goes once its reader has put it away. */
  putAway: boolean;
};
const THEIRS: HomeOf = {
  // The home page is where the news are read, so opening it is the visit. Half an hour without it ends one (0111).
  since: "hub_seen()",
  waits: "hub_waits",
  // Not what the reader did: they know.
  news: "(select * from hub_news where who <> 'theirs:' || hub_person())",
  putAway: true,
};

export async function home(tx: HubTx, of: HomeOf = THEIRS): Promise<HubHome> {
  const since =
    (await rowsOf<{ since: string | null }>(tx, `select ${of.since} as since`))[0]?.since ?? null;
  const who = await names(tx);
  return {
    products: await products(tx, who),
    next_meeting: await nextMeeting(tx, who),
    waits: await waits(tx, of),
    hours: hoursOf(await saving(tx)),
    news: { since, lines: await news(tx, of, who, since) },
    letter: await letter(tx, of, who),
  };
}

async function nextMeeting(tx: HubTx, who: Names): Promise<HubMeetingShort | null> {
  type Row = Omit<HubMeetingShort, "people"> & {
    people: (Omit<HubMeetingShort["people"][number], "person"> & {
      their_person: string | null;
      our_person: string | null;
    })[];
  };
  const row = (
    await rowsOf<Row>(
      tx,
      `select m.id, m.no, m.title, ${PRODUCT}, m.starts_at, m.minutes, m.place, m.link, m.state, m.moved_from,
              m.note_state as notes, null as about, 0 as decisions,
              (select count(*) from hub_meeting_point q where q.meeting_id = m.id and q.removed_at is null) as points,
              (select coalesce(json_agg(json_build_object('their_person', w.their_person, 'our_person', w.our_person,
                                                          'coming', w.coming, 'joined', w.joined)), '[]')
                 from hub_meeting_person w where w.meeting_id = m.id and w.removed_at is null) as people
         from hub_meeting m left join customer_product p on p.id = m.product_id
        where m.state = 'planned' and m.starts_at + m.minutes * interval '1 minute' > now()
        order by m.starts_at, m.no limit 1`,
    )
  )[0];
  if (!row) return null;
  return {
    ...row,
    people: who.inOrder(
      row.people.flatMap(({ their_person, our_person, ...p }) => {
        const person = who.of(their_person, our_person);
        return person ? [{ ...p, person }] : [];
      }),
    ),
  };
}

/** What waits for the reader's side: a new day first, then an approval, a task, an answer. The longest wait first. */
const waits = (tx: HubTx, of: HomeOf) =>
  rowsOf<HubWait>(
    tx,
    `select w.kind, json_build_object('kind', w.thing, 'no', w.no, 'name', w.name) as on, ${PRODUCT}, w.since, w.due,
            case when w.kind = 'date' then json_build_object('from', w.from_day, 'to', w.to_day, 'reason', w.reason) end as date
       from ${of.waits} w left join customer_product p on p.id = w.product_id
      order by array_position(array['date', 'approval', 'task', 'answer'], w.kind), w.due, w.since, w.no`,
  );

const saving = (tx: HubTx) =>
  rowsOf<SavingMeasure>(
    tx,
    `select m.no, m.name, p.product, m.times_a_week, m.minutes_each,
            (select coalesce(json_agg(json_build_object('on', r.day, 'value', r.value) order by r.day), '[]')
               from hub_measure_reading r where r.measure_id = m.id) as values
       from hub_measure m left join customer_product p on p.id = m.product_id
      where m.times_a_week is not null and m.removed_at is null order by m.no`,
  );

/** What happened since then, the newest first. */
async function news(tx: HubTx, of: HomeOf, who: Names, since: string | null): Promise<HubNews[]> {
  const rows = await rowsOf<Omit<HubNews, "by"> & { who: string }>(
    tx,
    `select n.at, n.kind, n.who, json_build_object('kind', n.thing, 'no', n.no, 'name', n.name) as on
       from ${of.news} n
      where ($1::timestamptz is null or n.at > $1)
      order by n.seq desc limit $2`,
    [since, NEWS_MOST],
  );
  return rows.map((n) => ({ ...n, by: who.by(n.who) }));
}

/** The first day's note, until this person puts it away. */
async function letter(tx: HubTx, of: HomeOf, who: Names): Promise<HubHome["letter"]> {
  const row = (
    await rowsOf<{ text: string; signed_by: string; at: string }>(
      tx,
      `select l.text, l.signed_by, l.at from hub_letter l
        where l.removed_at is null
          ${of.putAway ? "and not exists (select from hub_visit v where v.letter_away_at is not null)" : ""}`,
    )
  )[0];
  const signed = row && who.of(null, row.signed_by);
  return signed ? { ...row, signed_by: signed } : null;
}
