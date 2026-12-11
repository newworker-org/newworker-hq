// The drift check of record_seen (migration 0012, task M12). The database keeps, for each record, what an asker
// needs to see its passages. This checks, for one Brain, that what is kept equals the rule worked out again
// from the facts and things, in two ways:
//   1. each record: the stored row (or none) against the row worked out from all its facts and the things they
//      name (the highest level, every area); for a record with no fact, 0045's early row (its own level, every
//      area of the Brain's kind) when its text is read, else none;
//   2. each passage: for a grid of askers (each level 1 to 4, with every area of the Brain's kind, each area
//      alone, all but each one, and none), the passages the rule as it stood before 0012 shows (kept below word
//      for word) against the passages the stored rows show.
// Both must give 0 differences. Read only, as the access service, in the Brain it names. SQL takes parameters only.

import { inBrain, type Tx } from "./tx.js";

/**
 * Migration 0045, written out without the stored rows: a record with no fact at all whose text is read is seen by an
 * asker at the record's level or above who may see every area of the Brain's kind. $1 brain, $2 level, $3 areas.
 */
const EARLY_RULE = `select p.id from passage p join record r on r.brain_id = p.brain_id and r.id = p.record_id
     where p.brain_id = $1 and p.sensitivity <= $2 and r.sensitivity <= $2 and r.removed_at is null
       and r.state in ('parsed', 'sorted', 'read', 'needs_you')
       and not exists (select 1 from claim c where c.brain_id = $1 and c.record_id = r.id)
       and exists (select 1 from section s join brain b on b.kind = s.brain_kind where b.id = $1)
       and not exists (select 1 from section s join brain b on b.kind = s.brain_kind
                        where b.id = $1 and s.code <> all($3::text[]))`;

/** The rule as it stood before migration 0012, with 0045's rule for a record with no fact beside it (data/passages.ts on main 1e02658), the reference. $1 brain, $2 level, $3 areas. */
const RULE_BEFORE = `select p.id from passage p join (
      select c.record_id from claim c where c.brain_id = $1
       group by c.record_id
      having bool_and(coalesce(c.sensitivity <= $2 and c.section_code = any($3::text[]), false))
         and not exists (select 1 from claim c2 join thing t on t.brain_id = c2.brain_id and t.id in (c2.about_id, c2.to_id)
                          where c2.brain_id = $1 and c2.record_id = c.record_id
                            and not coalesce(t.sensitivity <= $2 and t.section_code = any($3::text[]), false))) r
        on r.record_id = p.record_id
     where p.brain_id = $1 and p.sensitivity <= $2
       and p.record_id not in (select r.id from record r where r.brain_id = $1 and r.removed_at is not null)
    union
    ${EARLY_RULE}`;

/** The rule from the stored rows: the statement data/passages.ts runs. */
const RULE_STORED = `select p.id from passage p
      join record_seen s on s.brain_id = p.brain_id and s.record_id = p.record_id
     where p.brain_id = $1 and p.sensitivity <= $2 and s.level <= $2 and s.areas <@ $3::text[]
       and p.record_id not in (select r.id from record r where r.brain_id = $1 and r.removed_at is not null)`;

export type SeenDrift = {
  records: number;
  passages: number;
  /** Records whose stored row differs from the one worked out again (a row missing or left over counts). */
  rowsDiffer: number;
  /** How many askers the grid tried. */
  askers: number;
  /** Over all askers: passages one rule shows and the other does not. */
  passagesDiffer: number;
  /** The first askers that differed, for the message. */
  differ: { level: number; areas: string[]; before: number; stored: number }[];
};

/** The askers of the grid: each level, with all areas, each one alone, all but each one, and none. */
export function askerGrid(areas: string[]): { level: number; areas: string[] }[] {
  const sets: string[][] = [areas, []];
  for (const a of areas) {
    sets.push([a]);
    if (areas.length > 2) sets.push(areas.filter((b) => b !== a));
  }
  return [1, 2, 3, 4].flatMap((level) => sets.map((s) => ({ level, areas: s })));
}

export async function seenDrift(tx: Tx, brainId: string): Promise<SeenDrift> {
  return inBrain(tx, brainId, async () => {
    await tx.query("select set_config('jit', 'off', true)");
    const counts = await tx.query<{ records: number; passages: number; differ: number }>(
      `with worked as (
         select c.record_id, max(f.level) as level, array_agg(distinct f.area order by f.area) as areas
           from claim c
           cross join lateral (
             select c.sensitivity as level, c.section_code as area
             union all
             select t.sensitivity, t.section_code from thing t
              where t.brain_id = c.brain_id and t.id in (c.about_id, c.to_id)) f
          where c.brain_id = $1 and c.record_id is not null
          group by c.record_id
         having bool_and(f.level is not null and f.area is not null)
         union all
         -- 0045: a record with no fact at all, whose text is read, at its own level, with every area of the Brain's kind.
         select r.id, r.sensitivity, a.areas
           from record r
           cross join (select array_agg(s.code order by s.code) as areas
                         from section s join brain b on b.kind = s.brain_kind where b.id = $1) a
          where r.brain_id = $1 and r.state in ('parsed', 'sorted', 'read', 'needs_you') and a.areas is not null
            and not exists (select 1 from claim c where c.brain_id = $1 and c.record_id = r.id)),
       stored as (select s.record_id, s.level, s.areas from record_seen s where s.brain_id = $1)
       select (select count(*) from record where brain_id = $1)::int as records,
              (select count(*) from passage where brain_id = $1)::int as passages,
              (select count(*) from worked w full join stored s on s.record_id = w.record_id
                where w.record_id is null or s.record_id is null
                   or w.level is distinct from s.level or w.areas is distinct from s.areas)::int as differ`,
      [brainId],
    );
    const areas = (
      await tx.query<{ code: string }>(
        `select s.code from section s join brain b on b.kind = s.brain_kind where b.id = $1 order by s.code`,
        [brainId],
      )
    ).map((r) => r.code);
    const grid = askerGrid(areas);
    let passagesDiffer = 0;
    const differ: SeenDrift["differ"] = [];
    for (const asker of grid) {
      const rows = await tx.query<{ before: number; stored: number; differ: number }>(
        `with b as (${RULE_BEFORE}), s as (${RULE_STORED})
         select (select count(*) from b)::int as before, (select count(*) from s)::int as stored,
                ((select count(*) from (select id from b except select id from s) x)
                 + (select count(*) from (select id from s except select id from b) y))::int as differ`,
        [brainId, asker.level, asker.areas],
      );
      const r = rows[0];
      if (r && r.differ > 0) {
        passagesDiffer += r.differ;
        if (differ.length < 5) differ.push({ ...asker, before: r.before, stored: r.stored });
      }
    }
    const c = counts[0];
    return {
      records: c?.records ?? 0,
      passages: c?.passages ?? 0,
      rowsDiffer: c?.differ ?? 0,
      askers: grid.length,
      passagesDiffer,
      differ,
    };
  });
}

/** Every Brain, by slug: the drift check runs over each. The brain table is not sealed (data.md). */
export async function brainsForDrift(
  tx: Tx,
): Promise<{ id: string; slug: string; name: string }[]> {
  return tx.query<{ id: string; slug: string; name: string }>(
    "select id::text, slug, name from brain order by slug",
  );
}
