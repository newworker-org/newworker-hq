// What the planted-facts command reads (task P1). Read only. It reads passage, record, claim, thing
// and run_step, never the exam's tables. Every function names its Brain (inBrain), runs in one
// transaction as hq_app, and takes parameters only. Separate from createData, like exam-samples.ts.

import type { Candidate } from "../plant/make.js";
import type { ClaimRow, StepRow } from "../plant/score.js";
import type { DbPool } from "../platform/types.js";
import { inBrain, work } from "./tx.js";

export type PlantClaim = ClaimRow & { record_id: string };
export type PlantStep = StepRow & { record: string };

export function createPlantData(pool: DbPool) {
  return {
    /** Passages of 300 letters or more, with the record each one is in. */
    candidates: (brainId: string, minChars: number) =>
      work(pool, (tx) =>
        inBrain(tx, brainId, () =>
          tx.query<Candidate>(
            `select id::text as passage, record_id::text as record, body from passage
              where brain_id = $1 and char_length(body) >= $2 order by id`,
            [brainId, minChars],
          ),
        ),
      ),

    /** The record each planted file became, by the file's name. */
    recordsOfFiles: (brainId: string, files: string[]) =>
      work(pool, (tx) =>
        inBrain(tx, brainId, () =>
          tx.query<{ id: string; file: string }>(
            `select id::text, meta->>'file_name' as file from record
              where brain_id = $1 and meta->>'file_name' = any($2::text[])`,
            [brainId, files],
          ),
        ),
      ),

    /** The Reader's facts of these records, with the thing each is about. */
    claimsOf: (brainId: string, recordIds: string[]) =>
      work(pool, (tx) =>
        inBrain(tx, brainId, () =>
          tx.query<PlantClaim>(
            `select c.id::text, c.record_id::text, c.state, c.trust, c.check_verdict, c.quote, c.body,
                    t.name as thing, c.retired_reason
               from claim c left join thing t on t.brain_id = c.brain_id and t.id = c.about_id
              where c.brain_id = $1 and c.record_id = any($2::uuid[]) and c.origin = 'worker'
                and c.worker = 'reader' and c.kind = 'fact'`,
            [brainId, recordIds],
          ),
        ),
      ),

    /** The steps where a Reader test refused a fact of these records, with the reason in the text. */
    refusedSteps: (brainId: string, recordIds: string[]) =>
      work(pool, (tx) =>
        inBrain(tx, brainId, () =>
          tx.query<PlantStep>(
            `select split_part(target, ' ', 1) as record, error from run_step
              where brain_id = $1 and worker = 'reader' and verb = 'skipped'
                and split_part(target, ' ', 1) = any($2::text[])`,
            [brainId, recordIds.map((id) => `record:${id}`)],
          ),
        ),
      ),
  };
}
export type PlantData = ReturnType<typeof createPlantData>;
