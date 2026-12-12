// A Brain's draft, Taslak, and its approval, Onayla (plan 1, task R5.2; migration 0076). A company Brain is a draft until
// one person approves it, and no share link is made before that (the database refuses one, HQ004).
//
//   readDraft    everything the Taslak screen shows, in one read of a few statements: the baskets (yalnızca bizde,
//                onlara sor, engellendi), the open clashes with the kind a person said or code proposes, the Brain's
//                density, the footprint of its newest research round, and what stops Onayla now.
//   setBasket    one fact into a basket, or out of one. A held fact taken out is let out by that person.
//   hideThing    every live fact about a thing stays with us (by hand), or comes back.
//   settleClash  the kind of a clash, and for sources or reading the decision the person tapped. A change over time
//                keeps the newer fact. The decision is the queue's own (data/queue.ts, decideItem), never a second one.
//   approve      Onayla: refused while an open clash of kind sources or reading, or one nobody judged, remains.
//
// Every query names its Brain and runs inside inBrain. Parameters only. A refusal is thrown (DraftRefusal), so a piece
// of work that wrote something rolls back.

import {
  type CLASH_KINDS,
  DRAFT_BASKET_MAX,
  DRAFT_CLASHES_MAX,
  type DraftReply,
  type draftClashBody,
  type HOLD_REASONS,
} from "@hq/contracts";
import type { z } from "zod";
import { writeAudit } from "./audit.js";
import { tally } from "./brains.js";
import { decideItem } from "./queue.js";
import { ROUND_KIND, ROUND_WORKER } from "./rounds.js";
import { inBrain, type Tx } from "./tx.js";

/** A refusal the route answers. `blocks`: what stops Onayla, on draft_blocked. */
export class DraftRefusal extends Error {
  constructor(
    readonly code: "not_found" | "already_decided" | "draft_blocked" | "bad_request",
    readonly blocks?: DraftReply["blocks"],
  ) {
    super(code);
  }
}

type HoldReason = (typeof HOLD_REASONS)[number];
type ClashKind = (typeof CLASH_KINDS)[number];

/**
 * The host of a record, from its compared address or its url: small letters, no "www.". Null when it has neither.
 * `r` is the record's alias in the query.
 */
const host = (r: string) =>
  `regexp_replace(lower(substring(coalesce(${r}.address, ${r}.url)
     from '^[A-Za-z][A-Za-z0-9+.-]*://(?:[^@/?#]*@)?([^/:?#]+)')), '^www\\.', '')`;

/** The newest research round of the Brain $1 and every task under it (the walk of data/rounds.ts). */
const ROUND = `with recursive root as (
      select id, brain_id, created_at from task
       where brain_id = $1 and parent_id is null and worker = $2 and kind = $3
       order by created_at desc, id desc limit 1),
    r as (
      select id from root
      union all
      select t.id from task t, root, r
       where t.parent_id = r.id and t.brain_id = root.brain_id and t.created_at >= root.created_at)`;

/**
 * The kind of an open clash, as the item holds it, else as code proposes it: two facts from one record is our reading;
 * two measures true from different days is a change over time; anything else is two sources. `q` holds clash_kind,
 * `a` and `b` are its two facts.
 */
const KIND = `coalesce(q.clash_kind,
      case when a.record_id is not null and a.record_id = b.record_id then 'reading'
           when a.time_kind = 'measure' and b.time_kind = 'measure' and a.true_from <> b.true_from then 'over_time'
           else 'sources' end)`;

/** The first older fact of a clash item, when its payload names one in the one form an id has. */
const OTHER = `case when q.payload->'other_claim_ids'->>0 ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      then (q.payload->'other_claim_ids'->>0)::uuid end`;

/** What stops Onayla in the Brain $1, counted over every open clash: one statement. */
const BLOCKS = `select (count(*) filter (where q.clash_kind = 'sources'))::int as sources,
       (count(*) filter (where q.clash_kind = 'reading'))::int as reading,
       (count(*) filter (where q.clash_kind is null))::int as not_judged
  from queue_item q where q.brain_id = $1 and q.kind = 'clash' and q.state = 'open'`;

const iso = (d: Date | null) => (d === null ? null : d.toISOString());

/** GET draft: the whole Taslak in one read. Inside inBrain. Null: no such Brain. */
export async function readDraft(tx: Tx, brainId: string): Promise<DraftReply | null> {
  return inBrain(tx, brainId, async () => {
    const brains = await tx.query<{
      kind: "company" | "own" | "sector";
      approved_at: Date | null;
      approved_by: string | null;
    }>(
      `select b.kind, b.approved_at, p.name as approved_by
         from brain b left join person p on p.id = b.approved_by where b.id = $1`,
      [brainId],
    );
    const brain = brains[0];
    if (!brain) return null;

    // The two baskets of facts, each its newest DRAFT_BASKET_MAX, with its exact count.
    const facts = await tx.query<{
      claim_id: string;
      short: string;
      basket: "ours" | "ask";
      hold_reason: HoldReason | null;
      thing: string | null;
      host: string | null;
      total: number;
    }>(
      `select claim_id, short, basket, hold_reason, thing, host, total from (
         select c.id::text as claim_id, c.short, c.basket, c.hold_reason, t.name as thing, ${host("r")} as host,
                count(*) over (partition by c.basket)::int as total,
                row_number() over (partition by c.basket order by c.created_at desc, c.id) as n
           from claim c
           left join thing t on t.brain_id = c.brain_id and t.id = c.about_id
           left join record r on r.brain_id = c.brain_id and r.id = c.record_id
          where c.brain_id = $1 and c.basket is not null and c.state = 'live') x
        where n <= $2 order by basket, n`,
      [brainId, DRAFT_BASKET_MAX],
    );

    // "engellendi": a question whose newest look was refused by a place.
    const blocked = await tx.query<{ question: string; places: string[]; total: number }>(
      `select question, places, count(*) over ()::int as total from (
         select distinct on (question) question, state, places from looked
          where brain_id = $1 order by question, at desc, id) l
        where state = 'blocked' order by question limit $2`,
      [brainId, DRAFT_BASKET_MAX],
    );

    // The open clashes: the first DRAFT_CLASHES_MAX, oldest first, with the counts that stop Onayla over all of them.
    const clashes = await tx.query<{
      item_id: string;
      kind: ClashKind;
      proposed: boolean;
      a_id: string;
      a_short: string;
      a_host: string | null;
      a_from: string | null;
      b_id: string | null;
      b_short: string | null;
      b_host: string | null;
      b_from: string | null;
      total: number;
      sources: number;
      reading: number;
      not_judged: number;
    }>(
      `with q as (
         select q.id, q.clash_kind, q.claim_id, ${OTHER} as other, q.created_at,
                count(*) over ()::int as total,
                (count(*) filter (where q.clash_kind = 'sources') over ())::int as sources,
                (count(*) filter (where q.clash_kind = 'reading') over ())::int as reading,
                (count(*) filter (where q.clash_kind is null) over ())::int as not_judged
           from queue_item q where q.brain_id = $1 and q.kind = 'clash' and q.state = 'open'
       ), k as (
         select q.id::text as item_id, ${KIND} as kind, q.clash_kind is null as proposed,
                a.id::text as a_id, a.short as a_short, ${host("ra")} as a_host, to_char(a.true_from, 'YYYY-MM-DD') as a_from,
                b.id::text as b_id, b.short as b_short, ${host("rb")} as b_host, to_char(b.true_from, 'YYYY-MM-DD') as b_from,
                q.total, q.sources, q.reading, q.not_judged, q.created_at, q.id
           from q
           join claim a on a.brain_id = $1 and a.id = q.claim_id
           left join claim b on b.brain_id = $1 and b.id = q.other
           left join record ra on ra.brain_id = $1 and ra.id = a.record_id
           left join record rb on rb.brain_id = $1 and rb.id = b.record_id)
       select * from k order by created_at, id limit $2`,
      [brainId, DRAFT_CLASHES_MAX],
    );

    // Density: things and the things with exactly one live fact; live facts and open questions as the card counts them.
    const dense = await tx.query<{ things: number; one_fact_things: number }>(
      `select (select count(*)::int from thing where brain_id = $1 and merged_into is null) as things,
              (select count(*)::int from (
                 select c.about_id from claim c join thing t on t.brain_id = $1 and t.id = c.about_id
                  where c.brain_id = $1 and c.state = 'live' and c.kind = 'fact' and t.merged_into is null
                  group by c.about_id having count(*) = 1) one) as one_fact_things`,
      [brainId],
    );
    const counted = await tally(tx, brainId, brain.kind);

    // The footprint of the newest research round: its records (meta.found_by_task under its root) and its looked rows.
    const foot = await tx.query<{
      round_id: string | null;
      years: { year: number; records: number }[] | null;
      undated: number;
      own_newest: string | null;
      sizes_disagree: number;
      old_figures: number;
      hosts: string[] | null;
      hosts_total: number;
    }>(
      `${ROUND},
       own as (select domain from brain where id = $1),
       rec as (
         select x.id, x.doc_date, ${host("x")} as host from record x
          where x.brain_id = $1 and x.meta->>'found_by_task' in (select id::text from r)),
       placed as (
         select rec.*, own.domain is not null and (rec.host = own.domain or rec.host like '%.' || own.domain) as mine
           from rec, own),
       press as (
         select extract(year from doc_date)::int as year, count(*)::int as records from placed
          where not mine and doc_date is not null group by 1),
       refused as (
         select distinct p as host from looked l, unnest(l.places) p
          where l.brain_id = $1 and l.state = 'blocked' and l.task_id in (select id from r))
       select (select id::text from root) as round_id,
              (select json_agg(json_build_object('year', year, 'records', records) order by year) from press) as years,
              (select count(*)::int from placed where not mine and doc_date is null) as undated,
              (select to_char(max(doc_date), 'YYYY-MM-DD') from placed where mine) as own_newest,
              (select count(*)::int from queue_item q
                 join claim a on a.brain_id = $1 and a.id = q.claim_id
                 join claim b on b.brain_id = $1 and b.id = ${OTHER}
                where q.brain_id = $1 and q.kind = 'clash' and q.state = 'open'
                  and a.time_kind = 'measure' and b.time_kind = 'measure'
                  and a.record_id in (select id from rec)) as sizes_disagree,
              (select count(*)::int from claim c
                where c.brain_id = $1 and c.state = 'live' and c.time_kind = 'measure'
                  and c.true_from < current_date - interval '2 years'
                  and c.record_id in (select id from rec)) as old_figures,
              (select array_agg(host order by host) from (select host from refused order by host limit $4) h) as hosts,
              (select count(*)::int from refused) as hosts_total`,
      [brainId, ROUND_WORKER, ROUND_KIND, DRAFT_BASKET_MAX],
    );
    const f = foot[0];

    const first = clashes[0];
    const blocks = first
      ? { sources: first.sources, reading: first.reading, not_judged: first.not_judged }
      : { sources: 0, reading: 0, not_judged: 0 };
    const approved = brain.approved_at !== null;
    const basket = (b: "ours" | "ask") => {
      const items = facts.filter((x) => x.basket === b);
      return {
        total: items[0]?.total ?? 0,
        items: items.map(({ claim_id, short, thing, hold_reason, host }) => ({
          claim_id,
          short,
          thing,
          hold_reason,
          host,
        })),
      };
    };
    return {
      state: approved ? "approved" : "draft",
      approved_at: iso(brain.approved_at),
      approved_by: brain.approved_by,
      baskets: {
        ours: basket("ours"),
        ask: basket("ask"),
        blocked: {
          total: blocked[0]?.total ?? 0,
          items: blocked.map((b) => ({ question: b.question, places: b.places })),
        },
      },
      clashes: {
        total: first?.total ?? 0,
        items: clashes.map((c) => ({
          item_id: c.item_id,
          kind: c.kind,
          proposed: c.proposed,
          a: { claim_id: c.a_id, short: c.a_short, host: c.a_host, true_from: c.a_from },
          b:
            c.b_id === null
              ? null
              : {
                  claim_id: c.b_id,
                  short: c.b_short ?? "",
                  host: c.b_host,
                  true_from: c.b_from,
                },
          // A judged change over time never blocks; any other open clash does, a proposal too until a person taps.
          blocks: c.proposed || c.kind !== "over_time",
        })),
      },
      density: {
        things: dense[0]?.things ?? 0,
        live_facts: counted.bilgi,
        one_fact_things: dense[0]?.one_fact_things ?? 0,
        open_questions: counted.bosluk,
      },
      footprint: {
        round_id: f?.round_id ?? null,
        press: { years: f?.years ?? [], undated: f?.undated ?? 0 },
        own_newest: f?.own_newest ?? null,
        sizes_disagree: f?.sizes_disagree ?? 0,
        old_figures: f?.old_figures ?? 0,
        blocked_sites: { total: f?.hosts_total ?? 0, hosts: f?.hosts ?? [] },
      },
      blocks,
      can_approve: !approved && blocks.sources + blocks.reading + blocks.not_judged === 0,
    };
  });
}

/**
 * A fact into a basket, or out of one. ours takes a reason (by_hand when none is given); ask keeps the reason the fact
 * had; null takes it out, and a fact that was held (it has a reason) is let out by this person. A live fact only.
 */
export async function setBasket(
  tx: Tx,
  brainId: string,
  claimId: string,
  to: { basket: "ours" | "ask" | null; reason?: HoldReason; personId: string },
): Promise<{
  claim_id: string;
  basket: "ours" | "ask" | null;
  hold_reason: HoldReason | null;
  let_out: boolean;
}> {
  return inBrain(tx, brainId, async () => {
    const rows = await tx.query<{
      claim_id: string;
      basket: "ours" | "ask" | null;
      hold_reason: HoldReason | null;
      let_out: boolean;
    }>(
      `update claim set
         basket = $3,
         hold_reason = case when $3 = 'ours' then coalesce($4, 'by_hand') else hold_reason end,
         let_out_by = case when $3::text is null and hold_reason is not null then $5::uuid end
        where brain_id = $1 and id = $2 and state = 'live'
        returning id::text as claim_id, basket, hold_reason, let_out_by is not null as let_out`,
      [brainId, claimId, to.basket, to.reason ?? null, to.personId],
    );
    const row = rows[0];
    if (!row) throw new DraftRefusal("not_found");
    return row;
  });
}

/**
 * Hides a thing: every live fact about it stays with us, by hand; one held with us already keeps its own reason.
 * Showing it again takes back only the ones held by hand; a fact held for another reason stays held. Answers how many
 * facts moved.
 */
export async function hideThing(
  tx: Tx,
  brainId: string,
  thingId: string,
  _personId: string,
  hide: boolean,
): Promise<{ thing_id: string; hidden: boolean; moved: number }> {
  return inBrain(tx, brainId, async () => {
    const found = await tx.query("select 1 from thing where brain_id = $1 and id = $2", [
      brainId,
      thingId,
    ]);
    if (found.length === 0) throw new DraftRefusal("not_found");
    const moved = hide
      ? await tx.query(
          `update claim set basket = 'ours', hold_reason = 'by_hand', let_out_by = null
            where brain_id = $1 and about_id = $2 and state = 'live' and basket is distinct from 'ours'
           returning id`,
          [brainId, thingId],
        )
      : await tx.query(
          `update claim set basket = null, hold_reason = null
            where brain_id = $1 and about_id = $2 and state = 'live' and basket = 'ours' and hold_reason = 'by_hand'
           returning id`,
          [brainId, thingId],
        );
    return { thing_id: thingId, hidden: hide, moved: moved.length };
  });
}

/**
 * A person settles a clash. over_time: the newer fact stands, decided as the queue decides take_new. sources or
 * reading: the decision tapped, or with none only the kind is kept and the item stays open (it still blocks).
 * The decision first (it locks the facts, then the item, as the queue does), then the kind on the item.
 */
export async function settleClash(
  tx: Tx,
  brainId: string,
  itemId: string,
  body: z.infer<typeof draftClashBody> & { personId: string },
): Promise<{
  item_id: string;
  kind: ClashKind;
  decision: "keep_old" | "take_new" | "both_true" | null;
}> {
  const items = await tx.query<{ state: string }>(
    "select state from queue_item where id = $1::uuid and brain_id = $2 and kind = 'clash'",
    [itemId, brainId],
  );
  const item = items[0];
  if (!item) throw new DraftRefusal("not_found");
  if (item.state !== "open") throw new DraftRefusal("already_decided");
  const decision = body.kind === "over_time" ? "take_new" : (body.decision ?? null);
  if (decision !== null) await decideItem(tx, itemId, body.personId, { decision });
  const kept = await tx.query(
    `update queue_item set clash_kind = $3
      where id = $1::uuid and brain_id = $2 and kind = 'clash' and ($4::boolean or state = 'open') returning id`,
    [itemId, brainId, body.kind, decision !== null],
  );
  if (kept.length !== 1) throw new DraftRefusal("already_decided");
  return { item_id: itemId, kind: body.kind, decision };
}

/**
 * Onayla. The Brain's row is held for the length of the work, so two presses take turns. Refused, with what stops it,
 * while an open clash of kind sources or reading, or one nobody judged yet, remains. Writes one audit line.
 */
export async function approve(
  tx: Tx,
  brainId: string,
  personId: string,
): Promise<{ approved_at: string; approved_by: string }> {
  const rows = await tx.query<{ approved_at: Date | null }>(
    "select approved_at from brain where id = $1 for update",
    [brainId],
  );
  const brain = rows[0];
  if (!brain) throw new DraftRefusal("not_found");
  if (brain.approved_at !== null) throw new DraftRefusal("already_decided");
  const counts = (await tx.query<DraftReply["blocks"]>(BLOCKS, [brainId]))[0] ?? {
    sources: 0,
    reading: 0,
    not_judged: 0,
  };
  if (counts.sources + counts.reading + counts.not_judged > 0) {
    throw new DraftRefusal("draft_blocked", counts);
  }
  // R5.3 writes the frozen edition of the approved Brain here, in this same piece of work, before the Brain is marked.
  const done = await tx.query<{ approved_at: Date; approved_by: string }>(
    `update brain b set approved_at = now(), approved_by = $2
      where b.id = $1 and b.approved_at is null
     returning b.approved_at, (select p.name from person p where p.id = $2) as approved_by`,
    [brainId, personId],
  );
  const row = done[0];
  if (!row) throw new DraftRefusal("already_decided");
  await writeAudit(tx, personId, "brain.approve", `brain:${brainId}`, {});
  return { approved_at: row.approved_at.toISOString(), approved_by: row.approved_by };
}
