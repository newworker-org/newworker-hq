// Reports build R3: what a topic's sheet is built from. One read, for a Brain, a topic and a scope, that collects through
// the seal everything the sheet's blocks of that topic could show, so that the model's step (R4) and the layout (R5)
// never query on their own. Code only: no model, no writing. The scope's facts are the ones the reporter reads
// (scopeSql of reports.ts: live, not a guess, idea or gap, not an unchecked page fact, within the Brain's level, from a
// record not removed); an area topic is the whole Brain filtered to one area's section by its name; a guest edition
// (`room`) adds the rule of claim_room_ok (ROOM_FACT) and shows no person. Every statement names the Brain (inBrain) and
// takes its values as parameters. A part the topic's blocks do not need is not read.

import { dropCounts, uploadSteps, uploadView } from "./jobs.js";
import {
  fill,
  levelOk,
  NOT_FACTS,
  ROOM_FACT,
  SECTION_JOIN,
  SHOWN_OK,
  scopeSql,
  TRUST_RANK,
  wholeLine,
} from "./reports.js";
import { inBrain, type Tx } from "./tx.js";

/** The scopes a gather takes: today's three, and the drop (the upload report). */
export type GatherScope = "brain" | "group" | "thing" | "batch";
/**
 * What a gather reads of a topic file (work/report-topics.ts: a `ReportTopic` fits). The caller loads the topics: this
 * module runs on a Worker too and reads no file.
 */
export type GatherTopic = {
  key: string;
  scopes: readonly string[];
  area: string | null;
  blocks: readonly { kind: string }[];
  peopleOnShare: "counts" | null;
  shareable: boolean;
};
export type GatherAt = { topic: GatherTopic; scope: GatherScope; key: string; room?: boolean };

/** The most each part holds. */
export const GATHER_MAX = {
  events: 40,
  things: 50,
  factsPerThing: 10,
  links: 40,
  quotes: 10,
  /** Claim ids carried by a line that stands for many facts (an area, a link, a kind). */
  claimsPerLine: 10,
  people: 50,
  kinds: 30,
  files: 50,
  factChars: 600,
  quoteMin: 20,
  quoteMax: 500,
} as const;

/** The parts of the material. A topic's blocks decide which are read. */
export type GatherPart =
  | "counts"
  | "events"
  | "things"
  | "links"
  | "quotes"
  | "sources"
  | "people"
  | "batch";

export type AreaCount = { code: string; name: string; count: number; claims: string[] };
export type EventLine = { claim: string; date: string; label: string };
/** A fact's words as a report line (wholeLine, 600 characters at most). Its numbers are read from `text` by R4's number check (work/report-rules.ts), not here: the data module cannot import it (import-graph). */
export type FactLine = { id: string; text: string; sensitivity: number };
export type ThingLine = {
  id: string;
  name: string;
  kind: string;
  type: string | null;
  /** All the live facts of the scope about it; `facts` holds the first of them. */
  count: number;
  facts: FactLine[];
  claims: string[];
};
export type KindCount = {
  kind: string;
  type: string | null;
  things: number;
  facts: number;
  claims: string[];
};
export type LinkEnd = { id: string; name: string; area: string | null };
export type LinkLine = {
  from: LinkEnd;
  to: LinkEnd;
  relation: string;
  count: number;
  claims: string[];
};
export type QuoteLine = { claim: string; text: string; who?: string; date?: string };
export type SourceKind = "site" | "haber" | "kayıt" | "dosya";
export type SourceCount = { kind: SourceKind; count: number };
export type PeopleMaterial = {
  /** The people (role things) the scope's facts are about. */
  count: number;
  /** Their names and facts: never in a guest edition. */
  named: ThingLine[] | null;
};
export type BatchMaterial = {
  files: number;
  read: number;
  /** R4: the steps after Okundu (uploadSteps): past the Sorter's split, and at rest as read. */
  sorted: number;
  understood: number;
  added: number;
  changed: number;
  clashing: number;
  waiting: number;
  unreadable: number;
  links: number;
  list: { id: string; title: string; state: string; docKind: string | null; claims: number }[];
};

export type ReportMaterial = {
  topic: string;
  scope: GatherScope;
  key: string;
  room: boolean;
  /** An area topic's area (the section's name), else null. */
  area: string | null;
  /** The parts that were read; the others are empty by design, not by lack of facts. */
  read: GatherPart[];
  counts: { total: number; areas: AreaCount[] };
  events: EventLine[];
  things: ThingLine[];
  kinds: KindCount[];
  links: LinkLine[];
  quotes: QuoteLine[];
  sources: SourceCount[];
  people: PeopleMaterial | null;
  batch: BatchMaterial | null;
};

/** A gather that cannot be made: an unknown topic, a topic that does not serve the scope, a bad key. */
export class GatherRefused extends Error {}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// ---------- pure parts ----------

/** Whether the topic serves the scope: an area topic is the whole Brain's scope with its area. Throws GatherRefused. */
export function checkScope(topic: GatherTopic, at: GatherAt): void {
  const served =
    topic.scopes.includes(at.scope) || (at.scope === "brain" && topic.scopes.includes("area"));
  if (!served) throw new GatherRefused(`topic ${topic.key} does not serve scope ${at.scope}`);
  if (at.scope === "brain" && at.key !== "") throw new GatherRefused("scope brain has no key");
  if ((at.scope === "group" || at.scope === "thing" || at.scope === "batch") && at.key === "")
    throw new GatherRefused(`scope ${at.scope} needs a key`);
  if ((at.scope === "thing" || at.scope === "batch") && !UUID.test(at.key))
    throw new GatherRefused(`scope ${at.scope} needs a uuid`);
  if (at.room === true && at.scope !== "brain")
    throw new GatherRefused("only the whole Brain has a guest edition");
  if (at.room === true && !topic.shareable)
    throw new GatherRefused(`topic ${topic.key} has no guest edition`);
}

/** The parts a topic's blocks need at this scope. Counts and sources are always read: the sheet's foot and figures. */
export function partsOf(topic: GatherTopic, scope: GatherScope): GatherPart[] {
  const has = (...kinds: string[]) => topic.blocks.some((b) => kinds.includes(b.kind));
  const parts: GatherPart[] = ["counts", "sources"];
  if (has("timeline")) parts.push("events");
  if (has("ranked", "share", "figures")) parts.push("things");
  if (has("links")) parts.push("links");
  if (has("quote")) parts.push("quotes");
  if (
    scope !== "batch" &&
    (topic.peopleOnShare !== null || topic.area === "İnsanlar" || topic.area === null)
  )
    parts.push("people");
  if (scope === "batch") parts.push("batch");
  return parts;
}

/** The sheet foot's kind of a record kind: site (a page), haber (a notice), kayıt (a registry), dosya (anything we hold). */
export function sourceKind(recordKind: string): SourceKind {
  if (recordKind === "web") return "site";
  if (recordKind === "notice") return "haber";
  if (recordKind === "registry") return "kayıt";
  return "dosya";
}

const SOURCE_ORDER: SourceKind[] = ["site", "haber", "kayıt", "dosya"];

/** Counts of records by their kind, joined into the sheet's four kinds, in the foot's order; none with no record. */
export function sourcesOf(rows: { kind: string; n: number }[]): SourceCount[] {
  const sum = new Map<SourceKind, number>();
  for (const r of rows) sum.set(sourceKind(r.kind), (sum.get(sourceKind(r.kind)) ?? 0) + r.n);
  return SOURCE_ORDER.flatMap((kind) => {
    const count = sum.get(kind) ?? 0;
    return count > 0 ? [{ kind, count }] : [];
  });
}

const factLine = (r: { id: string; body: string; sensitivity: number }): FactLine => ({
  id: r.id,
  text: wholeLine(r.body, GATHER_MAX.factChars),
  sensitivity: r.sensitivity,
});

/** Rows of `thing x fact` (the thing's first facts, ranked) as things, in the order they came. */
export function thingsOf(
  rows: {
    tid: string;
    name: string;
    kind: string;
    type_key: string | null;
    n: number;
    id: string;
    body: string;
    sensitivity: number;
  }[],
): ThingLine[] {
  const out = new Map<string, ThingLine>();
  for (const r of rows) {
    let t = out.get(r.tid);
    if (!t) {
      t = {
        id: r.tid,
        name: r.name,
        kind: r.kind,
        type: r.type_key,
        count: r.n,
        facts: [],
        claims: [],
      };
      out.set(r.tid, t);
    }
    t.facts.push(factLine(r));
    t.claims.push(r.id);
  }
  return [...out.values()];
}

// ---------- the reads ----------

/** The SQL a scope's facts stand on: the pieces every statement shares. */
type Frame = {
  args: unknown[];
  from: string;
  /** The facts' conditions without the guest edition's rule. */
  open: string;
  /** With it. */
  pred: string;
  person: string;
  level: string;
  /** The next parameter number after `args` (and the Brain). */
  next: number;
};

function frameOf(at: GatherAt, area: string | null, room: boolean): Frame {
  const s = scopeSql({
    scope: at.scope === "batch" ? "brain" : at.scope,
    key: at.scope === "batch" ? "" : at.key,
  });
  const args: unknown[] = at.scope === "batch" ? [at.key] : [...s.args];
  let where = s.where;
  if (at.scope === "batch") where += " and rr.batch_id = $2::uuid";
  if (area !== null) {
    args.push(area);
    where += ` and sc.name = $${args.length + 1}`;
  }
  const from = `claim c ${s.joins} ${s.fullJoins} ${at.scope === "thing" ? SECTION_JOIN : ""}`;
  const open = `c.brain_id = $1 and c.state = 'live' and c.kind not in ${NOT_FACTS} and ${SHOWN_OK}
      and ${levelOk(s.level)} and ${where}`;
  return {
    args,
    from,
    open,
    pred: room ? `${open} and ${fill(ROOM_FACT, s)}` : open,
    person: fill("{person}", s),
    level: s.level,
    next: args.length + 2,
  };
}

const CLAIMS = GATHER_MAX.claimsPerLine;

async function readCounts(tx: Tx, brainId: string, f: Frame) {
  const rows = await tx.query<{ code: string; name: string; n: number; claims: string[] }>(
    `with base as (
       select c.id, c.created_at, ${TRUST_RANK} as tr,
              case when ${f.person} then '~people' else c.section_code end as code,
              case when ${f.person} then 'İnsanlar' else sc.name end as name
         from ${f.from} where ${f.pred}),
     r as (select b.*, row_number() over (partition by b.code order by b.tr, b.created_at desc, b.id) as rn,
                  count(*) over (partition by b.code) as n from base b)
     select code, name, max(n)::int as n, array_agg(id::text order by rn) filter (where rn <= $${f.next}::int) as claims
       from r group by code, name order by max(n) desc, code`,
    [brainId, ...f.args, CLAIMS],
  );
  const areas = rows.map((r) => ({
    code: r.code,
    name: r.name,
    count: r.n,
    claims: r.claims ?? [],
  }));
  return { total: areas.reduce((n, a) => n + a.count, 0), areas };
}

async function readEvents(tx: Tx, brainId: string, f: Frame): Promise<EventLine[]> {
  const half = GATHER_MAX.events / 2;
  return tx.query<EventLine>(
    `with e as (
       select c.id, c.id::text as claim, to_char(c.true_from, 'YYYY-MM-DD') as date, c.short as label, c.true_from,
              row_number() over (order by c.true_from, c.id) as a,
              row_number() over (order by c.true_from desc, c.id desc) as d
         from ${f.from}
        where ${f.pred} and not ${f.person} and c.kind <> 'relation'
          and c.true_from is not null and c.date_basis = 'stated')
     select claim, date, label from e where a <= $${f.next}::int or d <= $${f.next}::int order by true_from, id`,
    [brainId, ...f.args, half],
  );
}

const THING_JOINS = `join thing gx on gx.id = c.about_id and gx.brain_id = c.brain_id
       join thing tz on tz.id = coalesce(gx.merged_into, gx.id) and tz.brain_id = c.brain_id and tz.merged_into is null`;

/** The things the scope's facts are about (or, with `roles`, the people), most facts first, each with its first facts. */
async function readThings(
  tx: Tx,
  brainId: string,
  f: Frame,
  o: { roles: boolean; room: boolean; limit: number },
): Promise<ThingLine[]> {
  const kindIs = o.roles ? "tz.kind = 'role'" : "tz.kind <> 'role'";
  // People are counted from facts the guest edition would not carry, and so never through the room rule.
  const pred = o.roles ? f.open : f.pred;
  const thingLevel = o.room ? "coalesce(tz.sensitivity, 1) <= 2" : "true";
  const rows = await tx.query<Parameters<typeof thingsOf>[0][number]>(
    `with f as (
       select c.id, c.body, c.sensitivity, c.created_at, ${TRUST_RANK} as tr,
              tz.id as tid, tz.name, tz.kind, tz.type_key
         from ${f.from} ${THING_JOINS}
        where ${pred} and ${kindIs} and ${o.roles ? "true" : `not ${f.person}`} and ${thingLevel}
          and ${levelOk("coalesce(tz.sensitivity, 1)")}),
     cnt as (select tid, count(*)::int as n from f group by tid),
     top as (select tid, n from cnt order by n desc, tid limit $${f.next}::int),
     r as (select f.*, top.n, row_number() over (partition by f.tid order by f.tr, f.created_at desc, f.id) as rn
             from f join top on top.tid = f.tid)
     select tid::text, name, kind, type_key, n, id::text as id, body, sensitivity::int as sensitivity
       from r where rn <= $${f.next + 1}::int order by n desc, tid, rn`,
    [brainId, ...f.args, o.limit, GATHER_MAX.factsPerThing],
  );
  return thingsOf(rows);
}

async function readKinds(tx: Tx, brainId: string, f: Frame): Promise<KindCount[]> {
  const rows = await tx.query<{
    kind: string;
    type_key: string | null;
    things: number;
    facts: number;
    claims: string[];
  }>(
    `with f as (
       select c.id, c.created_at, ${TRUST_RANK} as tr, tz.id as tid, tz.kind, tz.type_key,
              row_number() over (partition by tz.kind, tz.type_key order by ${TRUST_RANK}, c.created_at desc, c.id) as rn
         from ${f.from} ${THING_JOINS}
        where ${f.pred} and tz.kind <> 'role' and not ${f.person} and ${levelOk("coalesce(tz.sensitivity, 1)")})
     select kind, type_key, count(distinct tid)::int as things, count(*)::int as facts,
            array_agg(id::text order by rn) filter (where rn <= $${f.next}::int) as claims
       from f group by kind, type_key order by count(*) desc, kind, type_key nulls last limit $${f.next + 1}::int`,
    [brainId, ...f.args, CLAIMS, GATHER_MAX.kinds],
  );
  return rows.map((r) => ({
    kind: r.kind,
    type: r.type_key,
    things: r.things,
    facts: r.facts,
    claims: r.claims ?? [],
  }));
}

async function readLinks(tx: Tx, brainId: string, f: Frame, room: boolean): Promise<LinkLine[]> {
  const area = (t: string) =>
    `(select s.name from section s where s.brain_kind = (select kind from brain where id = $1) and s.code = ${t}.section_code)`;
  const ends = room
    ? "and coalesce(lf.sensitivity, 1) <= 2 and coalesce(lt.sensitivity, 1) <= 2"
    : "";
  const rows = await tx.query<{
    fid: string;
    fname: string;
    farea: string | null;
    tid: string;
    tname: string;
    tarea: string | null;
    relation: string;
    n: number;
    claims: string[];
  }>(
    `with g as (
       select lf.id as fid, lf.name as fname, ${area("lf")} as farea,
              lt.id as tid, lt.name as tname, ${area("lt")} as tarea, c.relation,
              count(*)::int as n,
              (array_agg(c.id::text order by ${TRUST_RANK}, c.created_at desc, c.id))[1:$${f.next}::int] as claims
         from ${f.from}
         join thing la on la.id = c.about_id and la.brain_id = c.brain_id
         join thing lb on lb.id = c.to_id and lb.brain_id = c.brain_id
         join thing lf on lf.id = coalesce(la.merged_into, la.id) and lf.brain_id = c.brain_id and lf.merged_into is null
         join thing lt on lt.id = coalesce(lb.merged_into, lb.id) and lt.brain_id = c.brain_id and lt.merged_into is null
        where ${f.pred} and c.kind = 'relation' and lf.id <> lt.id and lf.kind <> 'role' and lt.kind <> 'role'
          and not ${f.person} ${ends}
          and ${levelOk("greatest(coalesce(lf.sensitivity, 1), coalesce(lt.sensitivity, 1))")}
        group by lf.id, lt.id, c.relation)
     select * from g order by n desc, fname, tname, relation limit $${f.next + 1}::int`,
    [brainId, ...f.args, CLAIMS, GATHER_MAX.links],
  );
  return rows.map((r) => ({
    from: { id: r.fid, name: r.fname, area: r.farea },
    to: { id: r.tid, name: r.tname, area: r.tarea },
    relation: r.relation,
    count: r.n,
    claims: r.claims ?? [],
  }));
}

async function readQuotes(tx: Tx, brainId: string, f: Frame, room: boolean): Promise<QuoteLine[]> {
  const rows = await tx.query<{
    claim: string;
    text: string;
    who: string | null;
    date: string | null;
  }>(
    `select c.id::text as claim, c.quote as text,
            case when ${room ? "rr.kind in ('web', 'registry', 'notice')" : "true"} then rr.title end as who,
            to_char(case when c.date_basis = 'stated' then c.true_from
                         when rr.doc_date_basis = 'stated' then rr.doc_date end, 'YYYY-MM-DD') as date
       from ${f.from} join passage p on p.id = c.passage_id and p.record_id = c.record_id
      where ${f.pred} and not ${f.person} and c.kind <> 'relation'
        and c.trust in ('checked', 'confirmed')
        and char_length(c.quote) between $${f.next}::int and $${f.next + 1}::int
        and ${levelOk("coalesce(p.sensitivity, 1)")} ${room ? "and coalesce(p.sensitivity, 1) <= 2" : ""}
      order by (c.kind = 'quote') desc, ${TRUST_RANK}, c.created_at desc, c.id
      limit $${f.next + 2}::int`,
    [brainId, ...f.args, GATHER_MAX.quoteMin, GATHER_MAX.quoteMax, GATHER_MAX.quotes],
  );
  return rows.map((r) => ({
    claim: r.claim,
    text: r.text,
    ...(r.who ? { who: r.who } : {}),
    ...(r.date ? { date: r.date } : {}),
  }));
}

async function readSources(tx: Tx, brainId: string, f: Frame): Promise<SourceCount[]> {
  const rows = await tx.query<{ kind: string; n: number }>(
    `select rr.kind, count(distinct rr.id)::int as n from ${f.from}
      where ${f.pred} and rr.id is not null group by rr.kind`,
    [brainId, ...f.args],
  );
  return sourcesOf(rows);
}

async function readPeople(
  tx: Tx,
  brainId: string,
  f: Frame,
  room: boolean,
): Promise<PeopleMaterial> {
  const rows = await tx.query<{ n: number }>(
    `select count(distinct tz.id)::int as n from ${f.from} ${THING_JOINS}
      where ${f.open} and tz.kind = 'role' and ${levelOk("coalesce(tz.sensitivity, 1)")}`,
    [brainId, ...f.args],
  );
  const count = rows[0]?.n ?? 0;
  if (room || count === 0) return { count, named: room ? null : [] };
  return {
    count,
    named: await readThings(tx, brainId, f, { roles: true, room, limit: GATHER_MAX.people }),
  };
}

async function readBatch(tx: Tx, brainId: string, batchId: string): Promise<BatchMaterial> {
  const counts = await dropCounts(tx, brainId, batchId, true);
  const view = uploadView(counts);
  const steps = uploadSteps(counts);
  const list = await inBrain(tx, brainId, () =>
    tx.query<{ id: string; title: string; state: string; doc_kind: string | null; claims: number }>(
      `select r.id::text, r.title, r.state, r.doc_kind,
              (select count(*)::int from claim c where c.brain_id = r.brain_id and c.record_id = r.id and c.state = 'live') as claims
         from record r
        where r.brain_id = $1 and r.batch_id = $2::uuid and ${levelOk("r.sensitivity")}
        order by r.fetched_at, r.id limit $3::int`,
      [brainId, batchId, GATHER_MAX.files],
    ),
  );
  return {
    files: steps.arrived,
    read: steps.read,
    sorted: steps.sorted,
    understood: steps.understood,
    added: view.facts_added,
    changed: view.changed,
    clashing: counts["change:clash"] ?? 0,
    waiting: view.facts_waiting,
    unreadable: view.unreadable,
    links: view.links_added,
    list: list.map((r) => ({
      id: r.id,
      title: r.title,
      state: r.state,
      docKind: r.doc_kind,
      claims: r.claims,
    })),
  };
}

/**
 * The material of a topic's sheet for a scope. Reads only the parts the topic's blocks need (`read` names them). With
 * `room` only facts that pass the guest edition's rule are read, there is no `view`, and people are a count.
 */
export async function gather(tx: Tx, brainId: string, at: GatherAt): Promise<ReportMaterial> {
  const topic = at.topic;
  checkScope(topic, at);
  const room = at.room === true;
  const parts = partsOf(topic, at.scope);
  const f = frameOf(at, at.scope === "brain" ? topic.area : null, room);
  const material: ReportMaterial = {
    topic: topic.key,
    scope: at.scope,
    key: at.key,
    room,
    area: at.scope === "brain" ? topic.area : null,
    read: parts,
    counts: { total: 0, areas: [] },
    events: [],
    things: [],
    kinds: [],
    links: [],
    quotes: [],
    sources: [],
    people: null,
    batch: null,
  };
  await inBrain(tx, brainId, async () => {
    if (parts.includes("counts")) material.counts = await readCounts(tx, brainId, f);
    if (parts.includes("sources")) material.sources = await readSources(tx, brainId, f);
    if (parts.includes("events")) material.events = await readEvents(tx, brainId, f);
    if (parts.includes("things")) {
      material.things = await readThings(tx, brainId, f, {
        roles: false,
        room,
        limit: GATHER_MAX.things,
      });
      material.kinds = await readKinds(tx, brainId, f);
    }
    if (parts.includes("links")) material.links = await readLinks(tx, brainId, f, room);
    if (parts.includes("quotes")) material.quotes = await readQuotes(tx, brainId, f, room);
    if (parts.includes("people")) material.people = await readPeople(tx, brainId, f, room);
  });
  if (parts.includes("batch")) material.batch = await readBatch(tx, brainId, at.key);
  return material;
}

/**
 * R4: the kind of source (site, haber, kayıt, dosya) each of these facts stands on, for the readings that join two kinds.
 * A fact with no record (or one removed) has none and is not in the answer. Names the Brain; ids as parameters.
 */
export async function sourceKindsOf(
  tx: Tx,
  brainId: string,
  claimIds: string[],
): Promise<Record<string, SourceKind>> {
  if (claimIds.length === 0) return {};
  const rows = await inBrain(tx, brainId, () =>
    tx.query<{ id: string; kind: string }>(
      `select c.id::text as id, r.kind from claim c
         join record r on r.id = c.record_id and r.brain_id = c.brain_id
        where c.brain_id = $1 and c.id = any($2::uuid[]) and r.removed_at is null`,
      [brainId, claimIds],
    ),
  );
  return Object.fromEntries(rows.map((r) => [r.id, sourceKind(r.kind)] as const));
}
