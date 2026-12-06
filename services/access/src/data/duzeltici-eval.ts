// The Düzeltici's eval data (job B10B). Like the load test's, it is separate from createData: no worker can reach it.
// Every function runs in one transaction as hq_app and names its Brain (inBrain). SQL takes parameters only. It makes a
// Brain of its own with made-up "Örnek" sources, things and facts, and reads back what a set came to.

import type { DbPool } from "../platform/types.js";
import type { EvalResult, EvalWorld } from "../work/duzeltici-eval.js";
import { inBrain, work } from "./tx.js";

export function createDuzelticiEvalData(pool: DbPool) {
  return {
    /** A person to ask as: the first one in the database. Null: none (run pnpm people:add). */
    anyPerson: () =>
      work(pool, async (tx) => {
        const rows = await tx.query<{ id: string }>(
          "select id::text from person order by created_at, id limit 1",
        );
        return rows[0]?.id ?? null;
      }),

    /** A Brain of its own with the world's sources, things and facts. Answers its id, its slug and the facts' ids by case id. */
    plant: (slug: string, world: EvalWorld) =>
      work(pool, async (tx) => {
        const made = await tx.query<{ id: string }>(
          "insert into brain (kind, slug, name, state) values ('company', $1, 'Örnek Düzeltici denemesi', 'target') returning id::text",
          [slug],
        );
        const brainId = made[0]?.id;
        if (!brainId) throw new Error("the Brain was not made");
        return inBrain(tx, brainId, async () => {
          const sources = new Map<string, { rec: string; passage: string }>();
          for (const s of world.sources) {
            const rec = (
              await tx.query<{ id: string }>(
                `insert into record (brain_id, kind, origin, title, sensitivity, state)
                 values ($1, 'note', 'typed', $2, 2, 'parsed') returning id::text`,
                [brainId, `Örnek kaynak ${s.id}`],
              )
            )[0]?.id;
            const passage = (
              await tx.query<{ id: string }>(
                `insert into passage (record_id, brain_id, page, start_char, end_char, body, sensitivity)
                 values ($1, $2, 1, 0, $3, $4, 2) returning id::text`,
                [rec, brainId, Array.from(s.text).length, s.text],
              )
            )[0]?.id;
            if (!rec || !passage) throw new Error("a source was not written");
            sources.set(s.id, { rec, passage });
          }
          const things = new Map<string, string>();
          for (const name of new Set(world.facts.map((f) => f.thing))) {
            const row = (
              await tx.query<{ id: string }>(
                `insert into thing (brain_id, kind, name, section_code, sensitivity_stated)
                 values ($1, 'company', $2, 'B', 1) returning id::text`,
                [brainId, name],
              )
            )[0];
            if (!row) throw new Error("a thing was not written");
            things.set(name, row.id);
          }
          const facts: Record<string, string> = {};
          for (const f of world.facts) {
            const src = sources.get(f.source);
            if (!src) throw new Error(`the fact ${f.id} names no source`);
            const row = (
              await tx.query<{ id: string }>(
                `insert into claim (brain_id, kind, about_id, section_code, short, body, origin, record_id, passage_id, quote,
                                    state, trust, check_verdict, checked_by_worker, checked_by_version, checked_at)
                 values ($1, 'fact', $2, $3, left($4, 48), $4, 'import', $5, $6, $7, 'live', 'checked', 'holds',
                         'ornek-checker', 1, now())
                 returning id::text`,
                [brainId, things.get(f.thing), f.section, f.body, src.rec, src.passage, f.quote],
              )
            )[0];
            if (!row) throw new Error("a fact was not written");
            facts[f.id] = row.id;
          }
          return { brainId, slug, facts };
        });
      }),

    /** What a case's set came to: its state, its note, and its lines by the case's fact ids. */
    result: (brainId: string, setId: string, facts: Record<string, string>) =>
      work(pool, (tx) =>
        inBrain(tx, brainId, async (): Promise<EvalResult | null> => {
          const sets = await tx.query<{ state: string; note: string | null }>(
            "select state, note from change_set where brain_id = $1 and id = $2::uuid",
            [brainId, setId],
          );
          const set = sets[0];
          if (!set) return null;
          const byId = new Map(Object.entries(facts).map(([k, v]) => [v, k]));
          const lines = await tx.query<{ claim_id: string; action: string; body: string | null }>(
            `select l.claim_id::text, l.action, n.body
               from change_set_line l left join claim n on n.brain_id = l.brain_id and n.id = l.new_claim_id
              where l.brain_id = $1 and l.set_id = $2::uuid order by l.n`,
            [brainId, setId],
          );
          return {
            state: set.state,
            note: set.note,
            lines: lines.map((l) => ({
              fact: byId.get(l.claim_id) ?? l.claim_id,
              action: l.action,
              body: l.body,
            })),
          };
        }),
      ),
  };
}
