// Bekleyen, the Queue (api.md C7), and the clash groups (api.md, "Clash groups"): what a person's decision does.
//
// `queue_item` is not a knowledge table, so the list reads it across Brains. The facts an item points at are sealed:
// every read or write of a fact, a thing, a type or a group goes through `inBrain` with the item's own brain_id.
// SQL takes parameters only. Facts first, then the queue items (the order of every data module); a guarded update
// that finds no row throws, and the piece of work rolls back (see `QueueRefusal`).
//
// Brain words: nothing a person typed is written to queue_item, run_step or audit. A note on one item is accepted and
// not kept (the table has no column for it); a note on a group is kept in clash_group.note, which is sealed.

import {
  type BrainLife,
  type CLASH_DECISIONS,
  CLASH_GROUP_ITEMS_SHOWN,
  type decideBody,
  decideBodyFor,
  isClosedLife,
  type QueueItemKind,
  questionPayload,
  queueLine,
  RAISABLE_CAPS,
  sortItemPayload,
} from "@hq/contracts";
import { z } from "zod";
import { writeAudit } from "./audit.js";
import { ChangeRefusal, decideSet } from "./changes.js";
import { shownBody, shownShort } from "./gap-words.js";
import { answeredItem, capNotRaised } from "./jobs.js";
import { decideMatch } from "./match.js";
import { systemTick } from "./phases.js";
import { fileLines, IS_SORTER, sorterOpen } from "./queue-files.js";
import { stopRoundQueued } from "./rounds.js";
import { inBrain, type Tx } from "./tx.js";

/**
 * Task F11.2: "İkisi de doğru" with a day: each new fact is true from that day, as the person stated it. A fact that
 * already ends before that day is refused (400), so the decision is rolled back whole.
 */
async function trueFrom(tx: Tx, brainId: string, ids: string[], day: string): Promise<void> {
  const rows = await tx.query<{ id: string; fits: boolean }>(
    `update claim set true_from = case when true_to is null or true_to >= $3::date then $3::date else true_from end,
                      date_basis = case when true_to is null or true_to >= $3::date then 'stated' else date_basis end
      where brain_id = $1 and id = any($2::uuid[])
      returning id::text, (true_to is null or true_to >= $3::date) as fits`,
    [brainId, ids, day],
  );
  if (rows.some((r) => !r.fits)) {
    throw new QueueRefusal("bad_request", "the new fact ends before that day");
  }
}

/** A refusal the route answers. Thrown, so a piece of work that wrote something rolls back. */
export class QueueRefusal extends Error {
  constructor(
    readonly code:
      | "not_found"
      | "already_decided"
      | "brain_archived"
      | "not_allowed"
      | "bad_request"
      | "room_report_stale",
    readonly detail?: string,
  ) {
    super(detail ?? code);
  }
}

type ClashDecision = (typeof CLASH_DECISIONS)[number];
type DecideBody = z.infer<typeof decideBody>;
type QueueLine = z.infer<typeof queueLine>;

// ---------- the line of an item ----------
const ISO = `to_char(q.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;
/** The columns of a QueueLine. `points_at` is worked out from the row in this order (api.md C7). */
const LINE = `select q.id::text as id, q.kind, q.title, q.state, ${ISO} as created_at, q.group_id::text as group_id,
       q.brain_id::text as brain_id, b.slug as brain_slug, b.name as brain_name,
       case when q.payload->>'change_set_id' is not null then 'change_set'
            when q.kind = 'approve' and q.payload->>'report_id' is not null then 'report'
            when q.claim_id is not null then 'claim'
            when q.kind = 'proposal' and q.payload->>'brain_type_key' is not null then 'brain_type'
            when q.kind = 'match' and q.payload->>'match_id' is not null then 'thing_match'
            when q.record_id is not null then 'record'
            when q.task_id is not null then 'task' end as at_type,
       case when q.payload->>'change_set_id' is not null then q.payload->>'change_set_id'
            when q.kind = 'approve' and q.payload->>'report_id' is not null then q.payload->>'report_id'
            when q.claim_id is not null then q.claim_id::text
            when q.kind = 'proposal' and q.payload->>'brain_type_key' is not null then q.payload->>'brain_type_key'
            when q.kind = 'match' and q.payload->>'match_id' is not null then q.payload->>'match_id'
            when q.record_id is not null then q.record_id::text
            when q.task_id is not null then q.task_id::text end as at_id,
       case when q.kind in ('clash', 'approve') then q.payload->'other_claim_ids' end as other_ids,
       case when q.kind = 'question' then q.payload end as question,
       case when q.kind = 'spend' then q.payload->>'cap' end as cap,
       case when q.kind = 'spend' then q.payload->>'cap_usd' end as cap_usd,
       case when q.kind = 'spend' then q.payload->>'spent_usd' end as cap_spent_usd,
       case when q.kind = 'allowance' then q.payload end as allowance,
       case when q.kind in ('danger', 'danger_day') then q.payload end as danger,
       case when q.kind = 'danger' then (select p.name from person p where p.id::text = q.payload->>'asked_by')
       end as danger_asker,
       case when q.kind = 'spend' then (select count(*)::int from task w
                                          where w.state = 'person' and w.wait_item = q.id) end as cap_waiting,
       -- F11.7 (gap 7): the job the cap stopped, for the card's road (GET jobs/:id, the round's live read).
       case when q.kind = 'spend' then (select json_build_object('id', coalesce(t.root_id, t.id)::text,
                                                                 'worker', coalesce(rt.worker, t.worker),
                                                                 'kind', coalesce(rt.kind, t.kind))
                                          from task t left join task rt on rt.id = t.root_id
                                         where t.id = q.task_id) end as cap_job,
       -- F11.3 (gap 5): the worker of the first task of the item's job, which names its team (config/teams.yaml).
       (select coalesce(rt.worker, t.worker) from task t left join task rt on rt.id = t.root_id
         where t.id = q.task_id) as job_worker,
       -- F11.3 (gap 6): which approval an approve item is: a team's output at its gate, or a draft Brain's room edition.
       case when q.kind = 'approve' and q.payload ? 'team_gate' then 'team_output'
            when q.kind = 'approve' and q.payload ? 'report_id' then 'draft_brain' end as approval,
       -- F11.6 (gap 5): the worker of the task that asks, for its place among its team's steps ("adım 3 / 5").
       case when q.kind in ('question', 'approve') then (select t.worker from task t where t.id = q.task_id)
       end as ask_worker
  from queue_item q left join brain b on b.id = q.brain_id`;

type LineRow = {
  id: string;
  kind: QueueItemKind;
  title: string;
  state: "open" | "done" | "dismissed";
  created_at: string;
  group_id: string | null;
  brain_id: string | null;
  brain_slug: string | null;
  brain_name: string | null;
  at_type: NonNullable<QueueLine["points_at"]>["type"] | null;
  at_id: string | null;
  other_ids: unknown;
  question: unknown;
  cap: string | null;
  cap_waiting: number | null;
  cap_job: { id: string; worker: string; kind: string } | null;
  cap_usd: string | null;
  cap_spent_usd: string | null;
  allowance: unknown;
  danger: unknown;
  danger_asker: string | null;
  job_worker: string | null;
  approval: "team_output" | "draft_brain" | null;
  ask_worker: string | null;
};

/**
 * The older ids of a line, as the payload holds them: all or nothing (one bad id leaves the whole field out, so the
 * first id stays the one the clash group is keyed on), each id once. Brain and level are checked in `ownIds`.
 */
function olderIds(raw: unknown): string[] {
  const all = z.array(sortItemPayload.shape.other_claim_ids.element).safeParse(raw);
  return all.success ? [...new Set(all.data)] : [];
}

/** Only ids of facts of the line's own Brain stay, read in that Brain (the payload is not sealed and not trusted). */
async function ownIds(tx: Tx, rows: LineRow[]): Promise<Map<string, Set<string>>> {
  const wanted = new Map<string, Set<string>>();
  for (const r of rows) {
    if (r.brain_id === null) continue;
    const set = wanted.get(r.brain_id) ?? new Set<string>();
    for (const id of olderIds(r.other_ids)) set.add(id);
    wanted.set(r.brain_id, set);
  }
  const found = new Map<string, Set<string>>();
  for (const [brainId, set] of wanted) {
    if (set.size === 0) continue;
    const ids = await inBrain(tx, brainId, async () =>
      tx.query<{ id: string }>(
        "select id::text as id from claim where brain_id = $1::uuid and id = any($2::uuid[])",
        [brainId, [...set]],
      ),
    );
    found.set(brainId, new Set(ids.map((i) => i.id)));
  }
  return found;
}

/**
 * The title of a line is a string with parts: `headline US original`, US being U+001F. The headline is what the row
 * says (a fact's short line); the original is what the item was stored with (a fact's area), which the list groups by.
 * A match item has `question US name A US source A US name B US source B US noun`. The contract has no field for these
 * yet (see the report of SW1); a title with no US is the stored one, as before. The screen reads it in
 * apps/hq/src/waiting/words.ts (`parts`).
 */
export const US = "\u001f";
const NOUN: Record<string, [string, string]> = {
  role: ["kişi", "Bu iki kişi aynı mı?"],
  org: ["şirket", "Bu iki şirket aynı mı?"],
  company: ["şirket", "Bu iki şirket aynı mı?"],
  // data/match.ts matches a build with the companies (org, company, build).
  build: ["şirket", "Bu iki şirket aynı mı?"],
  project: ["proje", "Bu iki proje aynı mı?"],
};
/** A part never holds U+001F: every C0 control character in it becomes a space, so the count of parts holds. */
// biome-ignore lint/suspicious/noControlCharactersInRegex: the control characters are what is taken out.
const C0 = /[\u0000-\u001f]/g;
const part = (text: string): string => text.replace(C0, " ");
const pack = (texts: string[]): string => texts.map(part).join(US);
/** The plain form: MATCH_WORD in apps/hq/src/waiting/words.ts gives "Aynı" / "Farklı" for a noun it does not know. */
const PLAIN: [string, string] = ["şey", "Bu ikisi aynı mı?"];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Reads, per Brain and in keyed statements, the short line of each fact and the two things of each match.
 * Risk (contract list): the packed title carries a fact's short line and a person-thing's name (`role`, level 3) to
 * every reader of GET /api/queue, with no level check, while GET things/:id answers 404 below level 3. In v1 every
 * reader is level 4, so nothing leaks today; when levels arrive, these parts must be left out above the reader's level.
 */
async function wordsOf(tx: Tx, rows: LineRow[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const byBrain = new Map<string, { claims: Set<string>; matches: Set<string> }>();
  for (const r of rows) {
    if (r.brain_id === null || r.at_id === null) continue;
    const want = byBrain.get(r.brain_id) ?? { claims: new Set(), matches: new Set() };
    if (r.at_type === "claim" && UUID.test(r.at_id)) want.claims.add(r.at_id);
    if (r.at_type === "thing_match" && UUID.test(r.at_id)) want.matches.add(r.at_id);
    byBrain.set(r.brain_id, want);
  }
  const short = new Map<string, string>();
  const match = new Map<string, string>();
  for (const [brainId, want] of byBrain) {
    await inBrain(tx, brainId, async () => {
      if (want.claims.size > 0) {
        const found = await tx.query<{ id: string; short: string }>(
          // B-S6: a gap an Ask left by its neutral line (data/gap-words.ts).
          `select c.id::text as id, ${shownShort("c")} as short from claim c
            where c.brain_id = $1::uuid and c.id = any($2::uuid[])`,
          [brainId, [...want.claims]],
        );
        for (const c of found) short.set(c.id, c.short);
      }
      if (want.matches.size > 0) {
        const found = await tx.query<{
          id: string;
          a_name: string;
          a_kind: string;
          b_kind: string;
          b_name: string;
          a_src: string | null;
          b_src: string | null;
        }>(
          `select m.id::text as id, ta.name as a_name, ta.kind as a_kind, tb.kind as b_kind, tb.name as b_name,
                  (select r.title from claim c join record r on r.id = c.record_id and r.brain_id = $1::uuid
                    where c.brain_id = $1::uuid and c.about_id = ta.id order by c.created_at, c.id limit 1) as a_src,
                  (select r.title from claim c join record r on r.id = c.record_id and r.brain_id = $1::uuid
                    where c.brain_id = $1::uuid and c.about_id = tb.id order by c.created_at, c.id limit 1) as b_src
             from thing_match m
             join thing ta on ta.id = m.a_id and ta.brain_id = m.brain_id
             join thing tb on tb.id = m.b_id and tb.brain_id = m.brain_id
            where m.brain_id = $1::uuid and m.id = any($2::uuid[])`,
          [brainId, [...want.matches]],
        );
        for (const m of found) {
          // The noun of both sides; when the two differ (or have none) the plain form: "Bu ikisi aynı mı?", "Aynı".
          const na = NOUN[m.a_kind];
          const [noun, question] = na !== undefined && NOUN[m.b_kind]?.[0] === na[0] ? na : PLAIN;
          match.set(m.id, pack([question, m.a_name, m.a_src ?? "", m.b_name, m.b_src ?? "", noun]));
        }
      }
    });
  }
  for (const r of rows) {
    if (r.at_id === null) continue;
    if (r.at_type === "claim") {
      const s = short.get(r.at_id);
      if (s) out.set(r.id, pack([s, r.title]));
    } else if (r.at_type === "thing_match") {
      const m = match.get(r.at_id);
      if (m) out.set(r.id, m);
    }
  }
  return out;
}

type Side = { body: string; source: string | null; at: string };

/**
 * Contract list 7, line 4. The two sides of each clash line: its own fact (the new one) and the first of its older
 * facts (`other_claim_ids`, kept only when it is the line's own Brain's), each with its text, the title of the file or
 * page it rests on, and when it was written. Read per Brain, in that Brain, by key. A line whose two facts are not
 * both found gets none.
 */
async function sidesOf(
  tx: Tx,
  rows: LineRow[],
  own: Map<string, Set<string>>,
): Promise<Map<string, [Side, Side]>> {
  const pairs = new Map<string, { brain: string; a: string; b: string }>();
  for (const r of rows) {
    if (r.kind !== "clash" || r.brain_id === null || r.at_type !== "claim" || r.at_id === null)
      continue;
    const other = olderIds(r.other_ids).find((id) => own.get(r.brain_id ?? "")?.has(id) === true);
    if (other !== undefined && UUID.test(r.at_id)) {
      pairs.set(r.id, { brain: r.brain_id, a: r.at_id, b: other });
    }
  }
  const byBrain = new Map<string, Set<string>>();
  for (const p of pairs.values()) {
    const ids = byBrain.get(p.brain) ?? new Set<string>();
    ids.add(p.a);
    ids.add(p.b);
    byBrain.set(p.brain, ids);
  }
  const facts = new Map<string, Side>();
  for (const [brainId, ids] of byBrain) {
    const found = await inBrain(tx, brainId, () =>
      tx.query<{ id: string; body: string; source: string | null; at: string }>(
        `select c.id::text as id, ${shownBody("c")} as body, r.title as source, to_json(c.created_at)#>>'{}' as at
           from claim c left join record r on r.id = c.record_id and r.brain_id = c.brain_id
          where c.brain_id = $1::uuid and c.id = any($2::uuid[])`,
        [brainId, [...ids]],
      ),
    );
    for (const f of found) facts.set(f.id, { body: f.body, source: f.source, at: f.at });
  }
  const out = new Map<string, [Side, Side]>();
  for (const [line, p] of pairs) {
    const a = facts.get(p.a);
    const b = facts.get(p.b);
    if (a && b) out.set(line, [a, b]);
  }
  return out;
}

/**
 * F11.3 (gap 5 of the F10 card): the area of each line that names a fact: the fact's section, by the name the Brain
 * gives it now, its kind's until it has its own (as Dünden beri names a section). Read per Brain, in that Brain.
 */
async function areasOf(
  tx: Tx,
  rows: LineRow[],
): Promise<Map<string, { code: string; name: string }>> {
  const byBrain = new Map<string, Set<string>>();
  for (const r of rows) {
    if (r.brain_id === null || r.at_type !== "claim" || r.at_id === null || !UUID.test(r.at_id))
      continue;
    const ids = byBrain.get(r.brain_id) ?? new Set<string>();
    ids.add(r.at_id);
    byBrain.set(r.brain_id, ids);
  }
  const area = new Map<string, { code: string; name: string }>();
  for (const [brainId, ids] of byBrain) {
    const found = await inBrain(tx, brainId, () =>
      tx.query<{ id: string; code: string; name: string }>(
        `select c.id::text as id, c.section_code as code, coalesce(bs.name, s.name) as name
           from claim c join brain b on b.id = c.brain_id
           join section s on s.brain_kind = b.kind and s.code = c.section_code
           left join brain_section bs on bs.brain_id = c.brain_id and bs.code = c.section_code
          where c.brain_id = $1::uuid and c.id = any($2::uuid[])`,
        [brainId, [...ids]],
      ),
    );
    for (const f of found) area.set(f.id, { code: f.code, name: f.name });
  }
  const out = new Map<string, { code: string; name: string }>();
  for (const r of rows) {
    const a = r.at_type === "claim" && r.at_id !== null ? area.get(r.at_id) : undefined;
    if (a) out.set(r.id, a);
  }
  return out;
}

/**
 * F11.6 (gap 5): the four figures of a draft Brain's approval, from the room edition each such line names, read per
 * Brain in that Brain: the facts it cites, the things they are about, the questions of the areas a share link may show
 * that none of them answers, and its report number.
 */
async function draftsOf(
  tx: Tx,
  rows: LineRow[],
): Promise<Map<string, NonNullable<QueueLine["draft"]>>> {
  const byBrain = new Map<string, Set<string>>();
  for (const r of rows) {
    if (r.approval !== "draft_brain" || r.brain_id === null || r.at_id === null) continue;
    if (!UUID.test(r.at_id)) continue;
    const ids = byBrain.get(r.brain_id) ?? new Set<string>();
    ids.add(r.at_id);
    byBrain.set(r.brain_id, ids);
  }
  const of = new Map<string, NonNullable<QueueLine["draft"]>>();
  for (const [brainId, ids] of byBrain) {
    const found = await inBrain(tx, brainId, () =>
      tx.query<{
        id: string;
        facts: number;
        topics: number;
        unknowns: number;
        number: number | null;
      }>(
        `select r.id::text, r.number,
                (select count(*)::int from report_claim rc where rc.report_id = r.id and rc.used) as facts,
                (select count(distinct c.about_id)::int from report_claim rc
                   join claim c on c.brain_id = rc.brain_id and c.id = rc.claim_id
                  where rc.report_id = r.id and rc.used and c.about_id is not null) as topics,
                (select count(*)::int from question q
                   join brain b on b.id = r.brain_id and q.brain_kind = b.kind
                   join section s on s.brain_kind = q.brain_kind and s.code = q.section_code
                  where not s.us_only and s.sensitivity_floor <= 2
                    and not exists (select 1 from report_claim rc
                                      join claim c on c.brain_id = rc.brain_id and c.id = rc.claim_id
                                     where rc.report_id = r.id and rc.used and c.question_code = q.code)) as unknowns
           from report r where r.brain_id = $1 and r.id = any($2::uuid[]) and r.room`,
        [brainId, [...ids]],
      ),
    );
    for (const f of found) {
      of.set(f.id, { facts: f.facts, topics: f.topics, unknowns: f.unknowns, number: f.number });
    }
  }
  const out = new Map<string, NonNullable<QueueLine["draft"]>>();
  for (const r of rows) {
    const d = r.approval === "draft_brain" && r.at_id !== null ? of.get(r.at_id) : undefined;
    if (d) out.set(r.id, d);
  }
  return out;
}

/**
 * A line as the data module gives it: `job_worker` and `ask_worker` are for the route, which names the team and the
 * step's place in it from them (not sent).
 */
export type ListedLine = QueueLine & { job_worker?: string | null; ask_worker?: string | null };

async function linesOf(tx: Tx, rows: LineRow[]): Promise<ListedLine[]> {
  const own = await ownIds(tx, rows);
  const words = await wordsOf(tx, rows);
  const sides = await sidesOf(tx, rows, own);
  const areas = await areasOf(tx, rows);
  const drafts = await draftsOf(tx, rows);
  return rows.map((r) => {
    const line = lineOf(r, own);
    const title = words.get(r.id);
    const two = sides.get(r.id);
    const area = areas.get(r.id);
    // A stored title that is not packed is one part too: it never holds U+001F either.
    return {
      ...line,
      title: title ?? part(r.title),
      ...(two ? { sides: two } : {}),
      ...(area ? { area } : {}),
      ...(r.approval ? { approval: r.approval } : {}),
      ...(drafts.has(r.id) ? { draft: drafts.get(r.id) } : {}),
      job_worker: r.job_worker,
      ask_worker: r.ask_worker,
    };
  });
}

/** A dollar figure the payload holds as text, as a number; null when it holds none or no number. */
function usdOf(text: string | null): number | null {
  if (text === null) return null;
  const n = Number(text);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

function lineOf(r: LineRow, own: Map<string, Set<string>>): QueueLine {
  const mine = own.get(r.brain_id ?? "");
  const otherIds = olderIds(r.other_ids)
    .filter((id) => mine?.has(id) === true)
    .slice(0, 5);
  return {
    id: r.id,
    kind: r.kind,
    title: r.title,
    state: r.state,
    created_at: r.created_at,
    brain: r.brain_slug === null ? null : { slug: r.brain_slug, name: r.brain_name ?? "" },
    points_at: r.at_type === null || r.at_id === null ? null : { type: r.at_type, id: r.at_id },
    ...(r.group_id === null ? {} : { group_id: r.group_id }),
    ...(otherIds.length === 0 ? {} : { other_claim_ids: otherIds }),
    ...questionOf(r),
    ...allowanceOf(r),
    ...dangerOf(r),
    ...(r.kind === "spend"
      ? {
          cap: {
            cap: r.cap,
            raisable: r.cap !== null && (RAISABLE_CAPS as readonly string[]).includes(r.cap),
            waiting: r.cap_waiting ?? 0,
            // Contract list 7, line 5: the cap and what was spent or held against it when the work stopped, as the
            // money wrapper wrote them in the card's payload. The route takes them out for a role without money.
            cap_usd: usdOf(r.cap_usd),
            spent_usd: usdOf(r.cap_spent_usd),
            job: r.cap_job,
          },
        }
      : {}),
  };
}

/** 0060: an allowance item's level and month, when its payload has the shape. */
function allowanceOf(r: LineRow): Pick<QueueLine, "allowance"> {
  if (r.kind !== "allowance") return {};
  const a = queueLine.shape.allowance.unwrap().safeParse(r.allowance);
  return a.success ? { allowance: a.data } : {};
}

/** 0072: a danger item's request and asker, or a day item's day, when its payload has the shape. */
const dangerPayload = z.object({
  request_id: z.string().uuid(),
  action: queueLine.shape.danger.unwrap().shape.action,
  asked_by: z.string().uuid(),
});
function dangerOf(r: LineRow): Pick<QueueLine, "danger" | "danger_day"> {
  if (r.kind === "danger_day") {
    const d = z.object({ day: queueLine.shape.danger_day.unwrap() }).safeParse(r.danger);
    return d.success ? { danger_day: d.data.day } : {};
  }
  if (r.kind !== "danger") return {};
  const d = dangerPayload.safeParse(r.danger);
  if (!d.success) return {};
  return {
    danger: {
      request_id: d.data.request_id,
      action: d.data.action,
      asked_by: { id: d.data.asked_by, name: r.danger_asker ?? "" },
    },
  };
}

/** A1.1: a question item's question, choices, pick, reason and the choice made, when its payload has the shape. */
function questionOf(r: LineRow): Pick<QueueLine, "question"> {
  if (r.kind !== "question") return {};
  const q = questionPayload.safeParse(r.question);
  if (!q.success) return {};
  return {
    question: {
      question: q.data.question,
      choices: q.data.choices,
      pick: q.data.pick,
      why: q.data.why,
      chosen: q.data.chosen ?? null,
    },
  };
}

/** The open count of one Brain, from the kept counts (never a scan of its items). */
async function brainOpen(tx: Tx, brainId: string, kind: string | null): Promise<number> {
  const key = kind === null ? "queue:open" : `queue:open:${kind}`;
  return inBrain(tx, brainId, async () => {
    const r = await tx.query<{ n: string }>(
      "select coalesce(sum(n), 0)::text as n from tally_sum where brain_id = $1 and batch_id is null and key = $2",
      [brainId, key],
    );
    return Number(r[0]?.n ?? 0);
  });
}

/** The number of open items the list pages through: one Brain, or every Brain and the items with none. */
export async function openTotal(
  tx: Tx,
  brainId: string | null,
  kind: string | null,
): Promise<number> {
  if (brainId !== null) return brainOpen(tx, brainId, kind);
  const brains = await tx.query<{ id: string }>("select id::text as id from brain");
  let sum = 0;
  for (const b of brains) sum += await brainOpen(tx, b.id, kind);
  const loose = await tx.query<{ n: string }>(
    "select count(*)::text as n from queue_item where state = 'open' and brain_id is null and ($1::text is null or kind = $1::text)",
    [kind],
  );
  return sum + Number(loose[0]?.n ?? 0);
}

/**
 * 0072: the open danger cards that are not the reader's to decide (one Brain, or all), which the count leaves out:
 * for a founder, those of requests they asked for themselves; for anyone else, every danger and day card.
 */
async function notMineOpen(
  tx: Tx,
  brainId: string | null,
  filter: Pick<QueueFilter, "kind" | "personId" | "seesDanger">,
): Promise<number> {
  const sees = filter.seesDanger !== false;
  if (filter.kind !== null && filter.kind !== "danger" && (sees || filter.kind !== "danger_day"))
    return 0;
  if (sees && !filter.personId) return 0;
  const rows = await tx.query<{ n: string }>(
    `select count(*)::text as n from queue_item
      where state = 'open' and ($2::uuid is null or brain_id = $2::uuid)
        and ($3::text is null or kind = $3::text)
        and (case when $4::boolean then kind = 'danger' and payload->>'asked_by' = $1::text
                  else kind in ('danger', 'danger_day') end)`,
    [filter.personId ?? null, brainId, filter.kind, sees],
  );
  return Number(rows[0]?.n ?? 0);
}

// ---------- the list ----------
export type QueueFilter = {
  brainSlug: string | null;
  kind: QueueItemKind | null;
  before: string | null;
  beforeId: string | null;
  limit: number;
  /** 0072: the person reading. Their own danger request waits on another founder, so it is shown, not counted. */
  personId?: string | null;
  /** 0072: only a founder sees the danger cards (the danger acts are founders' only). False: left out, not counted. */
  seesDanger?: boolean;
};

/**
 * The open items, newest first by (created_at, id), keyed: `before` is the last item's moment (to the microsecond) and
 * `beforeId` its id. One more row than the page is read, to know whether `next` is set. Null: no Brain with this slug.
 */
export async function queueList(
  tx: Tx,
  filter: QueueFilter,
): Promise<{
  items: QueueLine[];
  next: string | null;
  next_id: string | null;
  total: number;
  lines: number;
} | null> {
  let brainId: string | null = null;
  if (filter.brainSlug !== null) {
    const b = await tx.query<{ id: string }>("select id::text from brain where slug = $1", [
      filter.brainSlug,
    ]);
    brainId = b[0]?.id ?? null;
    if (brainId === null) return null;
  }
  const after =
    filter.before === null
      ? ""
      : filter.beforeId === null
        ? "and q.created_at < $3::timestamptz"
        : "and (q.created_at, q.id) < ($3::timestamptz, $4::uuid)";
  const values: unknown[] = [brainId, filter.kind, filter.limit + 1];
  if (filter.before !== null) {
    values.splice(2, 0, filter.before);
    if (filter.beforeId !== null) values.splice(3, 0, filter.beforeId);
  }
  // $3 (and $4) are the key; the limit comes last. The fixed text above names the same numbers.
  const limitAt = values.length;
  const rows = await tx.query<LineRow>(
    `${LINE}
      where q.state = 'open' and ($1::uuid is null or q.brain_id = $1::uuid)
        and ($2::text is null or q.kind = $2::text) ${after}
        and (${filter.seesDanger === false ? "q.kind not in ('danger', 'danger_day')" : "true"})
        and (${filter.kind === null ? `not ${IS_SORTER}` : "true"})
      order by q.created_at desc, q.id desc
      limit $${limitAt}::int`,
    values,
  );
  const page = rows.slice(0, filter.limit);
  const last = page[page.length - 1];
  const more = rows.length > filter.limit && last !== undefined;
  // Contract line E4: with no `kind` the Sorter's open items are not lines of their own. They stand as one `file` line
  // a file (and one `upload` line for an upload with questions in several files), all on the first page, and the total
  // counts those lines, not the items. With a `kind`, every item is a line as before.
  const lines = await linesOf(tx, page);
  const total =
    (await openTotal(tx, brainId, filter.kind)) - (await notMineOpen(tx, brainId, filter));
  let lineTotal = total;
  if (filter.kind === null) {
    const files = await fileLines(tx, brainId);
    lineTotal += files.length - (await sorterOpen(tx, brainId));
    if (filter.before === null) lines.push(...files);
  }
  return {
    items: lines,
    next: more ? last.created_at : null,
    next_id: more ? last.id : null,
    total,
    lines: lineTotal,
  };
}

// ---------- one decision ----------
type ItemRow = {
  id: string;
  brain_id: string | null;
  task_id: string | null;
  kind: QueueItemKind;
  claim_id: string | null;
  payload: Record<string, unknown>;
  state: string;
  group_id: string | null;
  brain_life: BrainLife | null;
};

type ClaimRow = {
  created_by: string | null;
  worker: string | null;
  worker_version: number | null;
};

/**
 * The decisions that confirm the item's own fact: its writer never gives them here (`claim_confirmer_not_writer`).
 * Since 0047 a person confirms a fact they wrote only by Onayla on the fact's sheet, through their sign-in session.
 */
const CONFIRMS = new Set(["approve", "take_new", "both_true", "right"]);
/** The decisions that close an item as done; the rest dismiss it. */
const DONE = new Set(["approve", "keep_old", "take_new", "both_true", "right"]);

const idList = (value: unknown): string[] => {
  const parsed = sortItemPayload.shape.other_claim_ids.safeParse(value ?? []);
  return parsed.success ? parsed.data : [];
};

/**
 * The change-set item: approve or dismiss does what the two change calls do (data/changes.ts, decideSet). The item is
 * already locked by decideItem, so the order holds: item, then set. A refusal of the set becomes a QueueRefusal.
 */
export async function decideChangeSet(
  tx: Tx,
  brainId: string,
  setId: string,
  personId: string,
  decision: "approve" | "dismiss",
): Promise<void> {
  try {
    await decideSet(tx, brainId, setId, personId, decision);
  } catch (cause) {
    if (cause instanceof ChangeRefusal) {
      throw new QueueRefusal(
        cause.code === "not_found"
          ? "not_found"
          : cause.code === "brain_archived"
            ? "brain_archived"
            : "already_decided",
      );
    }
    throw cause;
  }
}

/** Keeps a rejection as a test of the worker that made it. A fact with no worker or no card version gets none. */
async function goldCase(
  tx: Tx,
  brainId: string,
  claimId: string,
  itemId: string,
  personId: string,
  body: DecideBody,
): Promise<void> {
  await tx.query(
    `insert into gold_case (brain_id, worker, card_n, queue_item_id, claim_id, record_id, passage_id, reason, fix, made_by)
     select c.brain_id, c.worker, c.worker_version, $3::uuid, c.id, c.record_id, c.passage_id, $4, $5::jsonb, $6::uuid
       from claim c
      where c.brain_id = $1 and c.id = $2 and c.worker is not null and c.worker_version is not null
     on conflict (claim_id) do nothing`,
    [
      brainId,
      claimId,
      itemId,
      body.reason,
      body.fix === undefined ? null : JSON.stringify(body.fix),
      personId,
    ],
  );
}

const CLASH = new Set<string>(["keep_old", "take_new", "both_true"]);

/**
 * The new and the older facts of a clash item, by the dates of their files (record.doc_date). The item was written
 * for `own` against `older`; the newest file among them all is new and the rest are old. An older fact is new only when
 * its file is dated after `own`'s (both dates known); among several, the newest, then the first listed. With a date
 * missing or equal the item's own way holds. A group decides each item by the same rule (`PAIRS`).
 */
async function orient(
  tx: Tx,
  brainId: string,
  own: string,
  older: string[],
): Promise<{ newId: string; older: string[] }> {
  if (older.length === 0) return { newId: own, older };
  const rows = await tx.query<{ id: string }>(
    `with m as (
       select x.id, x.n, r.doc_date as d
         from unnest($2::uuid[]) with ordinality x(id, n)
         left join claim c on c.brain_id = $1 and c.id = x.id
         left join record r on r.brain_id = $1 and r.id = c.record_id)
     select m.id::text from m, m o
      where o.n = 1 and (m.n = 1 or m.d > o.d)
      order by m.n = 1, m.d desc, m.n limit 1`,
    [brainId, [own, ...older]],
  );
  const top = rows[0]?.id ?? own;
  if (top === own) return { newId: own, older };
  return { newId: top, older: [own, ...older.filter((x) => x !== top)] };
}

/** Locks facts of one Brain in the order of their ids. */
async function lockFacts(tx: Tx, brainId: string, ids: string[]): Promise<void> {
  await inBrain(tx, brainId, () =>
    tx.query(
      "select id from claim where brain_id = $1 and id = any($2::uuid[]) order by id for update",
      [brainId, ids],
    ),
  );
}

/**
 * Closes every other open clash item on a pair the decision settled: its fact is one side of the pair and its older
 * facts hold the other side (a twin written the other way round, or the same pair twice). Answers how many it closed.
 */
async function closeTwins(
  tx: Tx,
  brainId: string,
  pairs: { newId: string; older: string[] },
  except: string,
  personId: string,
): Promise<number> {
  const rows = await tx.query(
    `update queue_item q set state = 'dismissed', decision = 'superseded', decided_by = $5::uuid, decided_at = now()
      where q.brain_id = $1::uuid and q.kind = 'clash' and q.state = 'open' and q.id <> $4::uuid
        and ((q.claim_id = $2::uuid and q.payload->'other_claim_ids' ?| $3::text[])
          or (q.claim_id = any($3::uuid[]) and q.payload->'other_claim_ids' ? $2::text))
     returning q.id`,
    [brainId, pairs.newId, pairs.older, except, personId],
  );
  return rows.length;
}

/** A fact that waits (or is live and not sure) becomes live and confirmed. */
async function confirmNew(tx: Tx, brainId: string, claimId: string, personId: string) {
  const rows = await tx.query(
    `update claim set state = 'live', trust = 'confirmed',
                      confirmed_by = coalesce(confirmed_by, $3::uuid), confirmed_at = coalesce(confirmed_at, now())
      where brain_id = $1 and id = $2 and state in ('proposed', 'live') returning id`,
    [brainId, claimId, personId],
  );
  if (rows.length !== 1) throw new QueueRefusal("already_decided");
}

async function rejectFact(tx: Tx, brainId: string, claimId: string, reason: string) {
  const rows = await tx.query(
    `update claim set state = 'rejected', retired_reason = $3
      where brain_id = $1 and id = $2 and state in ('proposed', 'live') returning id`,
    [brainId, claimId, reason],
  );
  if (rows.length !== 1) throw new QueueRefusal("already_decided");
}

/** What the decision does to the facts and the other things of the item's Brain. Answers the facts that left `live`. */
async function applyDecision(
  tx: Tx,
  brainId: string,
  item: ItemRow,
  fact: boolean,
  personId: string,
  body: DecideBody,
): Promise<string[]> {
  const gone: string[] = [];
  const factKind = fact || item.kind === "clash" || item.kind === "score";
  // A clash is decided by its files' dates: the fact of the newer file is the new one, whichever way round the item
  // was written (`orient`). Only the three clash decisions turn; a dismiss still answers the item's own fact.
  const turned =
    item.kind === "clash" && item.claim_id !== null && CLASH.has(body.decision)
      ? await orient(tx, brainId, item.claim_id, idList(item.payload.other_claim_ids))
      : null;
  const claimId = turned?.newId ?? item.claim_id;
  if (factKind && claimId !== null) {
    const found = await tx.query<ClaimRow>(
      "select created_by::text, worker, worker_version from claim where brain_id = $1 and id = $2",
      [brainId, claimId],
    );
    const own = found[0];
    if (!own) throw new QueueRefusal("not_found");
    if (CONFIRMS.has(body.decision) && own.created_by === personId) {
      throw new QueueRefusal("not_allowed");
    }
    // Keeping the older side confirms it; after a turn it can be a fact that only waits. One the person wrote would stay
    // waiting while the new one leaves, so the subject would have no live fact: refused, as confirming one's own is.
    if (item.kind === "clash" && (body.decision === "keep_old" || body.decision === "both_true")) {
      const older = turned?.older ?? idList(item.payload.other_claim_ids);
      const mine = await tx.query(
        `select 1 from claim where brain_id = $1 and id = any($2::uuid[]) and state = 'proposed'
            and created_by = $3::uuid limit 1`,
        [brainId, older, personId],
      );
      if (mine.length > 0) throw new QueueRefusal("not_allowed");
    }
    switch (body.decision) {
      case "approve":
      case "take_new":
      case "both_true":
        await confirmNew(tx, brainId, claimId, personId);
        break;
      case "right": {
        const rows = await tx.query(
          `update claim set trust = 'confirmed', confirmed_by = coalesce(confirmed_by, $3::uuid),
                            confirmed_at = coalesce(confirmed_at, now())
            where brain_id = $1 and id = $2 and state = 'live' returning id`,
          [brainId, claimId, personId],
        );
        if (rows.length !== 1) throw new QueueRefusal("already_decided");
        break;
      }
      case "dismiss":
      case "wrong":
        await rejectFact(tx, brainId, claimId, body.reason ?? "");
        gone.push(claimId);
        await goldCase(tx, brainId, claimId, item.id, personId, body);
        break;
      case "keep_old":
        await rejectFact(tx, brainId, claimId, "keep_old");
        gone.push(claimId);
        break;
    }
    if (item.kind === "clash") {
      const older = turned?.older ?? idList(item.payload.other_claim_ids);
      if (body.decision === "keep_old" || body.decision === "both_true") {
        // Each older fact that waits or is live and not yet confirmed; one a person wrote is left as it is. An older
        // fact that waits is there when the item was written the wrong way round (the older file's fact was new).
        await tx.query(
          `update claim set state = 'live', trust = 'confirmed', confirmed_by = $3::uuid, confirmed_at = now()
            where brain_id = $1 and id = any($2::uuid[]) and state in ('proposed', 'live') and trust <> 'confirmed'
              and created_by is distinct from $3::uuid`,
          [brainId, older, personId],
        );
      }
      if (body.decision === "take_new") {
        // A live older fact is superseded; one that only waited is rejected.
        const out = await tx.query<{ id: string }>(
          `update claim set state = case when state = 'live' then 'superseded' else 'rejected' end,
                            retired_reason = 'take_new'
            where brain_id = $1 and id = any($2::uuid[]) and state in ('proposed', 'live') returning id::text`,
          [brainId, older],
        );
        gone.push(...out.map((r) => r.id));
      }
      // One decision settles the pair: its twins close with it, before anyone can decide them the other way.
      if (CLASH.has(body.decision)) {
        await closeTwins(tx, brainId, { newId: claimId, older }, item.id, personId);
      }
      if (body.decision === "both_true") {
        await tx.query(
          `insert into claim_tie (brain_id, from_id, to_id, tie)
           select $1, $2::uuid, c.id, 'settled' from claim c
            where c.brain_id = $1 and c.id = any($3::uuid[]) and c.state = 'live'
           on conflict do nothing`,
          [brainId, claimId, older],
        );
        if (body.true_from !== undefined) await trueFrom(tx, brainId, [claimId], body.true_from);
      }
    }
    return gone;
  }
  if (item.kind === "proposal") {
    const key = item.payload.brain_type_key;
    if (typeof key === "string") {
      await tx.query(
        `update brain_type set state = $3, approved_by = $4::uuid
          where brain_id = $1 and key = $2 and state = 'proposed'`,
        [
          brainId,
          key,
          body.decision === "approve" ? "approved" : "dismissed",
          body.decision === "approve" ? personId : null,
        ],
      );
    }
  } else if (item.kind === "match") {
    const matchId = item.payload.match_id;
    if (typeof matchId === "string") {
      await decideMatch(tx, brainId, matchId, personId, body.decision === "approve");
    }
  }
  return gone;
}

/** W6 need 6: the room edition an approve item names (payload report_id, `roomReportPayload`), or null. */
function roomReportOf(item: ItemRow): string | null {
  const id = item.payload.report_id;
  return item.kind === "approve" &&
    item.claim_id === null &&
    typeof id === "string" &&
    UUID.test(id)
    ? id
    : null;
}

/**
 * W6 need 6 (api.md C7, "New Bekleyen items"): the draft Brain's approval. approve freezes the room edition; the
 * database refuses the freeze (23514, report_room_ok) when a fact it links is no longer room-safe, which is
 * `409 room_report_stale` and leaves the item open (the whole piece of work rolls back). Then `p0-dis-beyin` is ticked by
 * the system, its source the report. dismiss changes nothing: the edition stays unfrozen and no link can carry it.
 */
async function decideRoom(
  tx: Tx,
  brainId: string,
  reportId: string,
  decision: string,
): Promise<void> {
  if (decision !== "approve") return;
  await inBrain(tx, brainId, async () => {
    const found = await tx.query<{ room: boolean; frozen: boolean }>(
      "select room, frozen from report where brain_id = $1 and id = $2::uuid for update",
      [brainId, reportId],
    );
    const r = found[0];
    if (!r || !r.room) throw new QueueRefusal("not_found");
    if (r.frozen) return;
    try {
      await tx.query("update report set frozen = true where brain_id = $1 and id = $2::uuid", [
        brainId,
        reportId,
      ]);
    } catch (cause) {
      if ((cause as { code?: string }).code === "23514") {
        throw new QueueRefusal("room_report_stale");
      }
      throw cause;
    }
  });
  await systemTick(tx, brainId, "p0-dis-beyin", { code: "report", id: reportId });
}

/** A1.1 (0049, R10): the person's choice on a step's question, one of its choices, kept as payload.chosen. */
async function chooseAnswer(tx: Tx, item: ItemRow, choice: string | undefined): Promise<void> {
  const q = questionPayload.safeParse(item.payload);
  if (!q.success || !q.data.choices.some((c) => c.key === choice)) {
    throw new QueueRefusal("bad_request", "the choice is not one of the question's choices");
  }
  await tx.query(
    "update queue_item set payload = payload || jsonb_build_object('chosen', $2::text) where id = $1::uuid",
    [item.id, choice],
  );
}

/** A1.1. The task whose budget_usd is the cap that stopped a "spend" item's work: the step's own, or its round's root. */
function capTask(item: ItemRow): string | null {
  if (item.payload.cap === "run") return item.task_id;
  const round = item.payload.round;
  if (item.payload.cap === "round" && typeof round === "string") {
    const id = round.replace(/^research:/, "");
    return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id) ? id : null;
  }
  return null;
}

/**
 * A1.1. A "spend" card. "Sınırı yükselt" (approve with cap_usd): the cap that stopped the work, the step's own or its
 * round's (RAISABLE_CAPS), becomes the new number, above the old one, with one audit line (job.cap_raised); the steps
 * that wait on the card then go on (answeredItem). Approve with no number is taken only when no step waits on a cap a
 * number lifts (as before A1.1: the card only closes). "Bitir" (dismiss): the steps that wait stop with the reason
 * cap, keep what they made, and a round's tasks not begun stop too.
 */
async function decideCap(tx: Tx, item: ItemRow, personId: string, body: DecideBody): Promise<void> {
  const raisable =
    typeof item.payload.cap === "string" &&
    (RAISABLE_CAPS as readonly string[]).includes(item.payload.cap);
  const waits = await tx.query<{ n: number }>(
    "select count(*)::int as n from task where wait_item = $1::uuid and state = 'person'",
    [item.id],
  );
  const waiting = waits[0]?.n ?? 0;
  const target = capTask(item);
  if (body.decision === "dismiss") {
    await capNotRaised(tx, item.id);
    if (item.payload.cap === "round" && target !== null) {
      await stopRoundQueued(
        tx,
        target,
        "the round's cap was reached and a person chose to end here",
      );
    }
    return;
  }
  if (body.cap_usd === undefined) {
    if (raisable && waiting > 0) throw new QueueRefusal("bad_request", "a new cap is needed");
    return;
  }
  if (!raisable || target === null) {
    throw new QueueRefusal("bad_request", "this cap is not raised from its card");
  }
  const rows = await tx.query<{ old: string; higher: boolean }>(
    "select budget_usd::text as old, $2::numeric > budget_usd as higher from task where id = $1::uuid for update",
    [target, String(body.cap_usd)],
  );
  const row = rows[0];
  if (!row) throw new QueueRefusal("not_found");
  if (!row.higher) {
    throw new QueueRefusal("bad_request", "the new cap must be above the one that was reached");
  }
  // A step's own cap is held by its card's cap too (model/index.ts, cap "worker"): a number above the card's would be
  // refused at the next call, so it is refused here, in words.
  if (item.payload.cap === "run") {
    const cards = await tx.query<{ card_usd: string | null; above: boolean | null }>(
      `select w.card->'budget'->>'usd' as card_usd,
              $2::numeric > (w.card->'budget'->>'usd')::numeric as above
         from task t join worker_card w on w.worker = t.worker and w.status = 'current'
        where t.id = $1::uuid`,
      [target, String(body.cap_usd)],
    );
    const card = cards[0];
    if (card?.above === true) {
      throw new QueueRefusal(
        "bad_request",
        `the worker's card caps one run at ${card.card_usd} dollars; a higher number needs a new card version`,
      );
    }
  }
  await tx.query("update task set budget_usd = $2::numeric where id = $1::uuid", [
    target,
    String(body.cap_usd),
  ]);
  await writeAudit(tx, personId, "job.cap_raised", `task:${target}`, {
    item: item.id,
    cap: String(item.payload.cap),
    from_usd: row.old,
    to_usd: String(body.cap_usd),
  });
}

/** The item after it is closed, as a line. */
async function lineById(tx: Tx, id: string): Promise<QueueLine> {
  const rows = await tx.query<LineRow>(`${LINE} where q.id = $1::uuid`, [id]);
  const row = rows[0];
  if (!row) throw new QueueRefusal("not_found");
  return (await linesOf(tx, [row]))[0] as QueueLine;
}

/**
 * Decides one item. Refusals are thrown (QueueRefusal), so what was written rolls back. Run it through `workAgain`.
 * `body.note` is accepted and not kept: queue_item has no place for a person's words.
 */
export async function decideItem(
  tx: Tx,
  id: string,
  personId: string,
  body: DecideBody,
): Promise<QueueLine> {
  const ITEM = `select q.id::text, q.brain_id::text, q.task_id::text, q.kind, q.claim_id::text, q.payload, q.state, q.group_id::text,
                       b.life as brain_life
                  from queue_item q left join brain b on b.id = q.brain_id where q.id = $1::uuid`;
  const first = (await tx.query<ItemRow>(ITEM, [id]))[0];
  if (!first) throw new QueueRefusal("not_found");
  // A1.1: a cap card takes the rows of its tasks first (the one whose budget is the cap, and the steps that wait on
  // it), in the order of their ids, and only then the card: the money wrapper holds a task's row when it reaches the
  // card (data/money.ts, refuse), so taking the card first could wait on it in a circle.
  if (first.kind === "spend") {
    await tx.query(
      `select id from task where id = $1::uuid or (state = 'person' and wait_item = $2::uuid)
        order by id for update`,
      [capTask(first), first.id],
    );
  }
  // An item of a clash group first takes its group for share: a decision on the whole group (which locks the group
  // for update) and this one take turns. Then the item is read again, locked, so what is written is what is open.
  if (first.group_id !== null && first.brain_id !== null) {
    const groupId = first.group_id;
    await inBrain(tx, first.brain_id, () =>
      tx.query("select 1 from clash_group where id = $1::uuid for share", [groupId]),
    );
  }
  // A clash locks its facts first, in the order of their ids, as a group decision does: two decisions on one pair of
  // facts (an item and its twin written the other way round, or a group) take turns instead of interleaving.
  if (first.kind === "clash" && first.claim_id !== null && first.brain_id !== null) {
    await lockFacts(tx, first.brain_id, [first.claim_id, ...idList(first.payload.other_claim_ids)]);
  }
  const item = (await tx.query<ItemRow>(`${ITEM} for update of q`, [id]))[0];
  if (!item) throw new QueueRefusal("not_found");
  if (item.state !== "open") throw new QueueRefusal("already_decided");
  // 0072: a day card is written only for a Brain marked for deletion; marking it seen changes nothing else.
  if (item.brain_life !== null && isClosedLife(item.brain_life) && item.kind !== "danger_day")
    throw new QueueRefusal("brain_archived");
  const changeSet = typeof item.payload.change_set_id === "string";
  const fact = item.kind === "approve" && item.claim_id !== null && !changeSet;
  const checked = decideBodyFor(item.kind, fact).safeParse(body);
  if (!checked.success) {
    throw new QueueRefusal("bad_request", checked.error.issues.map((i) => i.message).join("; "));
  }

  let gone: string[] = [];
  if (item.kind === "approve" && changeSet) {
    if (item.brain_id === null) throw new QueueRefusal("not_found");
    await decideChangeSet(
      tx,
      item.brain_id,
      String(item.payload.change_set_id),
      personId,
      body.decision === "approve" ? "approve" : "dismiss",
    );
  } else if (item.brain_id !== null && roomReportOf(item) !== null) {
    await decideRoom(tx, item.brain_id, roomReportOf(item) as string, body.decision);
  } else if (item.brain_id !== null) {
    const brainId = item.brain_id;
    gone = await inBrain(tx, brainId, () => applyDecision(tx, brainId, item, fact, personId, body));
  }
  // A fact that left live closes every other open item on it.
  if (gone.length > 0) {
    await tx.query(
      `update queue_item set state = 'dismissed', decision = 'superseded', decided_by = $3::uuid, decided_at = now()
        where brain_id = $1 and claim_id = any($2::uuid[]) and state = 'open' and id <> $4::uuid`,
      [item.brain_id, gone, personId, item.id],
    );
  }
  // A1.1: a step's question takes one of its choices, kept on the item; a cap is raised or the work ends there.
  if (item.kind === "question") await chooseAnswer(tx, item, body.choice);
  if (item.kind === "spend") await decideCap(tx, item, personId, body);
  const closed = await tx.query(
    `update queue_item set state = $2, decision = $3, reason = $4, decided_by = $5::uuid, decided_at = now()
      where id = $1::uuid and state = 'open' returning id`,
    [
      item.id,
      DONE.has(body.decision) ? "done" : "dismissed",
      body.decision,
      body.reason ?? null,
      personId,
    ],
  );
  if (closed.length !== 1) throw new QueueRefusal("already_decided");
  // A step that waited for a person on this item goes on (migration 0040; data/jobs.ts).
  await answeredItem(tx, item.id);
  return lineById(tx, item.id);
}

// ---------- clash groups ----------
export type ClashGroupView = {
  id: string;
  records: [{ id: string; title: string }, { id: string; title: string }];
  state: "open" | "decided";
  decision: ClashDecision | null;
  open: number;
  created_at: string;
};

type GroupRow = {
  id: string;
  state: "open" | "decided";
  decision: ClashDecision | null;
  created_at: string;
  a_id: string;
  a_title: string;
  b_id: string;
  b_title: string;
  open: number;
};

async function groupView(tx: Tx, brainId: string, id: string): Promise<ClashGroupView | null> {
  const rows = await tx.query<GroupRow>(
    `select g.id::text, g.state, g.decision,
            to_char(g.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as created_at,
            ra.id::text as a_id, ra.title as a_title, rb.id::text as b_id, rb.title as b_title,
            (select count(*)::int from queue_item q
              where q.group_id = g.id and q.state = 'open') as open
       from clash_group g
       join record ra on ra.brain_id = g.brain_id and ra.id = g.record_a
       join record rb on rb.brain_id = g.brain_id and rb.id = g.record_b
      where g.brain_id = $1 and g.id = $2::uuid`,
    [brainId, id],
  );
  const g = rows[0];
  if (!g) return null;
  return {
    id: g.id,
    records: [
      { id: g.a_id, title: g.a_title },
      { id: g.b_id, title: g.b_title },
    ],
    state: g.state,
    decision: g.decision,
    open: g.open,
    created_at: g.created_at,
  };
}

async function brainOf(tx: Tx, slug: string): Promise<{ id: string; life: BrainLife } | null> {
  const rows = await tx.query<{ id: string; life: BrainLife }>(
    "select id::text, life from brain where slug = $1",
    [slug],
  );
  return rows[0] ?? null;
}

/** GET clash-groups/:id: the group and its first 10 items (open or decided). Null: no such group in this Brain. */
export async function clashGroup(
  tx: Tx,
  slug: string,
  id: string,
): Promise<{ group: ClashGroupView; items: QueueLine[] } | null> {
  const brain = await brainOf(tx, slug);
  if (!brain) return null;
  const group = await inBrain(tx, brain.id, () => groupView(tx, brain.id, id));
  if (!group) return null;
  const rows = await tx.query<LineRow>(
    `${LINE} where q.group_id = $1::uuid and q.brain_id = $2::uuid
      order by q.created_at, q.id limit $3::int`,
    [id, brain.id, CLASH_GROUP_ITEMS_SHOWN],
  );
  return { group, items: await linesOf(tx, rows) };
}

const CURSOR = /^(\d{1,17})\.([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/;
/** A cursor the service made: the item's moment in microseconds since 1970, a dot, its id. Null: not one of ours. */
export function readCursor(text: string): { micros: string; id: string } | null {
  const m = CURSOR.exec(text);
  return m ? { micros: m[1] as string, id: m[2] as string } : null;
}

/** GET clash-groups/:id/items: keyed by (created_at, id) through queue_group_items. Null: no such group in this Brain. */
export async function clashItems(
  tx: Tx,
  slug: string,
  id: string,
  after: { micros: string; id: string } | null,
  limit: number,
): Promise<{ items: QueueLine[]; next: string | null } | null> {
  const brain = await brainOf(tx, slug);
  if (!brain) return null;
  const there = await inBrain(tx, brain.id, () => groupView(tx, brain.id, id));
  if (!there) return null;
  const rows = await tx.query<LineRow & { micros: string }>(
    `select l.*, (extract(epoch from q.created_at) * 1000000)::bigint::text as micros
       from (${LINE} where q.group_id = $1::uuid and q.brain_id = $2::uuid
               and ($3::bigint is null or (q.created_at, q.id) >
                    (timestamptz 'epoch' + $3::bigint * interval '1 microsecond', $4::uuid))
             order by q.created_at, q.id limit $5::int) l
       join queue_item q on q.id = l.id::uuid
      order by q.created_at, q.id`,
    [id, brain.id, after?.micros ?? null, after?.id ?? null, limit + 1],
  );
  const page = rows.slice(0, limit);
  const last = page[page.length - 1];
  return {
    items: await linesOf(tx, page),
    next: rows.length > limit && last ? `${last.micros}.${last.id}` : null,
  };
}

/**
 * The items a group decision works on, as a CTE named `items`: $3 is the ids it locked, so every statement works on
 * the same set whatever happens to other items meanwhile. $1 is the Brain.
 */
const ITEMS = `with items as (
  select q.id, q.claim_id, q.payload, q.created_at from queue_item q
   where q.brain_id = $1::uuid and q.group_id = $2::uuid and q.id = any($3::uuid[]))`;
/**
 * The pairs of those items, by its files' dates (record.doc_date), as `orient` decides one item: of an item's own fact
 * and its older facts, the newest file's fact is new (an older fact only when its file is dated after the own fact's,
 * both dates known; among several the newest, then the first listed), and each of the others is old against it. A pair
 * written both ways round is one pair, taken the way of its first item (by created_at, id).
 */
const PAIRS = `members as (
  select i.id as item_id, i.created_at, i.claim_id as cid, 0::bigint as n from items i where i.claim_id is not null
  union all
  select i.id, i.created_at, o.value::uuid, o.n
    from items i, jsonb_array_elements_text(coalesce(i.payload->'other_claim_ids', '[]'::jsonb)) with ordinality o(value, n)
   where i.claim_id is not null),
dated as (
  select m.item_id, m.created_at, m.cid, m.n, r.doc_date as d,
         max(r.doc_date) filter (where m.n = 0) over (partition by m.item_id) as own_d
    from members m
    left join claim c on c.brain_id = $1::uuid and c.id = m.cid
    left join record r on r.brain_id = $1::uuid and r.id = c.record_id),
ranked as (
  select m.*, first_value(m.cid) over (
           partition by m.item_id
           order by (m.n = 0 or coalesce(m.d > m.own_d, false)) desc, m.n = 0, m.d desc nulls last, m.n) as new_id
    from dated m),
pairs as (
  select m.item_id, m.created_at, m.new_id, m.cid as old_id from ranked m where m.cid <> m.new_id),
oriented as (
  select distinct on (least(p.new_id, p.old_id), greatest(p.new_id, p.old_id)) p.new_id, p.old_id
    from pairs p
   order by least(p.new_id, p.old_id), greatest(p.new_id, p.old_id), p.created_at, p.item_id)`;
/**
 * The facts a decision touches, new (`is_new`) and older, each once: the new side of each pair, an item's fact with
 * no pair, and the older side of each pair. A fact that is new in one pair and old in another (a chain of files) is
 * old when the newer side is taken, so only the newest stays live; else it is new, so only the oldest stays live.
 */
const TARGETS = (decision: ClashDecision) => `news as (
  select o.new_id as id from oriented o
  union
  select i.claim_id from items i
   where i.claim_id is not null and not exists (select 1 from oriented o where o.old_id = i.claim_id)),
targets as (
  select n.id, true as is_new from news n
   ${decision === "take_new" ? "where not exists (select 1 from oriented o where o.old_id = n.id)" : ""}
  union all
  select distinct o.old_id, false from oriented o
   ${decision === "take_new" ? "" : "where not exists (select 1 from news n where n.id = o.old_id)"})`;

/** The one claim statement of each decision. $4 is the person. Answers each fact it changed and whether it was new. */
const CLAIM_STEP: Record<ClashDecision, string> = {
  keep_old: `update claim c set
       state = case when t.is_new then 'rejected' else 'live' end,
       retired_reason = case when t.is_new then 'keep_old' else c.retired_reason end,
       trust = case when t.is_new then c.trust else 'confirmed' end,
       confirmed_by = case when t.is_new then c.confirmed_by else $4::uuid end,
       confirmed_at = case when t.is_new then c.confirmed_at else now() end
     from targets t where c.brain_id = $1::uuid and c.id = t.id
      and ((t.is_new and c.state in ('proposed', 'live'))
        or (not t.is_new and c.state in ('proposed', 'live') and c.trust <> 'confirmed'
            and c.created_by is distinct from $4::uuid))
     returning c.id::text, t.is_new`,
  take_new: `update claim c set
       state = case when t.is_new then 'live' when c.state = 'live' then 'superseded' else 'rejected' end,
       retired_reason = case when t.is_new then c.retired_reason else 'take_new' end,
       trust = case when t.is_new then 'confirmed' else c.trust end,
       confirmed_by = case when t.is_new then coalesce(c.confirmed_by, $4::uuid) else c.confirmed_by end,
       confirmed_at = case when t.is_new then coalesce(c.confirmed_at, now()) else c.confirmed_at end
     from targets t where c.brain_id = $1::uuid and c.id = t.id
      and ((t.is_new and c.state in ('proposed', 'live')) or (not t.is_new and c.state in ('proposed', 'live')))
     returning c.id::text, t.is_new`,
  both_true: `update claim c set
       state = 'live',
       trust = 'confirmed',
       confirmed_by = case when t.is_new then coalesce(c.confirmed_by, $4::uuid) else $4::uuid end,
       confirmed_at = case when t.is_new then coalesce(c.confirmed_at, now()) else now() end
     from targets t where c.brain_id = $1::uuid and c.id = t.id
      and ((t.is_new and c.state in ('proposed', 'live'))
        or (not t.is_new and c.state in ('proposed', 'live') and c.trust <> 'confirmed'
            and c.created_by is distinct from $4::uuid))
     returning c.id::text, t.is_new`,
};

/**
 * POST clash-groups/:id/decide. One piece of work, set-based: the open items of the group that are not in `except` are
 * decided as a single item is, in one statement for each step (arrays, never one statement for an item). The group is
 * then `decided`, with the person's note. Refusals are thrown (QueueRefusal). Run it through `workAgain`.
 * The group is locked, then its open items once (`for update`), and every step works on those ids: a decision on one of
 * them made at the same moment waits and finds the group decided, or is waited for.
 * An item whose fact the person wrote is left open when the decision would confirm it (the writer never confirms).
 */
export async function decideGroup(
  tx: Tx,
  slug: string,
  id: string,
  personId: string,
  body: { decision: ClashDecision; note?: string; except?: string[]; true_from?: string },
): Promise<{ group: ClashGroupView; closed: number }> {
  const brain = await brainOf(tx, slug);
  if (!brain) throw new QueueRefusal("not_found");
  const brainId = brain.id;
  const except = [...new Set(body.except ?? [])];
  return inBrain(tx, brainId, async () => {
    const locked = await tx.query<{ state: string }>(
      "select state from clash_group where brain_id = $1 and id = $2::uuid for update",
      [brainId, id],
    );
    if (!locked[0]) throw new QueueRefusal("not_found");
    if (isClosedLife(brain.life)) throw new QueueRefusal("brain_archived");
    if (locked[0].state !== "open") throw new QueueRefusal("already_decided");
    if (except.length > 0) {
      const own = await tx.query<{ n: number }>(
        `select count(*)::int as n from queue_item
          where brain_id = $1::uuid and group_id = $2::uuid and id = any($3::uuid[])`,
        [brainId, id, except],
      );
      if (own[0]?.n !== except.length) {
        throw new QueueRefusal("bad_request", "an item to leave open is not an item of this group");
      }
    }
    // The facts of the open items first, in the order of their ids, as a single decision locks its own: a decision on a
    // twin of one of these items outside the group waits for this one, or this one for it.
    await tx.query(
      `select c.id from claim c
        where c.brain_id = $1::uuid and c.id in (
          select q.claim_id from queue_item q
           where q.brain_id = $1::uuid and q.group_id = $2::uuid and q.state = 'open'
          union
          select o.value::uuid from queue_item q,
                 jsonb_array_elements_text(coalesce(q.payload->'other_claim_ids', '[]'::jsonb)) o
           where q.brain_id = $1::uuid and q.group_id = $2::uuid and q.state = 'open')
        order by c.id for update`,
      [brainId, id],
    );
    const open = await tx.query<{ id: string }>(
      `select id::text from queue_item
        where brain_id = $1::uuid and group_id = $2::uuid and state = 'open' and id <> all($3::uuid[])
        order by id for update`,
      [brainId, id, except],
    );
    if (open.length === 0 && except.length === 0) throw new QueueRefusal("already_decided");
    let ids = open.map((r) => r.id);
    if (ids.length > 0) {
      // Never confirm a fact the person wrote: that item stays open, for someone else.
      // The fact it would confirm is the new side of each of its pairs (by the files' dates), or its own with none;
      // keeping the old side confirms the old side, which after a turn can be a fact that only waits.
      const newSide = body.decision !== "keep_old";
      const oldSide = body.decision !== "take_new";
      const mine = await tx.query<{ id: string }>(
        `${ITEMS}, ${PAIRS}
         select i.id::text from items i
           join claim c on c.brain_id = $1::uuid and c.id = i.claim_id and c.created_by = $4::uuid
          where $5::boolean
         union
         select p.item_id::text from pairs p
           join oriented o on o.new_id = p.new_id and o.old_id = p.old_id
           join claim c on c.brain_id = $1::uuid and c.id = p.new_id and c.created_by = $4::uuid
          where $5::boolean
         union
         select p.item_id::text from pairs p
           join oriented o on o.new_id = p.new_id and o.old_id = p.old_id
           join claim c on c.brain_id = $1::uuid and c.id = p.old_id and c.created_by = $4::uuid
                       and c.state = 'proposed'
          where $6::boolean`,
        [brainId, id, ids, personId, newSide, oldSide],
      );
      const skip = new Set(mine.map((r) => r.id));
      ids = ids.filter((x) => !skip.has(x));
    }
    const args = [brainId, id, ids];
    // Facts first, in one statement.
    const touched = await tx.query<{ id: string; is_new: boolean }>(
      `${ITEMS}, ${PAIRS}, ${TARGETS(body.decision)} ${CLAIM_STEP[body.decision]}`,
      [...args, personId],
    );
    // The facts that left live: a new fact rejected, an older one superseded.
    const gone = touched
      .filter((r) =>
        body.decision === "keep_old" ? r.is_new : body.decision === "take_new" && !r.is_new,
      )
      .map((r) => r.id);
    if (body.decision === "both_true" && body.true_from !== undefined) {
      const fresh = touched.filter((r) => r.is_new).map((r) => r.id);
      if (fresh.length > 0) await trueFrom(tx, brainId, fresh, body.true_from);
    }
    if (body.decision === "both_true") {
      await tx.query(
        `${ITEMS}, ${PAIRS}
         insert into claim_tie (brain_id, from_id, to_id, tie)
         select distinct $1::uuid, o.new_id, c.id, 'settled'
           from oriented o join claim c on c.brain_id = $1::uuid and c.id = o.old_id and c.state = 'live'
         on conflict do nothing`,
        args,
      );
    }
    // Then the items of the group, then every other open item on a fact that left live.
    const closed = await tx.query(
      `update queue_item q set state = 'done', decision = $4, decided_by = $5::uuid, decided_at = now()
        where q.brain_id = $1::uuid and q.group_id = $2::uuid and q.id = any($3::uuid[]) and q.state = 'open'
        returning q.id`,
      [...args, body.decision, personId],
    );
    // Every twin of a decided pair, in this group or not: an item written the other way round, or the same pair again.
    await tx.query(
      `${ITEMS}, ${PAIRS}, twins as (
         select q.id from oriented o
           join queue_item q on q.brain_id = $1::uuid and q.claim_id = o.new_id and q.state = 'open'
                             and q.kind = 'clash' and q.payload->'other_claim_ids' ? o.old_id::text
         union
         select q.id from oriented o
           join queue_item q on q.brain_id = $1::uuid and q.claim_id = o.old_id and q.state = 'open'
                             and q.kind = 'clash' and q.payload->'other_claim_ids' ? o.new_id::text)
       update queue_item q set state = 'dismissed', decision = 'superseded', decided_by = $4::uuid, decided_at = now()
         from twins t where q.id = t.id and q.state = 'open'`,
      [...args, personId],
    );
    if (gone.length > 0) {
      await tx.query(
        `update queue_item set state = 'dismissed', decision = 'superseded', decided_by = $3::uuid, decided_at = now()
          where brain_id = $1::uuid and claim_id = any($2::uuid[]) and state = 'open'`,
        [brainId, gone, personId],
      );
    }
    const decided = await tx.query(
      `update clash_group set state = 'decided', decision = $3, decided_by = $4::uuid, decided_at = now(), note = $5
        where brain_id = $1 and id = $2::uuid and state = 'open' returning id`,
      [brainId, id, body.decision, personId, body.note ?? null],
    );
    if (decided.length !== 1) throw new QueueRefusal("already_decided");
    const group = await groupView(tx, brainId, id);
    if (!group) throw new QueueRefusal("not_found");
    return { group, closed: closed.length };
  });
}
