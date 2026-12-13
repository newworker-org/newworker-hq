// The reads of the Brain line counters (eval/brain-line). Read only, one Brain at a time, through the seal like the
// rest of the data module. They return rows; the counters count them and never print them.

import type { DbPool } from "../platform/types.js";
import { inBrain, work } from "./tx.js";

export type LineThing = {
  id: string;
  name: string;
  aliases: string[];
  kind: string;
  merged_into: string | null;
  /** Claims that name the thing, as the thing or as the other end of a relation. */
  claims: number;
};

export type WrittenLink = {
  record: string;
  a: string;
  b: string;
  rel: string;
  quote: string;
};

export type RecordPassage = { record: string; body: string };

export function createBrainLineData(pool: DbPool) {
  return {
    things: (brainId: string) =>
      work(pool, (tx) =>
        inBrain(tx, brainId, () =>
          tx.query<LineThing>(
            `select t.id::text as id, t.name, t.aliases, t.kind, t.merged_into::text as merged_into,
                    (select count(*)::int from claim c where c.brain_id = t.brain_id
                        and (c.about_id = t.id or c.to_id = t.id)) as claims
               from thing t where t.brain_id = $1`,
            [brainId],
          ),
        ),
      ),
    /** The relation claims the link step (worker `linker`) wrote. */
    writtenLinks: (brainId: string) =>
      work(pool, (tx) =>
        inBrain(tx, brainId, () =>
          tx.query<WrittenLink>(
            `select c.record_id::text as record, x.name as a, y.name as b, c.relation as rel,
                    coalesce(c.quote, '') as quote
               from claim c join thing x on x.id = c.about_id join thing y on y.id = c.to_id
              where c.brain_id = $1 and c.kind = 'relation' and c.worker = 'linker'`,
            [brainId],
          ),
        ),
      ),
    /** One passage of each record: its longest. The counters use it to know which file a record is. */
    longestPassages: (brainId: string) =>
      work(pool, (tx) =>
        inBrain(tx, brainId, () =>
          tx.query<RecordPassage>(
            `select distinct on (record_id) record_id::text as record, body from passage
              where brain_id = $1 order by record_id, length(body) desc`,
            [brainId],
          ),
        ),
      ),
  };
}

export type BrainLineData = ReturnType<typeof createBrainLineData>;
