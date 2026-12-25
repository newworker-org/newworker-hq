// The main page: the products, the next meeting, what waits, the hours given back, and what is new. One query a part, so
// ten products cost as many as one (docs/contracts/data.md, "The hub").

import type { HubHome, HubNews, HubWait } from "@hq/contracts";
import type { Tx } from "../tx.js";
import { hoursOf, type SavingMeasure } from "./hours.js";
import { nextMeeting } from "./meetings.js";
import { type Names, names } from "./people.js";
import { products } from "./plan.js";
import { PRODUCT, rowsOf } from "./tx.js";

/** The most lines of news one answer holds: a first visit months after the start would bring them all. */
const NEWS_MOST = 50;

export async function home(tx: Tx): Promise<HubHome> {
  // The home page is where the news are read, so opening it is the visit. Half an hour without it ends one (0111).
  const since =
    (await rowsOf<{ since: string | null }>(tx, "select hub_seen() as since"))[0]?.since ?? null;
  const who = await names(tx);
  return {
    products: await products(tx, who),
    next_meeting: await nextMeeting(tx, who),
    waits: await waits(tx),
    hours: hoursOf(await saving(tx)),
    news: { since, lines: await news(tx, who, since) },
    letter: await letter(tx, who),
  };
}

/** What waits for the person who asks: a new day first, then an approval, a task, an answer. The longest wait first. */
const waits = (tx: Tx) =>
  rowsOf<HubWait>(
    tx,
    `select w.kind, json_build_object('kind', w.thing, 'no', w.no, 'name', w.name) as on, ${PRODUCT}, w.since, w.due,
            case when w.kind = 'date' then json_build_object('from', w.from_day, 'to', w.to_day, 'reason', w.reason) end as date
       from hub_waits w left join customer_product p on p.id = w.product_id
      order by array_position(array['date', 'approval', 'task', 'answer'], w.kind), w.due, w.since, w.no`,
  );

const saving = (tx: Tx) =>
  rowsOf<SavingMeasure>(
    tx,
    `select m.no, m.name, p.product, m.times_a_week, m.minutes_each,
            (select coalesce(json_agg(json_build_object('on', r.day, 'value', r.value) order by r.day), '[]')
               from hub_measure_reading r where r.measure_id = m.id) as values
       from hub_measure m left join customer_product p on p.id = m.product_id
      where m.times_a_week is not null order by m.no`,
  );

/** What happened since the last visit, the newest first. Not what the reader did: they know. */
async function news(tx: Tx, who: Names, since: string | null): Promise<HubNews[]> {
  const rows = await rowsOf<Omit<HubNews, "by"> & { who: string }>(
    tx,
    `select n.at, n.kind, n.who, json_build_object('kind', n.thing, 'no', n.no, 'name', n.name) as on
       from hub_news n
      where ($1::timestamptz is null or n.at > $1) and n.who <> 'theirs:' || hub_person()
      order by n.seq desc limit $2`,
    [since, NEWS_MOST],
  );
  return rows.map((n) => ({ ...n, by: who.by(n.who) }));
}

/** The first day's note, until this person puts it away. */
async function letter(tx: Tx, who: Names): Promise<HubHome["letter"]> {
  const row = (
    await rowsOf<{ text: string; signed_by: string; at: string }>(
      tx,
      `select l.text, l.signed_by, l.at from hub_letter l
        where not exists (select from hub_visit v where v.letter_away_at is not null)`,
    )
  )[0];
  const signed = row && who.of(null, row.signed_by);
  return signed ? { ...row, signed_by: signed } : null;
}
