// The people of both sides, who of theirs may sign in, and a customer's settings: the acts of contracts/hub-ours-setup.ts,
// and what the page of people reads for them. "Today" is the customer's day: oursWork sets the time zone.

import type { DUTY_TOPICS, HUB_OURS_SETUP_ACTS, HubOursSetup } from "@hq/contracts";
import { mayMake } from "../../../auth/roles.js";
import { normalEmail } from "../../../email.js";
import { endAccessIn, takeBackIn } from "../access.js";
import { rowsOf } from "../tx.js";
import { OursRefused, type OursTx } from "./tx.js";

type Act = keyof typeof HUB_OURS_SETUP_ACTS;
type Body<A extends Act> = ReturnType<(typeof HUB_OURS_SETUP_ACTS)[A]["body"]["parse"]>;
type Topic = (typeof DUTY_TOPICS)[number];

const TOPICS_OF = `(select coalesce(json_agg(d.topic order by d.topic), '[]') from customer_duty d
                     where d.until is null and p.id in (d.their_person, d.our_person))`;
const CARD = `a.about, a.email, a.phone, a.prefers,
              case when a.reach_from is not null then json_build_object('from', a.reach_from, 'until', a.reach_until) end as hours`;

const mayInvite = async (tx: OursTx) => {
  const [me] = await tx.query<{ role: string }>("select role from person where id = $1", [tx.me]);
  return mayMake((me?.role ?? "guest") as Parameters<typeof mayMake>[0], "invite");
};

export async function oursSetup(tx: OursTx): Promise<HubOursSetup> {
  const theirs = await rowsOf<HubOursSetup["theirs"][number]>(
    tx,
    `select p.id, ${TOPICS_OF} as topics,
            (select json_build_object('hub', a.hub, 'panel', a.panel, 'since', a.since, 'last_seen',
                                      (select max(s.last_seen_at) from session s where s.person_id = a.person_id))
               from customer_access a where a.their_person = p.id and a.until is null) as access,
            (select json_build_object('hub', i.hub, 'panel', i.panel, 'at', i.at, 'until', i.expires_at)
               from hub_invitation i where i.their_person = p.id and i.used_at is null and i.revoked_at is null
                and i.expires_at > now()) as invitation
       from customer_person p
      where p.erased_at is null and p.active_from <= current_date and coalesce(p.active_until >= current_date, true)
      order by p.name, p.id`,
  );
  // Of ours, those who may work here, and whoever answers for something already.
  const ours = await rowsOf<HubOursSetup["ours"][number]>(
    tx,
    `select * from (
       select p.id, coalesce(a.name, p.name) as name, a.title, 'ours' as side, null as address_as, ${CARD},
              a.person_id is not null as card, ${TOPICS_OF} as topics, p.role, p.disabled_at
         from person p left join our_card a on a.person_id = p.id where p.role <> 'customer') o
      where (o.role in ('founder', 'engineer') and o.disabled_at is null) or json_array_length(o.topics) > 0
      order by json_array_length(o.topics) = 0, o.name, o.id`,
  );
  const [one] = await rowsOf<Omit<HubOursSetup, "theirs" | "ours" | "may_invite">>(
    tx,
    `select json_build_object(
              'plan', exists (select from hub_stage where state <> 'dropped'),
              'contact', exists (select from customer_duty d join our_card a on a.person_id = d.our_person
                                  where d.until is null and num_nonnulls(a.email, a.phone) > 0),
              'letter', exists (select from hub_letter where removed_at is null),
              'meeting', exists (select from hub_meeting where state <> 'cancelled')) as ready,
            json_build_object(
              'ask_minutes', coalesce(s.ask_minutes, 540), 'problem_minutes', coalesce(s.problem_minutes, 60),
              'complaint_minutes', coalesce(s.complaint_minutes, 270), 'day_from', coalesce(s.day_from, '09:00'),
              'day_until', coalesce(s.day_until, '18:00'), 'mark', s.mark, 'time_zone', c.time_zone) as settings,
            (select coalesce(json_agg(y order by y), '[]')
               from (select generate_series(extract(year from min(d.agreed))::int, extract(year from max(d.agreed))::int) as y
                       from hub_stage_day d) years
              where not exists (select from day_off o where o.time_zone = c.time_zone and extract(year from o.day) = years.y)) as years_without
       from customer c left join hub_settings s on s.customer_id = c.id`,
  );
  if (!one) throw new OursRefused("not_found");
  return { ...one, theirs, ours, may_invite: await mayInvite(tx) };
}

const said = (tx: OursTx, act: "added" | "changed", object: string, id: string | null) =>
  tx.query(
    "insert into customer_log (customer_id, act, object, object_id) values ($1, $2, $3, $4)",
    [tx.customerId, act, object, id],
  );

/** A row ends the day before. One that began today ends with today. */
const endDuty = (tx: OursTx, id: string) =>
  tx.query("update customer_duty set until = greatest(since, current_date - 1) where id = $1", [
    id,
  ]);

/** What this person answers for from now on. A topic has one holder a side: who had it lets it go, the deputy stays. */
async function setTopics(tx: OursTx, side: "theirs" | "ours", person: string, topics: Topic[]) {
  const open = await tx.query<{ id: string; topic: Topic; person: string; deputy: string | null }>(
    `select id::text, topic, coalesce(their_person, our_person)::text as person, coalesce(their_deputy, our_deputy)::text as deputy
       from customer_duty where until is null and side = $1 for update`,
    [side],
  );
  for (const row of open)
    if (topics.includes(row.topic) !== (row.person === person)) {
      await endDuty(tx, row.id);
      await said(tx, "changed", "duty", row.id);
    }
  for (const topic of topics) {
    const now = open.find((row) => row.topic === topic);
    if (now?.person === person) continue;
    const deputy = now?.deputy === person ? null : (now?.deputy ?? null);
    const [theirs, ours] = side === "theirs" ? [person, null] : [null, person];
    const [made] = await tx.query<{ id: string }>(
      `insert into customer_duty (customer_id, side, topic, their_person, their_deputy, our_person, our_deputy, since)
       values ($1, $2, $3, $4, $5, $6, $7, current_date) returning id::text`,
      [
        ...[tx.customerId, side, topic, theirs, side === "theirs" ? deputy : null],
        ...[ours, side === "ours" ? deputy : null],
      ],
    );
    await said(tx, "added", "duty", made?.id ?? null);
  }
}

const emailOf = (email: string | null) => {
  if (email === null) return null;
  const normal = normalEmail(email);
  if (normal === null) throw new OursRefused("bad_request");
  return normal;
};
const reachOf = (b: Body<"save_person"> | Body<"save_our_person">) => [
  ...[b.name, b.title, b.about, emailOf(b.email), b.phone],
  ...[b.hours?.from ?? null, b.hours?.until ?? null, b.prefers],
];

async function savePerson(tx: OursTx, b: Body<"save_person">) {
  const values = [...reachOf(b), b.address_as];
  if (b.id === undefined) {
    const [made] = await tx.query<{ id: string }>(
      `insert into customer_person (customer_id, name, job_title, about, email, phone, reach_from, reach_until, prefers, address_as, active_from)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, current_date) returning id::text`,
      [tx.customerId, ...values],
    );
    const id = made?.id as string;
    await said(tx, "added", "person", id);
    await setTopics(tx, "theirs", id, b.topics);
    return { ok: true as const, id };
  }
  const [now] = await tx.query<{ email: string | null; open: boolean }>(
    `select email, exists (select from customer_access a where a.their_person = p.id and a.until is null) as open
       from customer_person p
      where id = $1 and erased_at is null and coalesce(active_until >= current_date, true) for update`,
    [b.id],
  );
  if (!now) throw new OursRefused("not_found");
  if (now.email !== emailOf(b.email)) {
    if (now.open) throw new OursRefused("signs_in");
    // It went to the address that is no more theirs.
    await takeBackIn(tx, b.id, tx.me);
  }
  await tx.query(
    `update customer_person set name = $2, job_title = $3, about = $4, email = $5, phone = $6, reach_from = $7,
            reach_until = $8, prefers = $9, address_as = $10 where id = $1`,
    [b.id, ...values],
  );
  await said(tx, "changed", "person", b.id);
  await setTopics(tx, "theirs", b.id, b.topics);
  return { ok: true as const, id: b.id };
}

async function endPerson(tx: OursTx, { id }: Body<"end_person">) {
  const [now] = await tx.query<{ held: boolean }>(
    `select exists (select from customer_access a where a.their_person = p.id and a.until is null)
         or exists (select from hub_invitation i where i.their_person = p.id and i.used_at is null and i.revoked_at is null
                       and i.expires_at > now()) as held
       from customer_person p
      where id = $1 and erased_at is null and coalesce(active_until >= current_date, true) for update`,
    [id],
  );
  if (!now) throw new OursRefused("not_found");
  if (now.held && !(await mayInvite(tx))) throw new OursRefused("not_allowed");
  await takeBackIn(tx, id, tx.me);
  await endAccessIn(tx, id, tx.me);
  await setTopics(tx, "theirs", id, []);
  // Yesterday was the last day, also of somebody who was added today.
  await tx.query(
    `update customer_person set active_until = current_date - 1, active_from = least(active_from, current_date - 1) where id = $1`,
    [id],
  );
  await said(tx, "changed", "person", id);
  return { ok: true as const };
}

async function saveOurPerson(tx: OursTx, b: Body<"save_our_person">) {
  const [there] = await tx.query("select 1 from person where id = $1 and role <> 'customer'", [
    b.id,
  ]);
  if (!there) throw new OursRefused("not_found");
  await tx.query(
    `insert into our_card (person_id, name, title, about, email, phone, reach_from, reach_until, prefers)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9)
     on conflict (person_id) do update set name = excluded.name, title = excluded.title, about = excluded.about,
            email = excluded.email, phone = excluded.phone, reach_from = excluded.reach_from,
            reach_until = excluded.reach_until, prefers = excluded.prefers`,
    [b.id, ...reachOf(b)],
  );
  await setTopics(tx, "ours", b.id, b.topics);
  return { ok: true as const };
}

async function saveSettings(tx: OursTx, b: Body<"save_settings">) {
  await tx.query("update customer set time_zone = $2 where id = $1 and time_zone <> $2", [
    tx.customerId,
    b.time_zone,
  ]);
  await tx.query(
    `insert into hub_settings (customer_id, ask_minutes, problem_minutes, complaint_minutes, day_from, day_until, mark)
     values ($1, $2, $3, $4, $5, $6, $7)
     on conflict (customer_id) do update set ask_minutes = excluded.ask_minutes, problem_minutes = excluded.problem_minutes,
            complaint_minutes = excluded.complaint_minutes, day_from = excluded.day_from, day_until = excluded.day_until,
            mark = excluded.mark`,
    [
      ...[tx.customerId, b.ask_minutes, b.problem_minutes, b.complaint_minutes],
      ...[b.day_from, b.day_until, b.mark],
    ],
  );
  await said(tx, "changed", "customer", tx.customerId);
  return { ok: true as const };
}

export const setupActs = {
  save_person: savePerson,
  end_person: endPerson,
  save_our_person: saveOurPerson,
  save_settings: saveSettings,
};
