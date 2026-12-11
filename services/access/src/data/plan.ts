// The plan line's read (task R3.2, GET /api/research/plan): each depth's cap from the budget rows run:<depth>, and
// the questions a round would take, in its own order. For a Brain they are its round candidates (data/rounds.ts), read
// inside its seal; for a company not made yet, the questions of the company kind outside sections only we see.

import { RESEARCH_DEPTHS } from "@hq/contracts";
import { brainBySlug } from "./records.js";
import { roundCandidates } from "./rounds.js";
import { inBrain, type Tx } from "./tx.js";

export type PlanRead = {
  caps: Record<(typeof RESEARCH_DEPTHS)[number], string>;
  questions: { key: string; area: string; area_name: string; text: string }[];
};

/**
 * Each depth's cap, from the budget rows run:<depth> (config/budgets.yaml, loaded by db:seed), as exact decimal text.
 * The plan line and Önerilen (data/suggestions.ts) both read it here, so no price is copied into code.
 */
export async function runCaps(tx: Tx): Promise<PlanRead["caps"]> {
  const rows = await tx.query<{ scope: string; usd: string }>(
    "select scope, usd::text from budget where scope = any($1::text[])",
    [RESEARCH_DEPTHS.map((d) => `run:${d}`)],
  );
  const cap = (d: string) => {
    const row = rows.find((r) => r.scope === `run:${d}`);
    if (!row) throw new Error(`the budget table has no row "run:${d}"`);
    return row.usd;
  };
  return { light: cap("light"), standard: cap("standard"), deep: cap("deep") };
}

/** Null when the slug names no Brain that research can start in (not a company, or not there). */
export async function researchPlanRead(
  tx: Tx,
  slug: string | null,
  input: { limit: number; gapMaxLevel: number },
): Promise<PlanRead | null> {
  const caps = await runCaps(tx);
  const names = new Map(
    (
      await tx.query<{ code: string; name: string }>(
        "select code, name from section where brain_kind = 'company'",
      )
    ).map((r) => [r.code, r.name]),
  );
  const named = (area: string) => names.get(area) ?? area;

  if (slug === null) {
    const holes = await tx.query<{ code: string; section_code: string; body: string }>(
      `select q.code, q.section_code, q.body
         from question q join section s on s.brain_kind = q.brain_kind and s.code = q.section_code
        where q.brain_kind = 'company' and not s.us_only
        order by s.pos, s.code, q.pos, q.code limit $1`,
      [input.limit],
    );
    return {
      caps,
      questions: holes.map((h) => ({
        key: h.code,
        area: h.section_code,
        area_name: named(h.section_code),
        text: h.body,
      })),
    };
  }
  const brain = await brainBySlug(tx, slug);
  if (brain?.kind !== "company") return null;
  const candidates = await roundCandidates(tx, brain.id, input);
  // A gap an Ask left carries the asker's own question, which only they and a founder may read
  // (data/ask.ts). The plan shows every gap by its own claim's words instead.
  const gapIds = candidates.flatMap((c) => (c.claimId === null ? [] : [c.claimId]));
  const own = new Map<string, string>();
  if (gapIds.length > 0) {
    const rows = await inBrain(tx, brain.id, () =>
      tx.query<{ id: string; body: string }>(
        "select id::text, body from claim where brain_id = $1 and id = any($2::uuid[])",
        [brain.id, gapIds],
      ),
    );
    for (const r of rows) own.set(r.id, r.body);
  }
  return {
    caps,
    questions: candidates.map((c) => ({
      key: c.key,
      area: c.area,
      area_name: named(c.area),
      text: c.claimId === null ? c.text : (own.get(c.claimId) ?? c.text),
    })),
  };
}
