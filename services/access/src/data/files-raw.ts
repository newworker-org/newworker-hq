// D-F2: the kept file behind GET files/:id/raw. One read, at the asker's level, in the Brain's own transaction.

import type { AskerView } from "./answer.js";
import { askedAsOf } from "./ask.js";
import { inBrain, type Tx } from "./tx.js";

/** What the route needs to serve a file: where it is kept, what it is, how long, and what it is called. */
export type RawFile = {
  storage_key: string;
  mime: string | null;
  bytes: number | null;
  title: string;
};

/**
 * The file the asker may open, or null (no such file, removed, not a file of origin upload, import or share_link,
 * above the asker's level, or no stored copy). `view` is null for one of us, a customer's view otherwise.
 */
export async function rawFile(
  tx: Tx,
  slug: string,
  id: string,
  view: AskerView | null,
): Promise<RawFile | null> {
  const brains = await tx.query<{ id: string }>("select id::text from brain where slug = $1", [
    slug,
  ]);
  const brain = brains[0];
  if (brain === undefined) return null;
  return inBrain(tx, brain.id, async () => {
    const v = view ?? (await askedAsOf(tx, brain.id));
    const rows = await tx.query<{
      storage_key: string | null;
      mime: string | null;
      bytes: string | null;
      title: string;
    }>(
      `select storage_key, mime, bytes::text, title
         from record
        where brain_id = $1 and id = $2 and removed_at is null
          and origin in ('upload', 'import', 'share_link') and sensitivity <= $3`,
      [brain.id, id, v.level],
    );
    const r = rows[0];
    if (r === undefined || r.storage_key === null) return null;
    return {
      storage_key: r.storage_key,
      mime: r.mime,
      bytes: r.bytes === null ? null : Number(r.bytes),
      title: r.title,
    };
  });
}
