// What the free reading check (measure/reading-check.ts, task C1) reads: the records of a Brain
// and the stored passages of each, in their own file. Same rules as the other data files: the
// Brain is named, one transaction as hq_app, parameters only. It reads no fact and no answer.

import type { DbPool } from "../platform/types.js";
import { inBrain, work } from "./tx.js";

export type RecordRow = {
  id: string;
  title: string;
  file: string | null;
  mime: string | null;
};

export function createReadingCheckData(pool: DbPool) {
  return {
    records: (brainId: string) =>
      work(pool, (tx) =>
        inBrain(tx, brainId, () =>
          tx.query<RecordRow>(
            `select r.id::text, r.title, r.meta->>'file_name' as file, r.mime
               from record r where r.brain_id = $1 order by r.title, r.id`,
            [brainId],
          ),
        ),
      ),

    passagesOf: (brainId: string, recordId: string) =>
      work(pool, (tx) =>
        inBrain(tx, brainId, () =>
          tx.query<{ start: number | null; end: number | null; body: string }>(
            `select p.start_char as start, p.end_char as "end", p.body
               from passage p where p.brain_id = $1 and p.record_id = $2
              order by p.start_char nulls last, p.id`,
            [brainId, recordId],
          ),
        ),
      ),
  };
}
