// GET files/:id/view (Dosyalar, D-F3): which stored view a file has. The record service writes the view to R2 when it
// reads a Word, Excel, CSV or PowerPoint file and keeps its key in record.meta.view_key (data.md, "Keys in record.meta").

import type { AskerView } from "./answer.js";
import { askedAsOf } from "./ask.js";
import { inBrain, type Tx } from "./tx.js";

/**
 * The key of the view of a file the asker may see. Null: no such file (another Brain, removed, not a file, above the
 * asker's level), as GET records/:id answers. "no_view": the file has no view_key.
 */
export async function fileViewKey(
  tx: Tx,
  slug: string,
  id: string,
  view: AskerView | null,
): Promise<{ brainId: string; key: string } | "no_view" | null> {
  const brains = await tx.query<{ id: string }>("select id::text from brain where slug = $1", [
    slug,
  ]);
  const brain = brains[0];
  if (brain === undefined) return null;
  return inBrain(tx, brain.id, async () => {
    const v = view ?? (await askedAsOf(tx, brain.id));
    const rows = await tx.query<{ key: string | null }>(
      `select meta->>'view_key' as key
         from record
        where brain_id = $1 and id = $2 and removed_at is null and sensitivity <= $3
          and origin in ('upload', 'import', 'share_link')`,
      [brain.id, id, v.level],
    );
    const row = rows[0];
    if (row === undefined) return null;
    return row.key === null ? "no_view" : { brainId: brain.id, key: row.key };
  });
}
