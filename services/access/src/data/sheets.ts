// The sheets behind a dot, and the fix by hand (api.md, C3).
//
// Every call names its Brain first (inBrain), so the seal holds; every read says its brain_id and
// takes the asker's view (level and areas). Reads are bounded: the contract's lists have no limit,
// these constants are the limit. SQL takes parameters only.

import {
  type claimSheet as claimShape,
  reportBody,
  THING_KINDS_PERSON,
  type thingSheet as thingShape,
} from "@hq/contracts";
import type { z } from "zod";
import type { AskerView } from "./answer.js";
import { askedAsOf } from "./ask.js";
import { writeAudit } from "./audit.js";
import { carryTies, lockOpenItems } from "./ties.js";
import { inBrain, type Tx } from "./tx.js";

/** Contract request 2 (B4 brief): a thing's bilgi are read 200 at a time, until a paged read exists. */
export const THING_SHEET_CLAIMS = 200;
/** Contract request 2: the ties of a thing sheet. */
export const THING_SHEET_TIES = 100;
/** Contract request 2: the open questions of a thing's area. */
export const THING_SHEET_QUESTIONS = 50;
/** Contract request 3: the bilgi that rest on a record. */
export const RECORD_SHEET_CLAIMS = 200;
/** Contract request 3: a record's text, whole passages, until this many characters. */
export const RECORD_SHEET_CHARS = 200_000;
/** The most passages one record sheet reads before it counts characters (a bound on the sort). */
export const RECORD_SHEET_PASSAGES = 10_000;

type ThingSheetReply = z.infer<typeof thingShape>;
type ClaimSheetReply = z.infer<typeof claimShape>;

type ClaimPii = NonNullable<NonNullable<ClaimSheetReply["claim"]["passage"]>["pii"]>;

type Brain = { id: string; state: string };

async function brainOf(tx: Tx, slug: string): Promise<Brain | null> {
  const rows = await tx.query<Brain>("select id::text, state from brain where slug = $1", [slug]);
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

    const claims = await tx.query<ThingSheetReply["claims"][number]>(
      `select c.id::text, c.kind, c.short, c.trust
         from claim c
        where c.brain_id = $1 and c.about_id = $2 and c.state = 'live' and ${CLAIM_SEEN("$3", "$4")}
        order by c.kind, c.created_at desc, c.id desc
        limit ${THING_SHEET_CLAIMS}`,
      [brain.id, id, v.level, v.sections],
    );

    // A tie is a live relation claim that starts or ends at this thing, read both ways as the Map reads
    // them. The other end is a thing the asker may see (area, level, person things from level 3) and
    // that was not merged away; a tie to itself is left out. The area check comes before the limit.
    // (to_id has no index: this is a contract need, claim (brain_id, to_id) where kind = 'relation'.)
    const ties = await tx.query<{
      claim_id: string;
      relation: string;
      other: { id: string; name: string };
    }>(
      `select c.id::text as claim_id, c.relation, jsonb_build_object('id', o.id::text, 'name', o.name) as other
         from claim c
         join thing o on o.brain_id = c.brain_id and o.merged_into is null
                     and o.id = case when c.about_id = $2 then c.to_id else c.about_id end
        where c.brain_id = $1 and (c.about_id = $2 or c.to_id = $2) and c.about_id <> c.to_id
          and c.state = 'live' and c.kind = 'relation'
          and ${CLAIM_SEEN("$3", "$4")}
          and o.sensitivity <= $3 and o.section_code = any($4::text[])
          and ($3 >= 3 or o.kind <> all($5::text[]))
        order by c.created_at desc, c.id desc
        limit ${THING_SHEET_TIES}`,
      [brain.id, id, v.level, v.sections, [...THING_KINDS_PERSON]],
    );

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
    return { thing, claims, ties, open_questions, report };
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
};

/** The passage rule of data.md ("Who may see a passage"), for one passage, as record_seen keeps it. */
const PASSAGE_SEEN = `p.sensitivity <= $3 and s.level <= $3 and s.areas <@ $4::text[]`;

export async function claimSheet(
  tx: Tx,
  slug: string,
  id: string,
  view: AskerView | null,
): Promise<ClaimSheetReply | null> {
  const brain = await brainOf(tx, slug);
  if (brain === null) return null;
  return inBrain(tx, brain.id, async () => {
    const v = await viewOf(tx, brain.id, view);
    const rows = await tx.query<ClaimRow>(
      `select c.id::text, c.kind, c.short, c.body, c.state, c.trust, c.origin,
              c.replaces::text as replaces_id, c.about_id::text as about_id, c.section_code,
              to_char(c.true_from, 'YYYY-MM-DD') as true_from,
              to_char(c.true_to, 'YYYY-MM-DD') as true_to,
              c.quote, c.check_verdict, c.record_id::text, c.passage_id::text
         from claim c
        where c.brain_id = $1 and c.id = $2 and ${CLAIM_SEEN("$3", "$4")}`,
      [brain.id, id, v.level, v.sections],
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

export async function recordSheet(tx: Tx, slug: string, id: string, view: AskerView | null) {
  const brain = await brainOf(tx, slug);
  if (brain === null) return null;
  return inBrain(tx, brain.id, async () => {
    const v = await viewOf(tx, brain.id, view);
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
      [brain.id, id, v.level],
    );
    const record = rows[0];
    if (!record) return null;

    const claims = await tx.query<{ id: string; kind: string; short: string; trust: string }>(
      `select c.id::text, c.kind, c.short, c.trust
         from claim c
        where c.brain_id = $1 and c.record_id = $2 and c.state = 'live' and ${CLAIM_SEEN("$3", "$4")}
        order by c.kind, c.created_at desc, c.id desc
        limit ${RECORD_SHEET_CLAIMS}`,
      [brain.id, id, v.level, v.sections],
    );

    // Whole passages in reading order, while the running total of characters stays within the bound.
    const passages = await tx.query<{
      page: number | null;
      page_last: number | null;
      body: string;
      pii: ClaimPii | null;
    }>(
      `select page, page_last, body, pii
         from (select page, page_last, body, pii,
                      sum(char_length(body)) over (order by page nulls last, start_char nulls last, id) as run,
                      ord
                 from (select p.page, p.page_last, p.body, p.pii, p.start_char, p.id,
                              row_number() over (order by p.page nulls last, p.start_char nulls last, p.id) as ord
                         from passage p
                         join record_seen s on s.brain_id = p.brain_id and s.record_id = p.record_id
                        where p.brain_id = $1 and p.record_id = $2 and ${PASSAGE_SEEN}
                        order by p.page nulls last, p.start_char nulls last, p.id
                        limit ${RECORD_SHEET_PASSAGES}) x) y
        where run <= ${RECORD_SHEET_CHARS}
        order by ord`,
      [brain.id, id, v.level, v.sections],
    );
    // Spans are offsets in code points (the record service counts Python string indexes), so a passage
    // joined after others is shifted by the code-point length of what comes before it.
    const pages: {
      page: number | null;
      page_last: number | null;
      text: string;
      pii?: ClaimPii;
      at: number;
    }[] = [];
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
    const out = pages.map(({ at: _at, ...rest }) => rest);
    return { record: { ...record, claims, pages: out } };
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
  if (brain.state === "archived") return "archived";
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
