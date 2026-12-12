// A Brain's own sections (0039; api.md, "A Brain's sections"). The letters belong to the kind of Brain and never
// change. A Brain keeps only what differs from its kind, in brain_section: a name, a colour, a definition. A null
// there is "as the kind says". Going back to the kind's default deletes the row.
//
// brain.sections_version counts changes to what the Reader reads, the definitions. A change of name or colour moves
// nothing and leaves it as it is. Written here and by a re-sort's apply and undo (data/resection.ts, plan 6 S3.2),
// through writeDefinitions and raiseSectionsVersion.

import type { BrainSectionLine } from "@hq/contracts";
import { writeAudit } from "./audit.js";
import { writeHistory } from "./history.js";
import { inBrain, type Tx } from "./tx.js";

type Row = {
  code: string;
  us_only: boolean;
  pos: number;
  k_name: string;
  k_color: BrainSectionLine["color"];
  k_definition: string | null;
  b_name: string | null;
  b_color: BrainSectionLine["color"] | null;
  b_definition: string | null;
};

const LINES = `
  select s.code, s.us_only, s.pos, s.name as k_name, s.color as k_color, s.definition as k_definition,
         bs.name as b_name, bs.color as b_color, bs.definition as b_definition
    from brain b
    join section s on s.brain_kind = b.kind
    left join brain_section bs on bs.brain_id = b.id and bs.code = s.code
   where b.id = $1`;

type Changed = NonNullable<BrainSectionLine["changed"]>;

/** The Geçmiş acts of a re-sort's apply and undo (data/resection.ts): one line names every letter in `detail.codes`. */
export const RESECTION_APPLY_ACT = "resection_apply";
export const RESECTION_UNDO_ACT = "resection_undo";

/**
 * Contract list 7, line 15. When each section of the Brain last changed and who changed it: the newest Geçmiş line
 * (history_line, 0057) of an edit or a reset of that letter, as setBrainSection and resetBrainSection write it (kind
 * "setting", source "brain_section", target the letter), or of a re-sort's apply or undo that changed it (its
 * `detail.codes`). Sealed: the caller has named the Brain. `code` narrows to one
 * letter. A letter never changed since Geçmiş began has none.
 */
async function changesOf(
  tx: Tx,
  brainId: string,
  code: string | null,
): Promise<Map<string, Changed>> {
  const rows = await tx.query<{
    code: string;
    at: string;
    by_id: string | null;
    by_name: string | null;
  }>(
    `select distinct on (l.code) l.code, to_json(h.at)#>>'{}' as at,
            h.person_id::text as by_id, p.name as by_name
       from history_line h
       cross join lateral jsonb_array_elements_text(
         case when h.act in ($3::text, $4::text) and jsonb_typeof(h.detail -> 'codes') = 'array'
              then h.detail -> 'codes' else jsonb_build_array(h.target) end) as l (code)
       left join person p on p.id = h.person_id
      where h.brain_id = $1 and h.source = 'brain_section' and h.kind = 'setting'
        and ($2::text is null or l.code = $2::text)
      order by l.code, h.at desc, h.id desc`,
    [brainId, code, RESECTION_APPLY_ACT, RESECTION_UNDO_ACT],
  );
  return new Map(
    rows.map((r) => [
      r.code,
      { at: r.at, by: r.by_id === null ? null : { id: r.by_id, name: r.by_name ?? "" } },
    ]),
  );
}

function line(r: Row, changed: Map<string, Changed> = new Map()): BrainSectionLine {
  return {
    code: r.code,
    us_only: r.us_only,
    pos: r.pos,
    name: r.b_name ?? r.k_name,
    color: r.b_color ?? r.k_color,
    definition: r.b_definition ?? r.k_definition,
    default: { name: r.k_name, color: r.k_color, definition: r.k_definition },
    own: {
      name: r.b_name !== null && r.b_name !== r.k_name,
      color: r.b_color !== null && r.b_color !== r.k_color,
      definition: r.b_definition !== null && r.b_definition !== r.k_definition,
    },
    changed: changed.get(r.code) ?? null,
  };
}

export type SectionsView = { sections_version: number; sections: BrainSectionLine[] };
export type SectionView = { sections_version: number; section: BrainSectionLine };
export type SectionChange = {
  name?: string | null;
  color?: string | null;
  definition?: string | null;
};

async function version(tx: Tx, brainId: string): Promise<number> {
  const rows = await tx.query<{ v: number }>(
    "select sections_version as v from brain where id = $1",
    [brainId],
  );
  return rows[0]?.v ?? 1;
}

/** Every section of the Brain's kind, in screen order, with the Brain's own values laid over the kind's. */
export async function brainSections(tx: Tx, brainId: string): Promise<SectionsView> {
  return inBrain(tx, brainId, async () => {
    const rows = await tx.query<Row>(`${LINES} order by s.pos, s.code`, [brainId]);
    const changed = await changesOf(tx, brainId, null);
    return {
      sections_version: await version(tx, brainId),
      sections: rows.map((r) => line(r, changed)),
    };
  });
}

/**
 * Two edits of one Brain's sections at once: the second waits here until the first commits, then reads what the
 * first wrote. Without it, both read the same "before", and one edit or one raise of sections_version is lost.
 */
export async function lockBrain(tx: Tx, brainId: string): Promise<void> {
  await tx.query("select 1 from brain where id = $1 for update", [brainId]);
}

async function oneLine(tx: Tx, brainId: string, code: string): Promise<Row | undefined> {
  return (await tx.query<Row>(`${LINES} and s.code = $2`, [brainId, code]))[0];
}

/**
 * Writes the Brain's own name, colour or definition of one section, and one audit line `brain.section` with the
 * letter and which fields were sent. A null takes that field back to the kind's. A definition that changes raises
 * sections_version. "not_found": the kind has no such section.
 */
export async function setBrainSection(
  tx: Tx,
  brainId: string,
  code: string,
  change: SectionChange,
  personId: string,
): Promise<SectionView | "not_found"> {
  return inBrain(tx, brainId, async () => {
    await lockBrain(tx, brainId);
    const before = await oneLine(tx, brainId, code);
    if (!before) return "not_found" as const;
    const has = (k: keyof SectionChange) => Object.hasOwn(change, k);
    // The fields not sent keep what the row has. A value equal to the kind's is stored as null: nothing differs.
    const keep = (k: "name" | "color" | "definition", kind: string | null, own: string | null) => {
      const v = has(k) ? (change[k] ?? null) : own;
      return v === kind ? null : v;
    };
    const name = keep("name", before.k_name, before.b_name);
    const color = keep("color", before.k_color, before.b_color);
    const definition = keep("definition", before.k_definition, before.b_definition);
    if (name === null && color === null && definition === null) {
      await tx.query("delete from brain_section where brain_id = $1 and code = $2", [
        brainId,
        code,
      ]);
    } else {
      await tx.query(
        `insert into brain_section (brain_id, code, name, color, definition, updated_by, updated_at)
         values ($1, $2, $3, $4, $5, $6, now())
         on conflict (brain_id, code) do update
           set name = excluded.name, color = excluded.color, definition = excluded.definition,
               updated_by = excluded.updated_by, updated_at = excluded.updated_at`,
        [brainId, code, name, color, definition, personId],
      );
    }
    const defChanged =
      (before.b_definition ?? before.k_definition) !== (definition ?? before.k_definition);
    if (defChanged) {
      await tx.query("update brain set sections_version = sections_version + 1 where id = $1", [
        brainId,
      ]);
    }
    await writeAudit(tx, personId, "brain.section", `brain:${brainId}`, {
      code,
      name: has("name"),
      color: has("color"),
      definition: has("definition"),
    });
    await writeHistory(tx, {
      brainId,
      kind: "setting",
      act: "section",
      personId,
      target: code,
      source: "brain_section",
      detail: {
        code,
        before: { name: before.b_name, color: before.b_color, definition: before.b_definition },
        after: { name, color, definition },
      },
    });
    const after = await oneLine(tx, brainId, code);
    return {
      sections_version: await version(tx, brainId),
      section: line(after as Row, await changesOf(tx, brainId, code)),
    };
  });
}

/**
 * Takes one section's name and colour back to the kind's, and one audit line `brain.section_reset`. A definition is
 * left as it is: since S3.3 only a re-sort's apply and undo write a live definition (data/resection.ts). The Brain's row
 * goes when nothing differs from the kind's any more. "not_found": no such section.
 */
export async function resetBrainSection(
  tx: Tx,
  brainId: string,
  code: string,
  personId: string,
): Promise<SectionView | "not_found"> {
  return inBrain(tx, brainId, async () => {
    await lockBrain(tx, brainId);
    const before = await oneLine(tx, brainId, code);
    if (!before) return "not_found" as const;
    const keepsDefinition =
      before.b_definition !== null && before.b_definition !== before.k_definition;
    if (keepsDefinition) {
      await tx.query(
        "update brain_section set name = null, color = null, updated_by = $3, updated_at = now() where brain_id = $1 and code = $2",
        [brainId, code, personId],
      );
    } else {
      await tx.query("delete from brain_section where brain_id = $1 and code = $2", [
        brainId,
        code,
      ]);
    }
    await writeAudit(tx, personId, "brain.section_reset", `brain:${brainId}`, { code });
    await writeHistory(tx, {
      brainId,
      kind: "setting",
      act: "section_reset",
      personId,
      target: code,
      source: "brain_section",
      detail: {
        code,
        before: { name: before.b_name, color: before.b_color, definition: before.b_definition },
        after: {
          name: null,
          color: null,
          definition: keepsDefinition ? before.b_definition : null,
        },
      },
    });
    const after = await oneLine(tx, brainId, code);
    return {
      sections_version: await version(tx, brainId),
      section: line(after as Row, await changesOf(tx, brainId, code)),
    };
  });
}

/**
 * A re-sort's apply and undo (plan 6, S3.2; data/resection.ts): writes the Brain's own definition of each section
 * named (null: back to the kind's), keeping the section's own name and colour, and deletes a row left with nothing of
 * its own. Answers each section's own definition before (null: the kind's). It writes no Geçmiş line and does not
 * raise sections_version: the caller does both, once for the whole act. The caller holds the Brain (lockBrain) and
 * names letters of the Brain's kind.
 */
export async function writeDefinitions(
  tx: Tx,
  brainId: string,
  definitions: Record<string, string | null>,
  personId: string,
): Promise<Record<string, string | null>> {
  return inBrain(tx, brainId, async () => {
    const before: Record<string, string | null> = {};
    for (const [code, text] of Object.entries(definitions)) {
      const row = await oneLine(tx, brainId, code);
      if (!row) throw new Error("a re-sort names a section the Brain's kind does not have");
      before[code] = row.b_definition;
      // A definition equal to the kind's is stored as null: nothing differs.
      const definition = text === null || text === row.k_definition ? null : text;
      if (row.b_name === null && row.b_color === null && definition === null) {
        await tx.query("delete from brain_section where brain_id = $1 and code = $2", [
          brainId,
          code,
        ]);
      } else {
        await tx.query(
          `insert into brain_section (brain_id, code, name, color, definition, updated_by, updated_at)
           values ($1, $2, $3, $4, $5, $6, now())
           on conflict (brain_id, code) do update
             set definition = excluded.definition, updated_by = excluded.updated_by, updated_at = excluded.updated_at`,
          [brainId, code, row.b_name, row.b_color, definition, personId],
        );
      }
    }
    return before;
  });
}

/** Raises the Brain's sections_version by one and answers the new number. The caller holds the Brain (lockBrain). */
export async function raiseSectionsVersion(tx: Tx, brainId: string): Promise<number> {
  const rows = await tx.query<{ v: number }>(
    "update brain set sections_version = sections_version + 1 where id = $1 returning sections_version as v",
    [brainId],
  );
  const v = rows[0]?.v;
  if (v === undefined) throw new Error("there is no such Brain");
  return v;
}
