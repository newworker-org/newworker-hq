// The people of both sides, as the hub names them, and the page of people.

import { DUTY_TOPICS, type HubPeople, type HubPerson, type HubPersonCard } from "@hq/contracts";
import { type HubTx, rowsOf } from "./tx.js";

/** Everybody this customer may see a name of, asked once for an answer. */
export type Names = {
  /** One of the two is set: a row names one owner of one side. */
  of(theirs: string | null, ours?: string | null): HubPerson | null;
  /** Who a row says wrote it ("ours:<id>"). Null: a rule or an agent. */
  by(who: string | null): HubPerson | null;
  /** The people of a meeting or a list as the page of people orders them: theirs, then ours, by what they answer for. */
  inOrder<T extends { person: HubPerson }>(people: readonly T[]): T[];
};

/** One of us without a card has no name for a customer. We know each other. */
const WITHOUT_CARD = `union all select p.id, p.name, null, 'ours' from person p
                       where p.role <> 'customer' and not exists (select from our_card c where c.person_id = p.id)`;

export async function names(tx: HubTx): Promise<Names> {
  const rows = await rowsOf<HubPerson>(
    tx,
    `select n.id, n.name, n.title, n.side
       from (select id, name, job_title as title, 'theirs' as side from customer_person
              union all select person_id, name, title, 'ours' from our_card
              ${tx.side === "ours" ? WITHOUT_CARD : ""}) n
      order by n.side = 'ours',
               (select min(array_position($1::text[], d.topic)
                           + case when n.id in (d.their_person, d.our_person) then 0 else 100 end)
                  from customer_duty d
                 where n.id in (d.their_person, d.our_person, d.their_deputy, d.our_deputy)
                   and d.since <= current_date and coalesce(d.until >= current_date, true)),
               n.name, n.id`,
    [DUTY_TOPICS],
  );
  const known = new Map(rows.map((p) => [p.id, p]));
  const place = new Map(rows.map((p, i) => [p.id, i]));
  // A person of ours whose card this customer may not see is still a person, without a name.
  const one = (id: string, side: HubPerson["side"]): HubPerson =>
    known.get(id) ?? { id, name: null, title: null, side };
  return {
    of: (theirs, ours = null) =>
      theirs !== null ? one(theirs, "theirs") : ours !== null ? one(ours, "ours") : null,
    by: (who) => {
      const [side, id] = who?.split(":") ?? [];
      return id !== undefined && (side === "theirs" || side === "ours") ? one(id, side) : null;
    },
    inOrder: (list) => {
      const at = (p: HubPerson) => place.get(p.id) ?? rows.length;
      return [...list].sort((a, b) => at(a.person) - at(b.person));
    },
  };
}

type Duty = HubPersonCard["duties"][number];

/** In the order of what they answer for: direction, daily, access, contract. Holders before deputies. */
const rank = (duties: Duty[]) =>
  Math.min(...duties.map((d) => DUTY_TOPICS.indexOf(d.topic) + (d.deputy ? 100 : 0)), 1000);

export async function people(tx: HubTx): Promise<HubPeople> {
  type Card = Omit<HubPersonCard, "duties">;
  const cards = await rowsOf<Card>(
    tx,
    `select id, name, title, side, address_as, about, email, phone, prefers,
            case when reach_from is not null then json_build_object('from', reach_from, 'until', reach_until) end as hours
       from (select id, name, job_title as title, 'theirs' as side, address_as, about, email, phone, prefers,
                    reach_from, reach_until
               from customer_person
              where name is not null and active_from <= current_date and coalesce(active_until >= current_date, true)
              union all
             select person_id, name, title, 'ours', null, about, email, phone, prefers, reach_from, reach_until
               from our_card) p
      order by name`,
  );
  const duties = await rowsOf<Duty & { person: string }>(
    tx,
    `select d.topic, x.person, x.deputy from customer_duty d,
            lateral (values (coalesce(d.their_person, d.our_person), false),
                            (coalesce(d.their_deputy, d.our_deputy), true)) x (person, deputy)
      where x.person is not null and d.since <= current_date and coalesce(d.until >= current_date, true)`,
  );
  const access = await rowsOf<
    Omit<HubPeople["access"][number], "person"> & { our_person: string | null }
  >(
    tx,
    `select a.id, a.our_person, a.system, a.may as right, a.since, a.until, a.last_used, a.stops,
            case when p.id is not null then json_build_object('id', p.id, 'product', p.product, 'line', p.line) end as product
       from hub_system_access a left join customer_product p on p.id = a.product_id
      order by a.our_person is null, a.since desc, a.id`,
  );
  const all = cards.map((card) => ({
    ...card,
    duties: duties
      .filter((d) => d.person === card.id)
      .map(({ topic, deputy }) => ({ topic, deputy }))
      .sort((a, b) => DUTY_TOPICS.indexOf(a.topic) - DUTY_TOPICS.indexOf(b.topic)),
  }));
  all.sort((a, b) => rank(a.duties) - rank(b.duties));
  const who = await names(tx);
  return {
    theirs: all.filter((p) => p.side === "theirs"),
    // Of ours, the ones who answer for something here today. Somebody who left stands only in what they did.
    ours: all.filter((p) => p.side === "ours" && p.duties.length > 0),
    access: access.map(({ our_person, ...a }) => ({ ...a, person: who.of(null, our_person) })),
  };
}
