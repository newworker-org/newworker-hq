// The sheets behind a dot, and the fix by hand (api.md, C3).
//
// Every call names its Brain first (inBrain), so the seal holds; every read says its brain_id and
// takes the asker's view (level and areas). Reads are bounded: the contract's lists have no limit,
// these constants are the limit. SQL takes parameters only.

import {
  type BrainLife,
  CLAIM_KINDS,
  type claimSheet as claimShape,
  isClosedLife,
  MAP_FACT_FLAGS,
  MAP_SEARCH_BODY,
  type MapFact,
  type MapSearchReply,
  OPAQUE_CURSOR,
  RECORD_SHEET_FIRST,
  type recordSheet as recordShape,
  reportBody,
  THING_KINDS_PERSON,
  type thingSheet as thingShape,
} from "@hq/contracts";
import { z } from "zod";
import type { AskerView } from "./answer.js";
import { askedAsOf, searchPattern } from "./ask.js";
import { writeAudit } from "./audit.js";
import { shownBody, shownShort } from "./gap-words.js";
import { carryTies, lockOpenItems } from "./ties.js";
import { inBrain, type Tx } from "./tx.js";

/** A thing's bilgi are read 200 at a time: the sheet's first page, and each page of `GET things/:id/claims`. */
export const THING_SHEET_CLAIMS = 200;
/** Contract request 2: the ties of a thing sheet. */
export const THING_SHEET_TIES = 100;
/** Contract request 2: the open questions of a thing's area. */
export const THING_SHEET_QUESTIONS = 50;
/** Contract request 3: the bilgi that rest on a record. */
export const RECORD_SHEET_CLAIMS = 200;
/** Contract request 3: a record's text, whole passages, until this many characters. */
export const RECORD_SHEET_CHARS = 200_000;

type ThingSheetReply = z.infer<typeof thingShape>;
type ClaimSheetReply = z.infer<typeof claimShape>;

type ClaimPii = NonNullable<NonNullable<ClaimSheetReply["claim"]["passage"]>["pii"]>;

type Brain = { id: string; life: BrainLife };

async function brainOf(tx: Tx, slug: string): Promise<Brain | null> {
  const rows = await tx.query<Brain>("select id::text, life from brain where slug = $1", [slug]);
  return rows[0] ?? null;
}

/** The asker's view in v1 is what Ask uses (level 4, every area) until wave 5. */
async function viewOf(tx: Tx, brainId: string, view: AskerView | null): Promise<AskerView> {
  return view ?? askedAsOf(tx, brainId);
}

/** The ends of a thing the asker may see: its level, its area, and a person thing only from level 3. */
function thingSeen(t: { sensitivity: number; section_code: string; kind: string }, v: AskerView) {
  if (t.sensitivity > v.level || !v.sections.includes(t.section_code)) return false;
  return !(THING_KINDS_PERSON as readonly string[]).includes(t.kind) || v.level >= 3;
}

const CLAIM_SEEN = (level: string, sections: string) =>
  `c.sensitivity <= ${level} and c.section_code = any(${sections}::text[])`;

// ---------- Cursors: opaque to the screen, base64url (no padding) of a small JSON that is read back ----------

function encodeCursor(key: object): string {
  return Buffer.from(JSON.stringify(key), "utf8").toString("base64url");
}

/** The key inside a cursor, or null when it does not decode, does not parse or fails its shape. */
function decodeCursor<T>(text: string, shape: z.ZodType<T>): T | null {
  if (!OPAQUE_CURSOR.test(text) || !/^[A-Za-z0-9_-]+$/.test(text)) return null;
  try {
    const json: unknown = JSON.parse(Buffer.from(text, "base64url").toString("utf8"));
    const read = shape.safeParse(json);
    return read.success ? read.data : null;
  } catch {
    return null;
  }
}

// The columns are int4: a number past them would make Postgres throw.
const INT4_MIN = -2_147_483_648;
const INT4_MAX = 2_147_483_647;

/** A thing's facts are paged by (kind, created_at, id). The time is written to the microsecond. */
const claimKey = z.object({
  k: z.enum(CLAIM_KINDS),
  t: z
    .string()
    .regex(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{6}Z$/)
    .refine((t) => {
      // A real date: it must survive a round trip, or Postgres would refuse it and the answer would be a 500.
      const ms = `${t.slice(0, 23)}Z`;
      const d = new Date(ms);
      return !Number.isNaN(d.getTime()) && d.toISOString() === ms;
    }),
  i: z.guid(),
});
export type ClaimKey = z.infer<typeof claimKey>;

/** A source's text is paged by (page, start_char, id); either of the first two may be null. */
const passageKey = z.object({
  p: z.number().int().min(INT4_MIN).max(INT4_MAX).nullable(),
  s: z.number().int().min(INT4_MIN).max(INT4_MAX).nullable(),
  i: z.guid(),
});
export type PassageKey = z.infer<typeof passageKey>;

type ClaimLine = ThingSheetReply["claims"][number];
type ClaimLineAt = ClaimLine & { at: string };

/**
 * A thing's live facts in the sheet's order (kind, newest first, id), after a key, `n + 1` of them so the
 * caller can tell whether more is left (index claim_about_live).
 */
export function claimsAfterSql(
  brainId: string,
  id: string,
  v: AskerView,
  after: ClaimKey | null,
  n: number,
) {
  const params: unknown[] = [brainId, id, v.level, v.sections];
  let past = "";
  if (after !== null) {
    params.push(after.k, after.t, after.i);
    past =
      "and (c.kind > $5 or (c.kind = $5 and (c.created_at, c.id) < ($6::timestamptz, $7::uuid)))";
  }
  params.push(n + 1);
  const text = `select c.id::text, c.kind, ${shownShort("c")} as short, c.trust,
            to_char(c.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as at
       from claim c
      where c.brain_id = $1 and c.about_id = $2 and c.state = 'live' and ${CLAIM_SEEN("$3", "$4")}
        ${past}
      order by c.kind, c.created_at desc, c.id desc
      limit $${params.length}::int`;
  return { text, params };
}

async function claimsAfter(
  tx: Tx,
  brainId: string,
  id: string,
  v: AskerView,
  after: ClaimKey | null,
  n: number,
): Promise<ClaimLineAt[]> {
  const q = claimsAfterSql(brainId, id, v, after, n);
  return tx.query<ClaimLineAt>(q.text, q.params);
}

/** At most `n` of the rows, and the cursor of the last one sent when more were left. */
function cutClaims(rows: ClaimLineAt[], n: number) {
  const sent = rows.slice(0, n);
  const last = sent[sent.length - 1];
  const next =
    rows.length > n && last
      ? encodeCursor({ k: last.kind, t: last.at, i: last.id } satisfies ClaimKey)
      : null;
  return { claims: sent.map(({ at: _at, ...c }) => c), next };
}

/** The ties of a thing: $1 brain, $2 thing, $3 level, $4 areas, $5 the person kinds. */
const tieBranch = (outer: string, far: string) =>
  `(select c.id::text as claim_id, c.relation, c.created_at, c.id as at_id,
           jsonb_build_object('id', o.id::text, 'name', o.name) as other
      from claim c
      join thing o on o.brain_id = c.brain_id and o.merged_into is null and o.id = ${far}
     where c.brain_id = $1 and ${outer}
       and c.state = 'live' and c.kind = 'relation'
       and ${CLAIM_SEEN("$3", "$4")}
       and o.sensitivity <= $3 and o.section_code = any($4::text[])
       and ($3 >= 3 or o.kind <> all($5::text[]))
     order by c.created_at desc, c.id desc
     limit ${THING_SHEET_TIES})`;
export const TIES_SQL = `select claim_id, relation, other
     from (${tieBranch("c.about_id = $2 and c.to_id <> $2", "c.to_id")}
           union all
           ${tieBranch("c.to_id = $2 and c.about_id <> $2", "c.about_id")}) u
    order by created_at desc, at_id desc
    limit ${THING_SHEET_TIES}`;

export async function thingSheet(
  tx: Tx,
  slug: string,
  id: string,
  view: AskerView | null,
): Promise<ThingSheetReply | null> {
  const brain = await brainOf(tx, slug);
  if (brain === null) return null;
  return inBrain(tx, brain.id, async () => {
    const v = await viewOf(tx, brain.id, view);
    const things = await tx.query<{
      id: string;
      name: string;
      type_key: string | null;
      type_label: string | null;
      section_code: string;
      kind: ThingSheetReply["thing"]["kind"];
      sensitivity: number;
    }>(
      `select t.id::text, t.name, t.type_key, bt.label as type_label, t.section_code, t.kind,
              t.sensitivity::int
         from thing t
         left join brain_type bt on bt.brain_id = t.brain_id and bt.key = t.type_key
        where t.brain_id = $1 and t.id = $2`,
      [brain.id, id],
    );
    const t = things[0];
    if (!t || !thingSeen(t, v)) return null;

    const first = cutClaims(
      await claimsAfter(tx, brain.id, id, v, null, THING_SHEET_CLAIMS),
      THING_SHEET_CLAIMS,
    );
    const { claims } = first;

    // A tie is a live relation claim that starts or ends at this thing, read both ways as the Map reads
    // them. The other end is a thing the asker may see (area, level, person things from level 3) and
    // that was not merged away; a tie to itself is left out. The area check comes before the limit.
    // Two branches (index claim_to for the far end, claim_about_live for the near one), each cut first;
    // the order and the limit then run over the two together.
    const ties = await tx.query<{
      claim_id: string;
      relation: string;
      other: { id: string; name: string };
    }>(TIES_SQL, [brain.id, id, v.level, v.sections, [...THING_KINDS_PERSON]]);

    const open_questions = await tx.query<{ question_code: string; label: string }>(
      `select q.code as question_code, q.label
         from question q join brain b on b.id = $1 and b.kind = q.brain_kind
        where q.section_code = $2
          and not exists (select 1 from claim c
                           where c.brain_id = $1 and c.state = 'live' and c.question_code = q.code)
        order by q.pos, q.code
        limit ${THING_SHEET_QUESTIONS}`,
      [brain.id, t.section_code],
    );

    const reports = await tx.query<{
      id: string;
      edition: number;
      room: boolean;
      frozen: boolean;
      written_at: Date;
      written_by: string;
      body: unknown;
    }>(
      `select id::text, edition, room, frozen, written_at, written_by, body
         from report
        where brain_id = $1 and scope = 'thing' and scope_key = $2 and room = false
          and sensitivity <= $3
        order by edition desc limit 1`,
      [brain.id, id, v.level],
    );
    const r = reports[0];
    const body = r ? reportBody.safeParse(r.body) : null;
    const report =
      r && body?.success
        ? {
            id: r.id,
            scope: "thing" as const,
            scope_key: id,
            edition: r.edition,
            room: r.room,
            frozen: r.frozen,
            written_at: r.written_at.toISOString(),
            written_by: r.written_by,
            body: body.data,
          }
        : null;

    const { sensitivity: _level, ...thing } = t;
    return { thing, claims, claims_next: first.next, ties, open_questions, report };
  });
}

type ClaimRow = {
  id: string;
  kind: ClaimSheetReply["claim"]["kind"];
  short: string;
  body: string;
  state: ClaimSheetReply["claim"]["state"];
  trust: ClaimSheetReply["claim"]["trust"];
  origin: NonNullable<ClaimSheetReply["claim"]["origin"]>;
  replaces_id: string | null;
  about_id: string | null;
  section_code: string;
  true_from: string | null;
  true_to: string | null;
  quote: string | null;
  check_verdict: ClaimSheetReply["claim"]["check_verdict"];
  record_id: string | null;
  passage_id: string | null;
  mine: boolean;
};

/** The passage rule of data.md ("Who may see a passage"), for one passage, as record_seen keeps it. */
const PASSAGE_SEEN = `p.sensitivity <= $3 and s.level <= $3 and s.areas <@ $4::text[]`;

export async function claimSheet(
  tx: Tx,
  slug: string,
  id: string,
  view: AskerView | null,
  personId: string | null = null,
): Promise<ClaimSheetReply | null> {
  const brain = await brainOf(tx, slug);
  if (brain === null) return null;
  return inBrain(tx, brain.id, async () => {
    const v = await viewOf(tx, brain.id, view);
    const rows = await tx.query<ClaimRow>(
      // B-S6: a gap an Ask left shows its neutral line, to everyone (data/gap-words.ts).
      `select c.id::text, c.kind, ${shownShort("c")} as short, ${shownBody("c")} as body, c.state, c.trust, c.origin,
              c.replaces::text as replaces_id, c.about_id::text as about_id, c.section_code,
              to_char(c.true_from, 'YYYY-MM-DD') as true_from,
              to_char(c.true_to, 'YYYY-MM-DD') as true_to,
              c.quote, c.check_verdict, c.record_id::text, c.passage_id::text,
              coalesce(c.created_by = $5::uuid, false) as mine
         from claim c
        where c.brain_id = $1 and c.id = $2 and ${CLAIM_SEEN("$3", "$4")}`,
      [brain.id, id, v.level, v.sections, personId],
    );
    const c = rows[0];
    if (!c) return null;

    const marks = await tx.query<{ n: number }>(
      "select count(*)::int as n from mark where brain_id = $1 and claim_id = $2",
      [brain.id, id],
    );

    // The older fact this one stands in for, only when the asker may open it.
    const older = c.replaces_id
      ? ((
          await tx.query<{ id: string }>(
            `select c.id::text from claim c
              where c.brain_id = $1 and c.id = $2 and ${CLAIM_SEEN("$3", "$4")}`,
            [brain.id, c.replaces_id, v.level, v.sections],
          )
        )[0] ?? null)
      : null;
    // The newest fact that replaced this one (index claim_replaced_by), only when the asker may open it.
    const newer =
      (
        await tx.query<{ id: string }>(
          `select c.id::text from claim c
            where c.brain_id = $1 and c.replaces = $2 and ${CLAIM_SEEN("$3", "$4")}
            order by c.created_at desc, c.id desc limit 1`,
          [brain.id, id, v.level, v.sections],
        )
      )[0] ?? null;
    // The thing it is about, by the rule of the thing sheet.
    const aboutRow = c.about_id
      ? ((
          await tx.query<{
            id: string;
            name: string;
            sensitivity: number;
            section_code: string;
            kind: string;
          }>(
            `select t.id::text, t.name, t.sensitivity::int, t.section_code, t.kind
               from thing t where t.brain_id = $1 and t.id = $2`,
            [brain.id, c.about_id],
          )
        )[0] ?? null)
      : null;
    const about =
      aboutRow && thingSeen(aboutRow, v) ? { id: aboutRow.id, name: aboutRow.name } : null;

    const source = c.record_id
      ? ((
          await tx.query<{ id: string; title: string; kind: string }>(
            `select id::text, title, kind from record
              where brain_id = $1 and id = $2 and removed_at is null and sensitivity <= $3`,
            [brain.id, c.record_id, v.level],
          )
        )[0] ?? null)
      : null;

    const passage =
      source && c.passage_id
        ? ((
            await tx.query<{
              id: string;
              page: number | null;
              page_last: number | null;
              body: string;
              context: string | null;
              pii: ClaimPii | null;
            }>(
              `select p.id::text, p.page, p.page_last, p.body, p.context, p.pii
                 from passage p
                 join record_seen s on s.brain_id = p.brain_id and s.record_id = p.record_id
                where p.brain_id = $1 and p.id = $2 and ${PASSAGE_SEEN}`,
              [brain.id, c.passage_id, v.level, v.sections],
            )
          )[0] ?? null)
        : null;

    const { record_id: _r, passage_id: _p, replaces_id: _rp, about_id: _a, ...claim } = c;
    const shown = passage
      ? (({ pii, ...rest }) => (pii && pii.length > 0 ? { ...rest, pii } : rest))(passage)
      : null;
    return {
      claim: {
        ...claim,
        replaces: older ? older.id : null,
        replaced_by: newer ? newer.id : null,
        about,
        passage: shown,
        source: source as ClaimSheetReply["claim"]["source"],
        marks: marks[0]?.n ?? 0,
      },
    };
  });
}

/** The text that follows a key, nulls last, in the order page, start_char, id. Fixed forms; values are parameters. */
function passagesAfter(key: PassageKey, params: unknown[]): string {
  const at = (value: unknown) => {
    params.push(value);
    return `$${params.length}`;
  };
  let startAfter: string;
  if (key.s !== null) {
    const s = at(key.s);
    const i = at(key.i);
    startAfter = `(p.start_char > ${s} or p.start_char is null or (p.start_char = ${s} and p.id > ${i}))`;
  } else {
    startAfter = `(p.start_char is null and p.id > ${at(key.i)})`;
  }
  if (key.p === null) return `and (p.page is null and ${startAfter})`;
  const page = at(key.p);
  return `and (p.page > ${page} or p.page is null or (p.page = ${page} and ${startAfter}))`;
}

type PassageRow = {
  id: string;
  page: number | null;
  start_char: number | null;
  page_last: number | null;
  body: string;
  len: number;
  run: number;
  pii: ClaimPii | null;
};

type RecordPage = z.infer<typeof recordShape>["record"]["pages"][number];

/**
 * Whole passages after a key, in reading order (index passage_record_order), at most `limit` of them and
 * while the running total of characters stays within RECORD_SHEET_CHARS. A passage alone over the bound is
 * still sent when it is first, or the reading could not move on. `next` is the key of the last passage sent
 * when more is left.
 */
export function passagesReadSql(
  brainId: string,
  id: string,
  v: AskerView,
  after: PassageKey | null,
  limit: number,
) {
  const params: unknown[] = [brainId, id, v.level, v.sections];
  const past = after === null ? "" : passagesAfter(after, params);
  params.push(limit + 1);
  const text = `select y.id, y.page, y.start_char, y.page_last, y.body, y.len, y.run, y.pii
       from (select x.*, sum(x.len) over (order by x.page nulls last, x.start_char nulls last, x.id) as run,
                    row_number() over (order by x.page nulls last, x.start_char nulls last, x.id) as rn
               from (select p.id::text, p.page, p.start_char, p.page_last, p.body, p.pii,
                            char_length(p.body) as len
                       from passage p
                       join record_seen s on s.brain_id = p.brain_id and s.record_id = p.record_id
                      where p.brain_id = $1 and p.record_id = $2 and ${PASSAGE_SEEN}
                        ${past}
                      order by p.page nulls last, p.start_char nulls last, p.id
                      limit $${params.length}::int) x) y
      where (y.run - y.len <= ${RECORD_SHEET_CHARS} or y.rn = 2)
      order by y.page nulls last, y.start_char nulls last, y.id`;
  return { text, params };
}

async function passagesRead(
  tx: Tx,
  brainId: string,
  id: string,
  v: AskerView,
  after: PassageKey | null,
  limit: number,
) {
  const q = passagesReadSql(brainId, id, v, after, limit);
  const rows = await tx.query<PassageRow>(q.text, q.params);
  const sent = rows.filter((r, n) => n < limit && (n === 0 || Number(r.run) <= RECORD_SHEET_CHARS));
  const last = sent[sent.length - 1];
  const more = rows.length > sent.length;
  const next =
    more && last
      ? encodeCursor({ p: last.page, s: last.start_char, i: last.id } satisfies PassageKey)
      : null;
  return { passages: sent, next };
}

/**
 * Passages joined into pages as the sheet shows them. Spans are offsets in code points (the record service
 * counts Python string indexes), so a passage joined after others is shifted by the code-point length of what
 * comes before it.
 */
function joinPages(passages: PassageRow[]): RecordPage[] {
  const pages: (RecordPage & { at: number })[] = [];
  for (const p of passages) {
    const last = pages[pages.length - 1];
    let page = last;
    if (last && last.page === p.page) {
      last.text += `\n\n${p.body}`;
      last.at += 2;
      if (p.page_last !== null) last.page_last = Math.max(last.page_last ?? 0, p.page_last);
    } else {
      page = { page: p.page, page_last: p.page_last, text: p.body, at: 0 };
      pages.push(page);
    }
    if (page) {
      if (p.pii && p.pii.length > 0) {
        const shift = page.at;
        page.pii = [
          ...(page.pii ?? []),
          ...p.pii.map((s) => ({ ...s, start: s.start + shift, end: s.end + shift })),
        ];
      }
      page.at += Array.from(p.body).length;
    }
  }
  return pages.map(({ at: _at, ...rest }) => rest);
}

/** The record the asker may open, or null: the same check for the sheet and for its later pages. */
async function recordSeen(tx: Tx, brainId: string, id: string, v: AskerView) {
  const rows = await tx.query<{
    id: string;
    title: string;
    kind: string;
    state: string;
    url: string | null;
    path: string | null;
    doc_date: string | null;
  }>(
    `select id::text, title, kind, state, url, path, to_char(doc_date, 'YYYY-MM-DD') as doc_date
       from record where brain_id = $1 and id = $2 and removed_at is null and sensitivity <= $3`,
    [brainId, id, v.level],
  );
  return rows[0] ?? null;
}

export async function recordSheet(tx: Tx, slug: string, id: string, view: AskerView | null) {
  const brain = await brainOf(tx, slug);
  if (brain === null) return null;
  return inBrain(tx, brain.id, async () => {
    const v = await viewOf(tx, brain.id, view);
    const record = await recordSeen(tx, brain.id, id, v);
    if (!record) return null;

    const claims = await tx.query<{ id: string; kind: string; short: string; trust: string }>(
      `select c.id::text, c.kind, c.short, c.trust
         from claim c
        where c.brain_id = $1 and c.record_id = $2 and c.state = 'live' and ${CLAIM_SEEN("$3", "$4")}
        order by c.kind, c.created_at desc, c.id desc
        limit ${RECORD_SHEET_CLAIMS}`,
      [brain.id, id, v.level, v.sections],
    );

    const first = await passagesRead(tx, brain.id, id, v, null, RECORD_SHEET_FIRST);
    return {
      record: { ...record, claims, pages: joinPages(first.passages), pages_next: first.next },
    };
  });
}

/** The facts of a thing after the sheet's first page. Null: not found; "bad_cursor": the cursor is not ours. */
export async function thingClaims(
  tx: Tx,
  slug: string,
  id: string,
  view: AskerView | null,
  after: string | undefined,
  limit: number,
): Promise<{ claims: ClaimLine[]; next: string | null } | null | "bad_cursor"> {
  const brain = await brainOf(tx, slug);
  if (brain === null) return null;
  return inBrain(tx, brain.id, async () => {
    const v = await viewOf(tx, brain.id, view);
    const things = await tx.query<{ sensitivity: number; section_code: string; kind: string }>(
      `select t.sensitivity::int, t.section_code, t.kind from thing t where t.brain_id = $1 and t.id = $2`,
      [brain.id, id],
    );
    const t = things[0];
    if (!t || !thingSeen(t, v)) return null;
    const key = after === undefined ? null : decodeCursor(after, claimKey);
    if (after !== undefined && key === null) return "bad_cursor";
    return cutClaims(await claimsAfter(tx, brain.id, id, v, key, limit), limit);
  });
}

/** Contract line C2: a topic's facts for the Map are paged by (created_at, id), newest first. */
const mapFactKey = claimKey.pick({ t: true, i: true });

type MapFactRow = {
  id: string;
  kind: MapFact["kind"];
  trust: MapFact["trust"];
  source_kind: string | null;
  source_origin: string | null;
  learned_at: string;
  clash: boolean;
  hand: boolean;
  replaced: boolean;
  old: boolean;
  waiting: boolean;
};

/**
 * Contract line C2: a thing's live facts, compact, for the Map's dots (newest first; claim_about_live finds them, then
 * they are sorted), read at
 * the asker's level and areas as the sheet reads them. No sentence and no words of a source. The flags are keyed
 * reads: an open clash item naming it, a source shown only when the asker may see it (as the claim sheet),  (queue_open_claim), a person's fix (origin hand), a newer fact that replaces it
 * (claim_replaced_by; a live one the asker may see, as the claim sheet's replaced_by), a period that ended before today, any other open Bekleyen item naming it.
 * Null: not found; "bad_cursor": the cursor is not ours.
 */
export async function mapFacts(
  tx: Tx,
  slug: string,
  id: string,
  view: AskerView | null,
  after: string | undefined,
  limit: number,
): Promise<{ facts: MapFact[]; next: string | null } | null | "bad_cursor"> {
  const brain = await brainOf(tx, slug);
  if (brain === null) return null;
  return inBrain(tx, brain.id, async () => {
    const v = await viewOf(tx, brain.id, view);
    const things = await tx.query<{ sensitivity: number; section_code: string; kind: string }>(
      `select t.sensitivity::int, t.section_code, t.kind from thing t where t.brain_id = $1 and t.id = $2`,
      [brain.id, id],
    );
    const t = things[0];
    if (!t || !thingSeen(t, v)) return null;
    const key = after === undefined ? null : decodeCursor(after, mapFactKey);
    if (after !== undefined && key === null) return "bad_cursor";
    const rows = await tx.query<MapFactRow>(
      `select c.id::text, c.kind, c.trust, r.kind as source_kind, r.origin as source_origin,
              to_char(c.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as learned_at,
              exists (select 1 from queue_item q
                       where q.brain_id = $1 and q.claim_id = c.id and q.state = 'open' and q.kind = 'clash') as clash,
              c.origin = 'hand' as hand,
              exists (select 1 from claim n
                       where n.brain_id = $1 and n.replaces = c.id and n.state = 'live'
                         and n.sensitivity <= $3 and n.section_code = any($4::text[])) as replaced,
              coalesce(c.true_to < current_date, false) as old,
              exists (select 1 from queue_item q
                       where q.brain_id = $1 and q.claim_id = c.id and q.state = 'open' and q.kind <> 'clash') as waiting
         from claim c
         left join record r on r.brain_id = c.brain_id and r.id = c.record_id
                           and r.removed_at is null and r.sensitivity <= $3
        where c.brain_id = $1 and c.about_id = $2 and c.state = 'live' and ${CLAIM_SEEN("$3", "$4")}
          and ($5::timestamptz is null or (c.created_at, c.id) < ($5::timestamptz, $6::uuid))
        order by c.created_at desc, c.id desc
        limit $7::int`,
      [brain.id, id, v.level, v.sections, key?.t ?? null, key?.i ?? null, limit + 1],
    );
    const sent = rows.slice(0, limit);
    const last = sent[sent.length - 1];
    const next =
      rows.length > limit && last ? encodeCursor({ t: last.learned_at, i: last.id }) : null;
    return {
      facts: sent.map((r) => ({
        id: r.id,
        kind: r.kind,
        trust: r.trust,
        source:
          r.source_kind !== null && r.source_origin !== null
            ? { kind: r.source_kind, origin: r.source_origin }
            : null,
        learned_at: r.learned_at,
        flags: MAP_FACT_FLAGS.filter((f) => r[f]),
      })),
      next,
    };
  });
}

/**
 * The SQL twin of plainQuestion() (ask.ts), the fold of answer.question_plain (0013), on any text expression:
 * never lower(), which follows the database's language setting.
 */
const FOLD = (x: string) =>
  `translate(translate(translate(normalize(${x}, NFC), 'İIŞĞÜÖÇÂÎÛ', 'iışğüöçâîû'),
     'ABCDEFGHIJKLMNOPQRSTUVWXYZÀÁÃÄÅÆÈÉÊËÌÍÏÐÑÒÓÔÕØÙÚÝÞ',
     'abcdefghijklmnopqrstuvwxyzàáãäåæèéêëìíïðñòóôõøùúýþ'), 'ışğüöçâîû', 'isguocaiu')`;

/** A thing the asker may see, in SQL (thingSeen): $3 the level, $4 the areas. */
const THING_SEEN = (t: string) =>
  `${t}.merged_into is null and ${t}.sensitivity <= $3 and ${t}.section_code = any($4::text[])
   and (${t}.kind <> all($5::text[]) or $3 >= 3)`;

/**
 * Task F7.4: the Map's search. Topics by name or alias, facts by their sentence, files by title; each group its
 * first `limit` and its total, at the asker's level. Folded the Turkish way on both sides, anywhere in the text.
 * Null: no such Brain.
 */
export async function mapSearch(
  tx: Tx,
  slug: string,
  q: string,
  limit: number,
  view: AskerView | null,
): Promise<MapSearchReply | null> {
  const brain = await brainOf(tx, slug);
  if (brain === null) return null;
  return inBrain(tx, brain.id, async () => {
    const v = await viewOf(tx, brain.id, view);
    const args = [brain.id, searchPattern(q), v.level, v.sections, [...THING_KINDS_PERSON], limit];
    const liveClaims = (about: string) =>
      `(select count(*)::int from claim c
         where c.brain_id = $1 and c.${about} and c.state = 'live' and ${CLAIM_SEEN("$3", "$4")})`;
    const topics = await tx.query<{
      id: string;
      name: string;
      section_code: string;
      claims: number;
      total: number;
    }>(
      `with hit as (
         select t.id, t.name, t.section_code from thing t
          where t.brain_id = $1 and ${THING_SEEN("t")}
            and (${FOLD("t.name")} like $2 escape '\\'
                 or exists (select from unnest(t.aliases) a where ${FOLD("a")} like $2 escape '\\')))
       select h.id::text, h.name, h.section_code, ${liveClaims("about_id = h.id")} as claims,
              count(*) over ()::int as total
         from hit h order by claims desc, h.name, h.id limit $6`,
      args,
    );
    const facts = await tx.query<{
      id: string;
      kind: MapSearchReply["facts"]["items"][number]["kind"];
      trust: MapSearchReply["facts"]["items"][number]["trust"];
      body: string;
      section_code: string;
      about_id: string | null;
      about_name: string | null;
      total: number;
    }>(
      // B-S6: a gap an Ask left is found and shown by its neutral line only, never by the question's words.
      `select c.id::text, c.kind, c.trust, left(${shownBody("c")}, ${MAP_SEARCH_BODY}) as body, c.section_code,
              t.id::text as about_id, t.name as about_name, count(*) over ()::int as total
         from claim c
         left join thing t on t.brain_id = c.brain_id and t.id = c.about_id and ${THING_SEEN("t")}
        where c.brain_id = $1 and c.state = 'live' and ${CLAIM_SEEN("$3", "$4")}
          and ${FOLD(shownBody("c"))} like $2 escape '\\'
        order by c.created_at desc, c.id desc limit $6`,
      args,
    );
    const files = await tx.query<{
      id: string;
      title: string | null;
      kind: MapSearchReply["files"]["items"][number]["kind"];
      claims: number;
      total: number;
    }>(
      `with hit as (
         select r.id, r.title, r.kind from record r
          where r.brain_id = $1 and r.removed_at is null and r.sensitivity <= $3
            and ${FOLD("r.title")} like $2 escape '\\')
       select h.id::text, h.title, h.kind, ${liveClaims("record_id = h.id")} as claims,
              count(*) over ()::int as total
         from hit h order by claims desc, h.title, h.id limit $5`,
      [brain.id, searchPattern(q), v.level, v.sections, limit],
    );
    return {
      topics: {
        items: topics.map(({ total: _, ...t }) => t),
        total: topics[0]?.total ?? 0,
      },
      facts: {
        items: facts.map((f) => ({
          id: f.id,
          kind: f.kind,
          trust: f.trust,
          body: f.body,
          section_code: f.section_code,
          about:
            f.about_id !== null && f.about_name !== null
              ? { id: f.about_id, name: f.about_name }
              : null,
        })),
        total: facts[0]?.total ?? 0,
      },
      files: {
        items: files.map(({ total: _, ...f }) => f),
        total: files[0]?.total ?? 0,
      },
    };
  });
}

/** A source's text after the sheet's first page. Null: not found; "bad_cursor": the cursor is not ours. */
export async function recordPages(
  tx: Tx,
  slug: string,
  id: string,
  view: AskerView | null,
  after: string | undefined,
  limit: number,
): Promise<{ pages: RecordPage[]; next: string | null } | null | "bad_cursor"> {
  const brain = await brainOf(tx, slug);
  if (brain === null) return null;
  return inBrain(tx, brain.id, async () => {
    const v = await viewOf(tx, brain.id, view);
    if (!(await recordSeen(tx, brain.id, id, v))) return null;
    const key = after === undefined ? null : decodeCursor(after, passageKey);
    if (after !== undefined && key === null) return "bad_cursor";
    const read = await passagesRead(tx, brain.id, id, v, key, limit);
    return { pages: joinPages(read.passages), next: read.next };
  });
}

export type Replace = { body: string; short?: string; true_from?: string; true_to?: string };

export type Replaced = {
  claim: { id: string; kind: string; short: string; trust: "draft"; replaces: string };
};

/** The words cut to 48 characters at the last space (a letter count, not a byte count). */
export function shortOf(body: string): string {
  const letters = Array.from(body.trim());
  if (letters.length <= 48) return letters.join("");
  const cut = letters.slice(0, 48).join("");
  const space = cut.lastIndexOf(" ");
  return (space > 0 ? cut.slice(0, space) : cut).trimEnd();
}

/**
 * The fix by hand (rule 2: nothing is deleted). The old live claim becomes superseded, a new claim with
 * origin hand takes its place, and the open items that waited on the old one are dismissed. One piece of work,
 * facts first and queue items after. Answers null (not found), "archived", "not_live" or "bad_dates".
 */
export async function replaceClaim(
  tx: Tx,
  slug: string,
  id: string,
  personId: string,
  input: Replace,
  view: AskerView | null = null,
): Promise<Replaced | null | "archived" | "not_live" | "bad_dates"> {
  const brain = await brainOf(tx, slug);
  if (brain === null) return null;
  if (isClosedLife(brain.life)) return "archived";
  return inBrain(tx, brain.id, async () => {
    const v = await viewOf(tx, brain.id, view);
    const old = await tx.query<{ true_from: string | null; true_to: string | null }>(
      `select to_char(c.true_from, 'YYYY-MM-DD') as true_from, to_char(c.true_to, 'YYYY-MM-DD') as true_to
         from claim c where c.brain_id = $1 and c.id = $2 and ${CLAIM_SEEN("$3", "$4")}`,
      [brain.id, id, v.level, v.sections],
    );
    const before = old[0];
    if (!before) return null;
    const from = input.true_from ?? before.true_from;
    const to = input.true_to ?? before.true_to;
    if (from && to && to < from) return "bad_dates";
    const dated = input.true_from !== undefined || input.true_to !== undefined;

    // The order of every piece of work that touches a fact: the open items first (those on this fact, and the clash
    // items that name it as the older side), then the fact. A decision in Bekleyen takes them in the same order.
    await lockOpenItems(tx, brain.id, [id]);
    // The guard: two fixes at once, the second finds no live row (read committed re-checks the where).
    const gone = await tx.query<{ id: string }>(
      `update claim c set state = 'superseded', retired_reason = 'hand_fix'
        where c.brain_id = $1 and c.id = $2 and c.state = 'live' returning c.id::text`,
      [brain.id, id],
    );
    if (gone.length === 0) return "not_live";

    const made = await tx.query<{ id: string; kind: string; short: string; trust: "draft" }>(
      `insert into claim (brain_id, kind, about_id, to_id, relation, section_code, question_code,
                          short, body, grade, likelihood, seen_by, origin, record_id, passage_id,
                          created_by, state, replaces, true_from, true_to, date_basis,
                          sensitivity_stated, quote, trust)
       select o.brain_id, o.kind, o.about_id, o.to_id, o.relation, o.section_code, o.question_code,
              $3, $4, o.grade, o.likelihood, o.seen_by, 'hand', o.record_id, o.passage_id,
              $5, 'live', o.id, $6::date, $7::date,
              case when $8::boolean then 'stated' else o.date_basis end,
              o.sensitivity_stated, o.quote, 'draft'
         from claim o where o.brain_id = $1 and o.id = $2
       returning id::text, kind, short, trust`,
      [brain.id, id, input.short ?? shortOf(input.body), input.body, personId, from, to, dated],
    );
    const row = made[0];
    if (!row) throw new Error("the new claim was not written");

    await tx.query(
      `update queue_item set state = 'dismissed', decision = 'superseded', decided_by = $3, decided_at = now()
        where brain_id = $1 and claim_id = $2 and state = 'open'`,
      [brain.id, id, personId],
    );
    // The new fact carries the old one's ties: a gap it closed stays closed, a clash question stays asked.
    await carryTies(tx, brain.id, [{ old: id, new: row.id }]);
    await writeAudit(tx, personId, "claim.replace", `claim:${row.id}`, { replaces: id });
    return { claim: { ...row, replaces: id } };
  });
}
