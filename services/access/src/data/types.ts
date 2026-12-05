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

/** The most often seen value, the first one seen on a tie. */
function modal(values: string[]): string {
  const n = new Map<string, number>();
  for (const v of values) n.set(v, (n.get(v) ?? 0) + 1);
  let best = values[0] ?? "";
  for (const [v, c] of n) if (c > (n.get(best) ?? 0)) best = v;
  return best;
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

/** Things with no type that the Reader gave the same new group name, at least this many, make a proposal. */
export const GROUP_MIN = 3;
export const EXAMPLES_MAX = 3;

export type Proposed = { key: string; label: string; things: number };

/**
 * The proposal of new groups (task B5). The Reader writes a "group_hint" step ({ thing_id, label, plural })
 * for a thing it found no type for and could name a kind for. When at least GROUP_MIN things of this Brain
 * that still have no type (and are not merged away) carry the same name, this writes one `brain_type` row in
 * `proposed`, with up to three of them as examples, and one `queue_item` of kind `proposal`. The area and the
 * kind are the commonest ones of those things. A key that this Brain, its pack or core already holds, in any
 * state, and a key with an open proposal are left alone, so one label is never proposed twice and a group a
 * person turned down is never proposed again. Code decides; the model only named the group.
 */
export async function proposeGroups(
  tx: Tx,
  brainId: string,
  by: { taskId: string; worker: string },
): Promise<Proposed[]> {
  return inBrain(tx, brainId, async () => {
    const hints = await tx.query<{
      thing_id: string;
      label: string;
      plural: string | null;
      kind: string;
      section_code: string;
    }>(
      `select distinct on (t.id) t.id::text as thing_id, r.message->>'label' as label,
              r.message->>'plural' as plural, t.kind, t.section_code
         from run_step r join thing t on t.id::text = r.message->>'thing_id'
        where r.brain_id = $1 and r.worker = 'reader' and r.verb = 'group_hint'
          and t.brain_id = $1 and t.type_key is null and t.merged_into is null
        order by t.id, r.seq desc`,
      [brainId],
    );
    const groups = new Map<string, typeof hints>();
    for (const h of hints) {
      const key = keyOfLabel(h.label ?? "");
      if (key === "") continue;
      groups.set(key, [...(groups.get(key) ?? []), h]);
    }
    const made: Proposed[] = [];
    for (const [key, members] of groups) {
      if (members.length < GROUP_MIN) continue;
      const taken = await tx.query(
        `select 1 from brain_type where brain_id = $1 and key = $2
         union all
         select 1 from thing_type t where t.key = $2
            and (t.pack = 'core' or t.pack = (select b.pack from brain b where b.id = $1))
         union all
         select 1 from queue_item q where q.brain_id = $1 and q.kind = 'proposal' and q.state = 'open'
            and q.payload->>'key' = $2`,
        [brainId, key],
      );
      if (taken.length > 0) continue;
      const first = members[0];
      const label = first?.label?.trim() ?? "";
      const plural = first?.plural?.trim() || label;
      const area = modal(members.map((m) => m.section_code));
      const base = modal(members.map((m) => m.kind));
      const examples = members.slice(0, EXAMPLES_MAX).map((m) => m.thing_id);
      const inserted = await tx.query<{ key: string }>(
        `insert into brain_type (brain_id, key, label, plural, area, base, state, proposed_by, examples)
         values ($1, $2, $3, $4, $5, $6, 'proposed', $7, $8::uuid[])
         on conflict (brain_id, key) do nothing returning key`,
        [brainId, key, label, plural, area, base, by.worker, examples],
      );
      if (inserted.length === 0) continue;
      await tx.query(
        `insert into queue_item (brain_id, kind, title, payload, task_id, worker)
         values ($1, 'proposal', $2, $3::jsonb, $4, $5)`,
        [
          brainId,
          `New group: ${label}`,
          JSON.stringify({ key, label, plural, area, base, examples, things: members.length }),
          by.taskId,
          by.worker,
        ],
      );
      made.push({ key, label, things: members.length });
    }
    return made;
  });
}
