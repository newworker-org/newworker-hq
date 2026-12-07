// Groups are types (docs/contracts/data.md, "Groups are types, kept in two tables"; task B5).
// What the Reader may give a thing as its type, and the proposal of a new group. Each function
// names the Brain for its own statements (inBrain). SQL takes parameters only.

import { inBrain, type Tx } from "./tx.js";

/** One type a thing of this Brain may carry. `source` says whose it is. */
export type AllowedType = {
  key: string;
  label: string;
  plural: string;
  area: string;
  area_name: string;
  base: string;
  source: "own" | "pack" | "core";
};

/**
 * The types this Brain may give a thing, the way the trigger of migration 0016 finds them: the Brain's own
 * approved types first, then its pack, then core. A key that two of them hold is listed once, from the
 * first. Only a company Brain has types, so any other kind of Brain gets none.
 */
export async function allowedTypes(tx: Tx, brainId: string): Promise<AllowedType[]> {
  return inBrain(tx, brainId, () =>
    tx.query<AllowedType>(
      `select x.key, x.label, x.plural, x.area, s.name as area_name, x.base, x.source
         from (
           select distinct on (u.key) u.* from (
             select 1 as rank, 'own' as source, o.key, o.label, o.plural, o.area, o.base
               from brain_type o where o.brain_id = $1 and o.state = 'approved'
             union all
             select case when t.pack = 'core' then 3 else 2 end, case when t.pack = 'core' then 'core' else 'pack' end,
                    t.key, t.label, t.plural, t.area, t.base
               from thing_type t
              where t.pack = 'core' or t.pack = (select b.pack from brain b where b.id = $1)
           ) u order by u.key, u.rank
         ) x
         join brain b on b.id = $1 and b.kind = 'company'
         join section s on s.brain_kind = 'company' and s.code = x.area
        order by x.rank, x.key`,
      [brainId],
    ),
  );
}

/** A group's key from its label: lower-case ASCII letters, digits and "_" (the form config/types/ holds). */
export function keyOfLabel(label: string): string {
  return label
    .toLocaleLowerCase("tr")
    .replace(/ç/g, "c")
    .replace(/ğ/g, "g")
    .replace(/ı/g, "i")
    .replace(/ö/g, "o")
    .replace(/ş/g, "s")
    .replace(/ü/g, "u")
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

/** The key a `group_hint` row holds: the folded label with single dashes (the table's check). */
export const hintKeyOf = (label: string): string => keyOfLabel(label).replace(/_/g, "-");
/** The type key (with "_") that a hint's key stands for. */
export const typeKeyOfHint = (hintKey: string): string => hintKey.replace(/-/g, "_");

/** Things with no type that the Reader gave the same new group name, at least this many, make a proposal. */
export const GROUP_MIN = 3;
export const EXAMPLES_MAX = 3;

export type Proposed = { key: string; label: string; things: number };

/** A key that no label of a person's words gives: "g_" and ten hex digits. The key is the proposal's id. */
function newKey(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(5));
  return `g_${Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("")}`;
}

/** What a proposal's queue item says. A fixed title: no word of the Brain stands in an unsealed table. */
export const PROPOSAL_TITLE = "Yeni grup önerisi";

/**
 * The proposal of new groups (task B5; on since B3b). The Reader writes a `group_hint` row (migration 0020) for a
 * thing it found no type for and could name a kind for. When at least GROUP_MIN things of this Brain that still
 * have no type (and are not merged away) carry the same label key, this writes one `brain_type` row in `proposed`
 * with a generated key, up to three of them as examples, and one `queue_item` of kind `proposal` whose title
 * is fixed and whose payload holds the `brain_type` key (its id) only. The screen
 * reads the sealed row for the words. A company Brain only. A label that this Brain already holds (in any
 * state, so a group a person turned down is not proposed again), a key that any `thing_type` row holds in any
 * pack, and a label with an open proposal are left alone, so one label is never proposed twice. Code decides;
 * the model only named the group.
 */
export async function proposeGroups(
  tx: Tx,
  brainId: string,
  by: { taskId: string; worker: string },
): Promise<Proposed[]> {
  return inBrain(tx, brainId, async () => {
    const company = await tx.query("select 1 from brain where id = $1 and kind = 'company'", [
      brainId,
    ]);
    if (company.length === 0) return [];
    // Review L1, finding 1: two Matchers of one Brain may run at once now (src/work/pool.ts). The look at the held
    // labels and the insert are one step per Brain, under a lock for this transaction only (a parameter, never text).
    await tx.query("select pg_advisory_xact_lock(hashtextextended($1, 0))", [
      `types:propose:${brainId}`,
    ]);
    // The hints live in their sealed table (migration 0020). One row a group, in SQL: at least GROUP_MIN
    // untyped, unmerged things with one label_key, newest first, bounded (the index group_hint_key serves it).
    // Held keys go in SQL before the limit, so the newest 50 are 50 real candidates, not groups already held.
    const heldKeys = (
      await tx.query<{ label: string }>("select label from brain_type where brain_id = $1", [
        brainId,
      ])
    )
      .map((r) => keyOfLabel(r.label))
      .filter((k) => k !== "");
    const groups = await tx.query<{
      label_key: string;
      label: string;
      plural: string | null;
      kind: string;
      section_code: string;
      things: string[];
      n: number;
    }>(
      `select h.label_key,
              (array_agg(h.label order by h.created_at desc, h.thing_id))[1] as label,
              (array_agg(h.plural order by h.created_at desc, h.thing_id))[1] as plural,
              mode() within group (order by t.kind) as kind,
              mode() within group (order by t.section_code) as section_code,
              (array_agg(h.thing_id::text order by h.created_at desc, h.thing_id))[1:$3] as things,
              count(*)::int as n
         from group_hint h
         join thing t on t.brain_id = h.brain_id and t.id = h.thing_id
        where h.brain_id = $1 and t.type_key is null and t.merged_into is null
          and replace(h.label_key, '-', '_') <> all($4::text[])
          and not exists (select 1 from thing_type tt where tt.key = replace(h.label_key, '-', '_'))
        group by h.label_key
       having count(*) >= $2
        order by max(h.created_at) desc, h.label_key
        limit 50`,
      [brainId, GROUP_MIN, EXAMPLES_MAX, heldKeys],
    );
    const heldLabels = new Set(heldKeys);
    const made: Proposed[] = [];
    for (const group of groups) {
      // The table keeps the key with dashes; the types and keyOfLabel use "_".
      const key = typeKeyOfHint(group.label_key);
      if (heldLabels.has(key)) continue;
      const label = group.label.trim();
      const plural = group.plural?.trim() || label;
      const area = group.section_code;
      const base = group.kind;
      const examples = group.things;
      const ownKey = newKey();
      const inserted = await tx.query<{ key: string }>(
        `insert into brain_type (brain_id, key, label, plural, area, base, state, proposed_by, examples)
         values ($1, $2, $3, $4, $5, $6, 'proposed', $7, $8::uuid[])
         on conflict (brain_id, key) do nothing returning key`,
        [brainId, ownKey, label, plural, area, base, by.worker, examples],
      );
      if (inserted.length === 0) continue;
      heldLabels.add(key);
      await tx.query(
        `insert into queue_item (brain_id, kind, title, payload, task_id, worker)
         values ($1, 'proposal', $2, $3::jsonb, $4, $5)`,
        [brainId, PROPOSAL_TITLE, JSON.stringify({ brain_type_key: ownKey }), by.taskId, by.worker],
      );
      made.push({ key: ownKey, label, things: group.n });
    }
    return made;
  });
}
