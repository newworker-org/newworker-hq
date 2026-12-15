// Brains and the counts on their cards.
// Names and states come from the "brain" table, which is not sealed. Counts come from "claim",
// which is: each Brain is named in turn (inBrain), and every count also says its brain_id.

import {
  type BrainCard,
  type BrainIdentity,
  type BrainKind,
  type BrainLife,
  type BrainState,
  brainCard,
  type DataColor,
  type MapReply,
  PHASE_GATE_OWNER,
  PHASE_GATES,
  PHASE_OF_STATE,
  type Phase,
  SHARE_STATES,
  sectionCount,
} from "@hq/contracts";
import { type RiskyAreas, riskyCodes } from "../work/risky-areas-text.js";
import { writeAudit } from "./audit.js";
import { ownLine } from "./rules.js";
import { inBrain, type Tx } from "./tx.js";

/** Contract line C1: the next step of a Brain's gate, who owes it and since when. */
export type NextStep = { item: string; owner: "us" | "them" | "team"; since: string };
/** The ids of a phase's gate, in order; none for no phase or P5. */
const gateItems = (phase: Phase | null): string[] =>
  phase === null
    ? []
    : ((PHASE_GATES as Record<string, readonly { id: string }[]>)[phase] ?? []).map((i) => i.id);

type SectionCount = ReturnType<typeof sectionCount.parse>;

export type BrainRow = {
  id: string;
  kind: BrainKind;
  slug: string;
  name: string;
  state: BrainState;
  life: BrainLife;
  sector: string | null;
  next_meeting: string | null;
  summary: string | null;
  created_at: Date;
  phase: Phase | null;
  hold_level3: boolean;
  /** Contract list 7, line 16: the first day the hand erase may run; only on a Brain marked for deletion. */
  delete_after: string | null;
  /** 0077 (contract line F3.1): the colour square; null only for our own Brain. */
  color: DataColor | null;
};

export const BRAIN_COLUMNS = `id, kind, slug, name, state, life, sector,
  to_char(next_meeting, 'YYYY-MM-DD') as next_meeting, summary, created_at, phase, hold_level3,
  to_char(delete_after, 'YYYY-MM-DD') as delete_after, color`;

/**
 * Contract list 7, line 16. Who asked for a Brain's deletion and when: its newest erase request (danger_request,
 * action `erase`) that was not cancelled. Only for a Brain marked for deletion; null otherwise. danger_request is
 * sealed: the caller names the Brain (inBrain).
 */
async function deleteAsked(
  tx: Tx,
  row: BrainRow,
): Promise<{ by: { id: string; name: string }; at: string } | null> {
  if (row.life !== "to_be_deleted") return null;
  const rows = await tx.query<{ by_id: string; by_name: string; at: string }>(
    `select d.asked_by::text as by_id, p.name as by_name, to_json(d.created_at)#>>'{}' as at
       from danger_request d join person p on p.id = d.asked_by
      where d.brain_id = $1 and d.action = 'erase' and d.cancelled_at is null
      order by d.created_at desc, d.id desc
      limit 1`,
    [row.id],
  );
  const r = rows[0];
  return r ? { by: { id: r.by_id, name: r.by_name }, at: r.at } : null;
}

/**
 * The open questions of a Brain's kind: those no live claim of the Brain answers. $1 is the Brain,
 * $2 its kind. The Map lists them and the card counts them, from this one text, so they never drift.
 * Any live claim closes a question, a gap claim too: the same rule as guest.ts, sheets.ts and
 * rounds.ts (the lead's ruling of 7 Dec 2026 keeps it until it is ruled on for all four).
 */
const HOLES_FROM = `from question q join section s on s.brain_kind = q.brain_kind and s.code = q.section_code
      where q.brain_kind = $2
        and not exists (select 1 from claim c
                         where c.brain_id = $1 and c.state = 'live' and c.question_code = q.code)`;

/** One kept count of the Brain named $1 (its batch empty), read from `tally_sum` by key; a missing row is 0. */
const kept = (key: string) =>
  `coalesce((select sum(t.n) from tally_sum t
              where t.brain_id = $1 and t.batch_id is null and t.key = ${key}), 0)::int`;

/**
 * One count for each word (S3 of the screen walk of 7 Dec 2026). The bar, the picker and Beyinler
 * read these two, through the card (`claims`, `holes`) and the Map (`total`), and nothing counts
 * claims on load (api.md: "read from tally_sum ... never counted on load"):
 *   bilgi   the live facts: `facts:live` of a Brain, `area:<code>` of an area, kept as work lands.
 *           These keys hold live gap claims too, and no kept key leaves them out of an area, so a
 *           gap claim is still bilgi until the contract adds such a key (reported to the coordinator).
 *   boşluk  the open questions (HOLES_FROM): bounded by the questions of the kind, keyed by
 *           `claim_question`. The Map, Gruplar and the picker show the same number.
 * Review (data/review.ts) and the reports (data/reports.ts) read the same `tally_sum` keys already.
 */
export type Tally = { bilgi: number; bosluk: number };

/** The two counts of a Brain, or of one area of it (`section`). The caller names the Brain. */
export async function tally(
  tx: Tx,
  brainId: string,
  kind: BrainKind,
  of: { section?: string } = {},
): Promise<Tally> {
  const rows =
    of.section === undefined
      ? await tx.query<Tally>(
          `select ${kept("'facts:live'")} as bilgi, (select count(*)::int ${HOLES_FROM}) as bosluk`,
          [brainId, kind],
        )
      : await tx.query<Tally>(
          `select ${kept("'area:' || $3::text")} as bilgi,
                  (select count(*)::int ${HOLES_FROM} and q.section_code = $3) as bosluk`,
          [brainId, kind, of.section],
        );
  return rows[0] ?? { bilgi: 0, bosluk: 0 };
}

export type Counts = { claims: number; gaps: number; newest: Date | null; holes?: number };

/**
 * The counts of one Brain's card, in one statement. The caller names the Brain first (inBrain):
 * without it the seal gives no rows, and every count is 0. The test "the seal from the service's
 * side" calls it that way on purpose. `claims` and `gaps` keep api.md's meaning (live claims, live
 * claims of kind gap) and come from `tally_sum`; with the Brain's kind, `holes` (boşluk) rides along once.
 */
export async function claimCounts(tx: Tx, brainId: string, kind?: BrainKind): Promise<Counts> {
  const rows = await tx.query<Counts>(
    `select ${kept("'facts:live'")} as claims, ${kept("'gaps:live'")} as gaps,
            (select max(created_at) from claim where brain_id = $1) as newest${
              kind === undefined
                ? ""
                : `,\n            (select count(*)::int ${HOLES_FROM}) as holes`
            }`,
    kind === undefined ? [brainId] : [brainId, kind],
  );
  return (
    rows[0] ?? { claims: 0, gaps: 0, newest: null, ...(kind === undefined ? {} : { holes: 0 }) }
  );
}

/** Live claims per section of this Brain's kind, in screen order, from the kept `area:<code>`. The caller names the Brain. */
export async function sectionCounts(
  tx: Tx,
  brainId: string,
  kind: BrainKind,
): Promise<SectionCount[]> {
  const rows = await tx.query(
    `select s.code, coalesce(bs.name, s.name) as name, coalesce(bs.color, s.color) as color,
            s.us_only, s.pos, ${kept("'area:' || s.code")} as claims
       from section s
       left join brain_section bs on bs.brain_id = $1 and bs.code = s.code  -- the Brain's own (0039)
      where s.brain_kind = $2 order by s.pos, s.code`,
    [brainId, kind],
  );
  return rows.map((r) => sectionCount.parse(r));
}

function card(row: BrainRow, counts: Counts): BrainCard {
  return brainCard.parse({
    id: row.id,
    kind: row.kind,
    slug: row.slug,
    name: row.name,
    state: row.state,
    life: row.life,
    sector: row.sector,
    phase: row.phase,
    next_meeting: row.next_meeting,
    claims: counts.claims,
    gaps: counts.gaps,
    hold_level3: row.hold_level3,
    delete_after: row.delete_after,
    color: row.color,
    ...(counts.holes === undefined ? {} : { holes: counts.holes }),
    // The newest claim's moment, of any state, or the Brain's own when it has none.
    updated_at: (counts.newest ?? row.created_at).toISOString(),
  });
}

const byName = new Intl.Collator("tr", { sensitivity: "base", numeric: true });

/** Our own Brain first, then by name as a Turkish reader sorts it. */
export function brainOrder(a: Pick<BrainCard, "kind" | "name" | "id">, b: typeof a): number {
  if ((a.kind === "own") !== (b.kind === "own")) return a.kind === "own" ? -1 : 1;
  return byName.compare(a.name, b.name) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

/**
 * Contract line F3.6: the Brain's jobs started today (first tasks, uploads too) and its steps' cost today, the day in
 * Europe/Istanbul that `spentToday` and GET /api/live/today count in. $1 is the Brain; `n` is the number of the
 * parameter that holds now. Only a parameter number goes into the text. Indexes: task_brain, run_step_brain.
 */
const todaySql = (n: number) => {
  const start = `(($${n}::timestamptz at time zone 'Europe/Istanbul')::date::timestamp at time zone 'Europe/Istanbul')`;
  const end = `$${n}::timestamptz + interval '1 millisecond'`;
  return `(select count(*)::int from task
                     where brain_id = $1 and parent_id is null and created_at >= ${start} and created_at < ${end}) as jobs_today,
            (select coalesce(sum(cost_usd), 0)::text from run_step
              where brain_id = $1 and at >= ${start} and at < ${end}) as usd_today`;
};

type TodayRow = { clashes: number; jobs_today: number; usd_today: string };
const todayOf = (r: TodayRow | undefined) => ({
  clashes: r?.clashes ?? 0,
  today: { jobs: r?.jobs_today ?? 0, usd: Number(r?.usd_today ?? 0) as number | null },
});

/** Contract line F3.6 for one Brain's page (the list folds the same two into its one statement). The caller names the Brain. */
async function clashesToday(tx: Tx, brainId: string, now: Date) {
  const rows = await tx.query<TodayRow>(
    `select ${kept("'queue:open:clash'")} as clashes, ${todaySql(2)}`,
    [brainId, now],
  );
  return todayOf(rows[0]);
}

const MOMENT = `'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'`;
/** A link reads today: not revoked, not locked, not run out. */
const READS = `(l.revoked_at is null and l.locked_at is null and l.expires_at > now())`;

/**
 * Contract line F3.2: the facts the share state is worked out from, in one scalar of the Brain's statement ($1 the
 * Brain, `on` the text of a boolean that says its phase may be public). The Brain's newest link that reads today, else
 * its newest link; its page opens (`share_open` rows with no part, F5.6) and the newest. Null when the phase cannot be public.
 */
const shareFacts = (on: string) => `case when ${on} then (select jsonb_build_object(
    'room', exists(select 1 from report r where r.brain_id = $1 and r.room),
    'link', (select jsonb_build_object(
               'link_id', l.id, 'reads', ${READS},
               'expires_at', to_char(l.expires_at at time zone 'UTC', ${MOMENT}),
               'opens', (select count(*) from share_open o where o.link_id = l.id and o.part is null)::int,
               'last_opened_at', (select to_char(max(o.at) at time zone 'UTC', ${MOMENT})
                                    from share_open o where o.link_id = l.id and o.part is null))
               from share_link l where l.brain_id = $1
              order by ${READS} desc, l.created_at desc, l.id desc limit 1))) end`;

export type ShareFacts = {
  room: boolean;
  link: {
    link_id: string;
    reads: boolean;
    expires_at: string;
    opens: number;
    last_opened_at: string | null;
  } | null;
} | null;

/** Only a Dış Beyin can be public: a company Brain in phase P0 or P1. A sector Brain and our own never are. */
export const publicPhase = (row: { kind: string; phase: Phase | null }): boolean =>
  row.kind === "company" && (row.phase === "P0" || row.phase === "P1");

/**
 * Contract line F3.2, the rule in one place. Not public (null): the phase is not P0 or P1, or there is no room edition
 * and no link. `draft` ("taslak"): no link reads today and there never was one (a room edition not approved yet, or
 * approved and no link made). `open` ("açık"): a link reads today: its fields. `ended` ("bitti"): there were links and
 * none reads today: the newest link's fields. "son gün" is the screen's work from `expires_at`.
 */
export function shareOf(facts: ShareFacts): BrainCard["share"] {
  if (facts === null || (!facts.room && facts.link === null)) return null;
  const l = facts.link;
  if (l === null) {
    return {
      state: SHARE_STATES[0],
      link_id: null,
      expires_at: null,
      opens: 0,
      last_opened_at: null,
    };
  }
  return {
    state: l.reads ? SHARE_STATES[1] : SHARE_STATES[2],
    link_id: l.link_id,
    expires_at: l.expires_at,
    opens: l.opens,
    last_opened_at: l.last_opened_at,
  };
}

/** The share state of one Brain, for the page (its own statement). The caller names the Brain. */
export async function shareOfBrain(tx: Tx, row: BrainRow): Promise<BrainCard["share"]> {
  if (!publicPhase(row)) return null;
  const rows = await tx.query<{ facts: ShareFacts }>(`select ${shareFacts("true")} as facts`, [
    row.id,
  ]);
  return shareOf(rows[0]?.facts ?? null);
}

/** Contract line C1: what Beyinler shows beside the counts. */
export type ListExtras = {
  /** Contract line F3.2: null when the Brain is not public. */
  share: BrainCard["share"];
  files: number;
  waiting: number;
  /** Contract line F3.6. `today.usd` is always worked out here; the route nulls it for a role that sees no money. */
  clashes: number;
  today: { jobs: number; usd: number | null };
  next_step: NextStep | null;
  health: null;
};

/**
 * Contract line C1, for one Brain of the list. The caller names the Brain (inBrain). `files` sums the `files` row of
 * each of its drops (one row per drop, by key); `waiting` is its kept `queue:open`; `next_step` comes from its gate.
 * `health` stays null until page 7's health rules are written (the field is fixed so the screen builds to it).
 */
export async function listExtras(
  tx: Tx,
  row: BrainRow,
  now: Date = new Date(),
): Promise<ListExtras> {
  // One statement per Brain, whatever its phase (brain-card.test.ts counts them).
  const gate = row.kind === "own" ? [] : gateItems(row.phase);
  const rows = await tx.query<{
    facts: ShareFacts;
    files: number;
    waiting: number;
    clashes: number;
    jobs_today: number;
    usd_today: string;
    since: string | null;
    ticked: string[] | null;
  }>(
    `select ${shareFacts("$3::boolean")} as facts,
            coalesce((select sum(t.n) from tally_sum t
                       where t.brain_id = $1 and t.batch_id is not null and t.key = 'files'), 0)::int as files,
            ${kept("'queue:open'")} as waiting,
            ${kept("'queue:open:clash'")} as clashes,
            ${todaySql(4)},
            (select to_char(max(e.at) at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')
               from phase_event e where e.brain_id = $1) as since,
            (select array_agg(w.item) from unnest($2::text[]) as w(item)
              where (select e.kind from phase_event e
                      where e.brain_id = $1 and e.kind <> 'move' and e.item = w.item
                      order by e.at desc, e.id desc limit 1) = 'tick') as ticked`,
    [row.id, gate, publicPhase(row), now],
  );
  const r = rows[0];
  const ticked = new Set(r?.ticked ?? []);
  const open = gate.find((item) => !ticked.has(item));
  return {
    share: shareOf(r?.facts ?? null),
    files: r?.files ?? 0,
    waiting: r?.waiting ?? 0,
    ...todayOf(r),
    next_step:
      open === undefined
        ? null
        : {
            item: open,
            owner: (PHASE_GATE_OWNER as Record<string, NextStep["owner"]>)[open] ?? "us",
            since: r?.since ?? row.created_at.toISOString(),
          },
    health: null,
  };
}

/** Every Brain's card. One transaction: each Brain is named in turn for its counts. */
export async function brainCards(tx: Tx, now: Date = new Date()): Promise<BrainCard[]> {
  const brains = await tx.query<BrainRow>(`select ${BRAIN_COLUMNS} from brain`);
  const cards: BrainCard[] = [];
  for (const row of brains) {
    const [counts, extras, asked] = await inBrain(tx, row.id, async () => [
      await claimCounts(tx, row.id, row.kind),
      await listExtras(tx, row, now),
      await deleteAsked(tx, row),
    ]);
    cards.push(brainCard.parse({ ...card(row, counts), ...extras, delete_asked: asked }));
  }
  return cards.sort(brainOrder);
}

export type BrainPage = { brain: BrainCard; summary: string | null; sections: SectionCount[] };

/** One Brain by its slug, with its sections. Null when there is none. */
export async function brainPage(
  tx: Tx,
  slug: string,
  hide: readonly string[] = [],
  now: Date = new Date(),
): Promise<BrainPage | null> {
  const rows = await tx.query<BrainRow>(`select ${BRAIN_COLUMNS} from brain where slug = $1`, [
    slug,
  ]);
  const row = rows[0];
  if (!row) return null;
  return inBrain(tx, row.id, async () => ({
    brain: {
      ...card(
        row,
        hide.length === 0
          ? await claimCounts(tx, row.id, row.kind)
          : await seenCounts(tx, row.id, row.kind, hide),
      ),
      delete_asked: await deleteAsked(tx, row),
      share: await shareOfBrain(tx, row),
      ...(await clashesToday(tx, row.id, now)),
    },
    summary: row.summary,
    sections: (await sectionCounts(tx, row.id, row.kind)).filter((s) => !hide.includes(s.code)),
  }));
}

/**
 * The card's counts without the areas in "hide" (C1.2: what a customer is answered). Counted from the rows, not the
 * kept tallies, which are kept for the whole Brain. The caller names the Brain.
 */
async function seenCounts(
  tx: Tx,
  brainId: string,
  kind: BrainKind,
  hide: readonly string[],
): Promise<Counts> {
  const rows = await tx.query<Counts>(
    `select (count(*) filter (where c.state = 'live'))::int as claims,
            (count(*) filter (where c.state = 'live' and c.kind = 'gap'))::int as gaps,
            max(c.created_at) as newest,
            (select count(*)::int ${HOLES_FROM} and q.section_code <> all($3::text[])) as holes
       from claim c where c.brain_id = $1 and c.section_code <> all($3::text[])`,
    [brainId, kind, hide],
  );
  return rows[0] ?? { claims: 0, gaps: 0, newest: null, holes: 0 };
}

/**
 * Makes a Brain. Answers "slug_taken" when another Brain has the slug, also when two are made
 * at the same moment: the second waits for the first and then writes nothing.
 */
export async function makeBrain(
  tx: Tx,
  input: {
    slug: string;
    name: string;
    kind: Exclude<BrainKind, "own">;
    state: BrainState;
    sector: string | null;
    madeBy: string;
    /** 0051: the identity confirmed at "Bu mu?" (company Brains only). */
    identity?: BrainIdentity;
  },
): Promise<BrainCard | "slug_taken" | { domain_taken: { slug: string; name: string } }> {
  const id = input.identity;
  // The domain is the Brain's identity: a Brain that has it already is named, and nothing is made.
  if (id) {
    const had = await brainOfDomain(tx, id.domain);
    if (had) return { domain_taken: had };
  }
  const rows = await tx.query<BrainRow>(
    `insert into brain (kind, slug, name, state, sector, phase,
                        domain, identity_state, identity_at, identity_by,
                        legal_name, legal_read_at, legal_outside, unit, since)
     values ($1, $2, $3, $4, $5, $6,
             $7, case when $7::text is null then 'none' else 'confirmed' end,
             case when $7::text is null then null else now() end,
             case when $7::text is null then null else $8::uuid end,
             $9, $10, $11, $12, $13::date)
     on conflict do nothing
     returning ${BRAIN_COLUMNS}`,
    [
      input.kind,
      input.slug,
      input.name,
      input.state,
      input.sector,
      PHASE_OF_STATE[input.state],
      id?.domain ?? null,
      input.madeBy,
      id?.legal_name ?? null,
      id?.legal_read_at ?? null,
      id?.legal_outside ?? null,
      id?.unit ?? null,
      id?.since ?? null,
    ],
  );
  const row = rows[0];
  if (!row) {
    // Two presses at once on one domain: the other one made it.
    const had = id ? await brainOfDomain(tx, id.domain) : null;
    return had ? { domain_taken: had } : "slug_taken";
  }
  await writeAudit(tx, input.madeBy, "brain.create", `brain:${row.id}`, {
    slug: row.slug,
    ...(id ? { domain: id.domain } : {}),
  });
  return card(row, { claims: 0, gaps: 0, newest: null });
}

/** The Brain whose identity is this domain (0051), or null. Names only: `brain` is not sealed. */
export async function brainOfDomain(
  tx: Tx,
  domain: string,
): Promise<{ slug: string; name: string } | null> {
  const rows = await tx.query<{ slug: string; name: string }>(
    "select slug, name from brain where domain = $1",
    [domain],
  );
  return rows[0] ?? null;
}

// ---------- Phase 3: the Map and the frame (migration 0015) ----------

/**
 * The Map of the Brain named first (inBrain): areas, things, ties and holes. Ids, names and counts
 * only, never a claim's text or a question's body. A thing merged into another is not listed: its claims and
 * ties count on the thing it went into (T8-5). Only live claims count.
 */
export async function brainMap(
  tx: Tx,
  brainId: string,
  kind: BrainKind,
  perArea: number,
  hide: readonly string[] = [],
  subgroupAt = 0,
  /** B-S5: the codes of the Brain's money and people areas. Left out: no `attention` is sent. */
  risky?: readonly string[],
): Promise<Omit<MapReply, "brain">> {
  // C1.2: "hide" names areas left out (a customer's answer): their things, holes and facts, and ties through them.
  const holes = (
    await tx.query<MapReply["holes"][number]>(
      `select q.section_code, q.code as question_code, q.label ${HOLES_FROM}
      order by s.pos, s.code, q.pos, q.code`,
      [brainId, kind],
    )
  ).filter((h) => !hide.includes(h.section_code));
  const counted = (await sectionCounts(tx, brainId, kind)).filter((s) => !hide.includes(s.code));
  const codes = counted.map((s) => s.code);
  // Every thing that is not merged, with its live claims, ranked in its section: subgroups first, then most claims,
  // then name, then id. Used by the three reads below; it holds no values, they are parameters.
  // T8-5: a thing merged into another stands for it. Its facts and links count on the thing it went into (the "root"),
  // through any chain of merges; "Geri al" (undoMerge) clears merged_into, so they come back on their own thing.
  // A subgroup (page 8 part 3, T8-4): $5 signs or more (a sign is a live claim about it or a live link to it), a hard
  // key on a live claim about it, or made by a person (claims in hidden areas are no sign). Only a subgroup is listed
  // ("shown"); every other thing counts in its area's rest, and a tie is drawn only between two shown things.
  // $5 = 0: every thing is a subgroup.
  const ranked = `tree (id, root, made_by) as (
      select t.id, t.id, t.made_by from thing t where t.brain_id = $1 and t.merged_into is null
      union all
      select t.id, tr.root, t.made_by from thing t join tree tr on t.merged_into = tr.id where t.brain_id = $1
    ), facts as (
      select tr.root as id, c.id as cid, c.created_at, c.trust, c.key_kind
        from claim c join tree tr on tr.id = c.about_id
       where c.brain_id = $1 and c.state = 'live' and c.section_code <> all($4::text[])
    ), signs as (
      select x.id, count(distinct x.cid)::int as n
        from (select id, cid from facts
              union all
              select tr.root, c.id from claim c join tree tr on tr.id = c.to_id
               where c.brain_id = $1 and c.state = 'live' and c.kind = 'relation'
                 and c.section_code <> all($4::text[])) x
       group by x.id
    ), scored as (
      select t.id, t.name, t.section_code, t.kind, count(f.cid)::int as claims,
             max(f.created_at) as latest,
             (count(f.cid) filter (where f.trust in ('checked', 'confirmed')))::int as checked,
             (exists (select 1 from tree m where m.root = t.id and m.made_by is not null)
              or coalesce(bool_or(f.key_kind is not null), false)
              or coalesce(max(g.n), 0) >= $5) as subgroup
        from thing t
        left join facts f on f.id = t.id
        left join signs g on g.id = t.id
       where t.brain_id = $1 and t.merged_into is null and t.section_code = any($2::text[])
       group by t.id
    ), ranked as (
      select *, subgroup and row_number() over (partition by section_code
                                                order by subgroup desc, claims desc, name, id) <= $3 as shown
        from scored
    )`;
  const things = await tx.query<{
    id: string;
    name: string;
    section_code: string;
    kind: string;
    claims: number;
    latest: Date | null;
    checked: number;
  }>(
    `with recursive ${ranked}
     select id::text, name, section_code, kind, claims, latest, checked
       from ranked where shown
      order by claims desc, name, id`,
    [brainId, codes, perArea, hide, subgroupAt],
  );
  const totals = await tx.query<{
    section_code: string;
    things: number;
    rest_things: number;
    rest_claims: number;
  }>(
    `with recursive ${ranked}
     select section_code, count(*)::int as things,
            (count(*) filter (where not shown))::int as rest_things,
            (coalesce(sum(claims) filter (where not shown), 0))::int as rest_claims
       from ranked group by section_code`,
    [brainId, codes, perArea, hide, subgroupAt],
  );
  // S2.8: the planner guesses about 1,000 rows for "tree" whatever the Brain holds (the row policy's "or" hides the
  // count), so on a large Brain it joined "ranked" by a loop over every row of it for every tie: 72 s for 20,000 things
  // and 40,000 ties, where hash joins take under a second. Loops are off for this one read, then set back as they were.
  const [{ was } = { was: "on" }] = await tx.query<{ was: string }>(
    "select current_setting('enable_nestloop') as was, set_config('enable_nestloop', 'off', true)",
  );
  const tied = await tx.query<{
    a: string;
    b: string | null;
    section_code: string | null;
    n: number;
  }>(
    `with recursive ${ranked},
     pairs as (
       select x.shown as lx, y.shown as ly,
              x.id as xi, y.id as yi, x.section_code as xs, y.section_code as ys
         from claim c
         join tree tx on tx.id = c.about_id
         join tree ty on ty.id = c.to_id
         join ranked x on x.id = tx.root
         join ranked y on y.id = ty.root
        where c.brain_id = $1 and c.state = 'live' and c.kind = 'relation' and tx.root <> ty.root
          and c.section_code <> all($4::text[])
     ), shaped as (
       select case when lx and ly then least(xi, yi)::text
                   when lx then xi::text
                   when ly then yi::text
                   else 'rest:' || least(xs, ys) end as a,
              case when lx and ly then greatest(xi, yi)::text end as b,
              case when lx and ly then null
                   when lx then ys
                   when ly then xs
                   else greatest(xs, ys) end as section_code
         from pairs
     )
     select a, b, section_code, count(*)::int as n
       from shaped group by a, b, section_code
      order by a, b nulls last, section_code`,
    [brainId, codes, perArea, hide, subgroupAt],
  );
  await tx.query("select set_config('enable_nestloop', $1, true)", [was]);
  const attention =
    risky === undefined
      ? null
      : await mapAttention(
          tx,
          brainId,
          things.map((t) => t.id),
          hide,
          risky,
        );
  const bySection = new Map(totals.map((r) => [r.section_code, r]));
  const sections = counted.map((s) => {
    const r = bySection.get(s.code);
    return {
      code: s.code,
      name: s.name,
      color: s.color,
      pos: s.pos,
      us_only: s.us_only,
      claims: s.claims,
      holes: holes.filter((h) => h.section_code === s.code).length,
      things: r?.things ?? 0,
      rest: { things: r?.rest_things ?? 0, claims: r?.rest_claims ?? 0 },
    };
  });
  const ties: MapReply["ties"] = [];
  const restTies: NonNullable<MapReply["rest_ties"]> = [];
  for (const t of tied) {
    if (t.b !== null) ties.push({ a: t.a, b: t.b, n: t.n });
    else restTies.push({ a: t.a, section_code: t.section_code ?? "", n: t.n });
  }
  return {
    sections,
    things: things.map(({ latest, ...t }) => ({
      ...t,
      latest_at: latest?.toISOString() ?? null,
      ...(attention
        ? { attention: attention.get(t.id) ?? { open: 0, clash: 0, unconfirmed: 0 } }
        : {}),
    })),
    ties,
    rest_ties: restTies,
    holes,
    total: {
      claims: sections.reduce((n, s) => n + s.claims, 0),
      ties: tied.reduce((n, t) => n + t.n, 0),
      holes: holes.length,
    },
  };
}

type Attention = NonNullable<MapReply["things"][number]["attention"]>;

/**
 * Contract line B-S5: what waits on each listed thing, in ONE statement over the listed ids. A thing's facts are the
 * ones its `claims` counts (live, outside the hidden areas, its own and those of things merged into it, through any
 * chain of merges). `open` and `clash` read queue_item by claim_id as the flags `waiting` and `clash` of mapFacts do
 * (queue_open_claim); `unconfirmed` is a fact in a money or people area whose trust is not confirmed. A thing with no
 * row has nothing waiting.
 */
export async function mapAttention(
  tx: Tx,
  brainId: string,
  ids: readonly string[],
  hide: readonly string[],
  risky: readonly string[],
): Promise<Map<string, Attention>> {
  if (ids.length === 0) return new Map();
  const rows = await tx.query<{ id: string } & Attention>(
    `with recursive tree (id, root) as (
       select t.id, t.id from thing t where t.brain_id = $1 and t.id = any($2::uuid[])
       union all
       select t.id, tr.root from thing t join tree tr on t.merged_into = tr.id where t.brain_id = $1
     ), facts as (
       select tr.root, c.id, c.section_code, c.trust
         from claim c join tree tr on c.about_id = tr.id
        where c.brain_id = $1 and c.state = 'live' and c.section_code <> all($3::text[])
     )
     select f.root::text as id,
            (count(distinct q.id) filter (where q.kind <> 'clash'))::int as open,
            (count(distinct f.id) filter (where q.kind = 'clash'))::int as clash,
            (count(distinct f.id) filter (where f.section_code = any($4::text[])
                                             and f.trust <> 'confirmed'))::int as unconfirmed
       from facts f
       left join queue_item q on q.brain_id = $1 and q.claim_id = f.id and q.state = 'open'
      group by f.root`,
    [brainId, ids, hide, risky],
  );
  return new Map(rows.map(({ id, ...a }) => [id, a]));
}

/** The Map of the Brain with this slug, or null when there is none. */
export async function brainMapOf(
  tx: Tx,
  slug: string,
  perArea: number,
  hide: readonly string[] = [],
  /** The subgroup line of a Brain by its slug (config/things.yaml). 0, or none given: every thing is shown. */
  subgroupAt: (slug: string) => number = () => 0,
  /** B-S5: config/sorter.yaml's money and people areas. Left out: no `attention`. */
  riskyAreas?: RiskyAreas,
): Promise<MapReply | null> {
  const rows = await tx.query<BrainRow>(`select ${BRAIN_COLUMNS} from brain where slug = $1`, [
    slug,
  ]);
  const row = rows[0];
  if (!row) return null;
  // S6.1: the Brain's own line (Ayarlar, Alanlar; brain_rule) wins over the file's. Read now, never stored per thing.
  const map = await inBrain(tx, row.id, async () =>
    brainMap(
      tx,
      row.id,
      row.kind,
      perArea,
      hide,
      (await ownLine(tx, row.id)) ?? subgroupAt(row.slug),
      riskyAreas ? riskyCodes(riskyAreas, row.kind) : undefined,
    ),
  );
  return { brain: { slug: row.slug, name: row.name, kind: row.kind, phase: row.phase }, ...map };
}

/**
 * The phase and the stored company card of the Brain with this slug, or null when there is none.
 * The card comes as stored: the route checks its shape. "brain" holds no knowledge, so no Brain is named.
 */
export async function brainCardOf(
  tx: Tx,
  slug: string,
): Promise<{ phase: Phase | null; card: unknown } | null> {
  const rows = await tx.query<{ phase: Phase | null; card: unknown }>(
    "select phase, card from brain where slug = $1",
    [slug],
  );
  return rows[0] ?? null;
}

/**
 * R4.2 (0071): whom each of these facts is about and the day it was true (its own date, else its page's), in the Brain
 * with this slug, for the card read. A fact with no scope or no date is left out. Ids only go in.
 */
export async function cardFacts(
  tx: Tx,
  slug: string,
  ids: readonly string[],
): Promise<Map<string, { scope: string; asOf: string }>> {
  const out = new Map<string, { scope: string; asOf: string }>();
  const brain = await tx.query<{ id: string }>("select id::text from brain where slug = $1", [
    slug,
  ]);
  const brainId = brain[0]?.id;
  if (!brainId || ids.length === 0) return out;
  const rows = await inBrain(tx, brainId, () =>
    tx.query<{ id: string; scope: string; as_of: string }>(
      `select c.id::text, c.scope, coalesce(c.true_from, r.doc_date)::text as as_of
         from claim c left join record r on r.brain_id = c.brain_id and r.id = c.record_id
        where c.brain_id = $1 and c.id = any($2::uuid[]) and c.scope is not null
          and coalesce(c.true_from, r.doc_date) is not null`,
      [brainId, [...new Set(ids)]],
    ),
  );
  for (const r of rows) out.set(r.id, { scope: r.scope, asOf: r.as_of });
  return out;
}
