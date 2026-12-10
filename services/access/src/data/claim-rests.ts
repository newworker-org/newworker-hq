// Contract line C4 (10 Dec 2026): what rests on a fact (answers, report lines, outputs, card fields, other facts)
// and what a fix would touch. api.md, "GET claims/:id/rests".
//
// Card fields come from the stored card's CardField.claims (W6 need 1), which the research close now writes.
// One read in the fact's Brain (inBrain), at the asker's view (level and areas), as the sheet reads it. A report,
// output or fact the asker may not see is counted in `hidden`, never shown. Each list is bounded. SQL takes
// parameters only.

import {
  CLAIM_RESTS_MAX,
  CLAIM_RESTS_MINE,
  type ClaimRests,
  type CompanyCard,
  companyCard,
} from "@hq/contracts";
import type { AskerView } from "./answer.js";
import { askedAsOf } from "./ask.js";
import { inBrain, type Tx } from "./tx.js";

/** The card groups that can name people: shown only from level 3, as a person thing is. */
const PEOPLE_GROUPS = new Set(["who"]);

const ISO = `'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'`;

/** GET claims/:id/rests. Null when there is no such fact the asker may see. */
export async function claimRests(
  tx: Tx,
  slug: string,
  id: string,
  personId: string,
  view: AskerView | null = null,
): Promise<{ rests: ClaimRests } | null> {
  const brains = await tx.query<{ id: string; card: unknown }>(
    "select id::text, card from brain where slug = $1",
    [slug],
  );
  const brain = brains[0];
  if (!brain) return null;
  return inBrain(tx, brain.id, async () => {
    const v = view ?? (await askedAsOf(tx, brain.id));
    const seen = await tx.query(
      `select 1 from claim c where c.brain_id = $1 and c.id = $2 and c.sensitivity <= $3
          and c.section_code = any($4::text[])`,
      [brain.id, id, v.level, v.sections],
    );
    if (seen.length === 0) return null;

    const counts = await tx.query<{ used: number; seen: number }>(
      `select count(distinct f.answer_id) filter (where f.use = 'used')::int as used,
              count(distinct f.answer_id) filter (where f.use = 'seen'
                and not exists (select from answer_fact g where g.brain_id = f.brain_id and g.answer_id = f.answer_id
                                  and g.claim_id = f.claim_id and g.use = 'used'))::int as seen
         from answer_fact f where f.brain_id = $1 and f.claim_id = $2`,
      [brain.id, id],
    );
    const mine = await tx.query<{ id: string; question: string; at: string }>(
      `select a.id::text, a.question, to_char(a.created_at at time zone 'UTC', ${ISO}) as at
         from answer a
        where a.brain_id = $1 and a.asked_by = $3 and a.sensitivity <= $4
          and exists (select from answer_fact f where f.brain_id = a.brain_id and f.answer_id = a.id
                        and f.claim_id = $2 and f.use = 'used')
        order by a.created_at desc, a.id desc limit $5`,
      [brain.id, id, personId, v.level, CLAIM_RESTS_MINE],
    );

    // Each list comes in one statement: the rows the asker may see (shown first, at most CLAIM_RESTS_MAX) and the
    // whole set's counts beside them (window counts run before the limit), so no count stops at the limit.
    type Totals = { total: number; shown_n: number; fixable: number; shown: boolean };
    // The latest edition of each report (scope, key, room), when that edition saw the fact: an older edition is never
    // rewritten, so it does not rest on the fact today.
    const reports = await tx.query<
      Totals & {
        id: string;
        scope: string;
        scope_key: string;
        edition: number;
        room: boolean;
        written_at: string;
        used: boolean;
        frozen: boolean;
        lines: number;
      }
    >(
      `with latest as (
         select distinct on (r.scope, r.scope_key, r.room) r.id, r.brain_id, r.scope, r.scope_key, r.room, r.edition,
                r.written_at, r.frozen, r.sensitivity, r.body
           from report r where r.brain_id = $1
          order by r.scope, r.scope_key, r.room, r.edition desc
       ), hit as (
         select r.*, l.used, r.sensitivity <= $3 as shown
           from latest r join report_claim l on l.brain_id = r.brain_id and l.report_id = r.id and l.claim_id = $2::uuid
       )
       select h.id::text, h.scope, h.scope_key, h.edition, h.room,
              to_char(h.written_at at time zone 'UTC', ${ISO}) as written_at, h.used, h.frozen, h.shown,
              (select count(*)::int from jsonb_each(h.body) e,
                      jsonb_array_elements(case jsonb_typeof(e.value) when 'array' then e.value
                        when 'object' then jsonb_build_array(e.value) else '[]'::jsonb end) x
                where jsonb_typeof(x) = 'object' and x->'claims' ? $2::uuid::text) as lines,
              (count(*) over ())::int as total, (count(*) filter (where h.shown) over ())::int as shown_n,
              (count(*) filter (where not h.frozen) over ())::int as fixable
         from hit h
        order by h.shown desc, h.written_at desc, h.id limit $4`,
      [brain.id, id, v.level, CLAIM_RESTS_MAX],
    );
    const outputs = await tx.query<
      Totals & {
        id: string;
        title: string;
        version: number;
        state: "draft" | "approved" | "sent";
        used: boolean;
      }
    >(
      `select o.id::text, o.title, o.version, o.state, l.used, o.sensitivity <= $3 as shown,
              (count(*) over ())::int as total, (count(*) filter (where o.sensitivity <= $3) over ())::int as shown_n,
              (count(*) filter (where o.state <> 'sent') over ())::int as fixable
         from output_claim l join output o on o.brain_id = l.brain_id and o.id = l.output_id
        where l.brain_id = $1 and l.claim_id = $2::uuid
        order by (o.sensitivity <= $3) desc, o.created_at desc, o.id limit $4`,
      [brain.id, id, v.level, CLAIM_RESTS_MAX],
    );
    const tied = await tx.query<Totals & { id: string; short: string }>(
      `select c.id::text, c.short, (c.sensitivity <= $3 and c.section_code = any($4::text[])) as shown,
              (count(*) over ())::int as total,
              (count(*) filter (where c.sensitivity <= $3 and c.section_code = any($4::text[])) over ())::int as shown_n,
              (count(*) over ())::int as fixable
         from claim_tie t join claim c on c.brain_id = t.brain_id and c.id = t.from_id
        where t.brain_id = $1 and t.to_id = $2::uuid and t.tie = 'rests_on' and c.state = 'live'
        order by (c.sensitivity <= $3 and c.section_code = any($4::text[])) desc, c.created_at desc, c.id limit $5`,
      [brain.id, id, v.level, v.sections, CLAIM_RESTS_MAX],
    );
    const items = await tx.query<{ n: number }>(
      `select count(*)::int as n from queue_item q
        where q.brain_id = $1 and q.state = 'open'
          and (q.claim_id = $2 or (q.kind = 'clash' and q.payload->'other_claim_ids' ? $2::text))`,
      [brain.id, id],
    );

    const used = counts[0]?.used ?? 0;
    const card = companyCard.safeParse(brain.card);
    const fields = card.success ? cardFieldsCiting(card.data, id, v.level) : [];
    const shownReports = reports.filter((r) => r.shown);
    const shownOutputs = outputs.filter((o) => o.shown);
    const shownFacts = tied.filter((t) => t.shown);
    const hiddenOf = (rows: Totals[]) => (rows[0] ? rows[0].total - rows[0].shown_n : 0);
    const fixOf = (rows: Totals[]) => rows[0]?.fixable ?? 0;
    return {
      rests: {
        answers: { used, seen: counts[0]?.seen ?? 0, mine },
        reports: shownReports.map((r) => ({
          id: r.id,
          scope: r.scope,
          scope_key: r.scope_key,
          edition: r.edition,
          room: r.room,
          written_at: r.written_at,
          used: r.used,
          frozen: r.frozen,
          lines: r.lines,
        })),
        outputs: shownOutputs.map((o) => ({
          id: o.id,
          title: o.title,
          version: o.version,
          state: o.state,
          used: o.used,
        })),
        card_fields: fields.slice(0, CLAIM_RESTS_MAX),
        facts: shownFacts.map((t) => ({ id: t.id, short: t.short })),
        hidden: hiddenOf(reports) + hiddenOf(outputs) + hiddenOf(tied),
        fix: {
          answers: used,
          // A frozen edition stays as it was, and a sent deck is gone: the next edition reads the new fact.
          reports: fixOf(reports),
          outputs: fixOf(outputs),
          card_fields: fields.length,
          facts: fixOf(tied),
          items: items[0]?.n ?? 0,
        },
      },
    };
  });
}

/**
 * The card fields that name the fact in `claims` (CardField.claims, written by the research close) and still stand
 * as found or confirmed: a field a person typed (ours) rests on nobody's fact. A "who" field only from level 3.
 */
export function cardFieldsCiting(
  card: CompanyCard,
  claimId: string,
  level: number,
): { group: string; label: string }[] {
  return card.groups
    .filter((g) => level >= 3 || !PEOPLE_GROUPS.has(g.key))
    .flatMap((g) =>
      g.fields
        .filter(
          (f) =>
            (f.state === "found" || f.state === "confirmed") && (f.claims ?? []).includes(claimId),
        )
        .map((f) => ({ group: g.key, label: f.label })),
    );
}
