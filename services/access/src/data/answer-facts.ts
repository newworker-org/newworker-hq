// The facts read from the passages an answer was given (task A6). They are never sent to the model.
// After a Known sentence is cut from a passage, the Answerer looks here for the fact whose own quote
// holds the same words, to name it in `answer_fact` (use "used") and to take its date.
// Inside the asker's view because the passage is: a passage is shown only when every fact of its
// record is at the asker's level or below and in one of the asker's areas (./passages.ts).

import { inBrain, type Tx } from "./tx.js";

export type PassageFact = {
  id: string;
  passageId: string;
  quote: string | null;
  trueFrom: string | null;
  /** The day the Brain learned it. */
  learned: string;
};

/** The live, checked facts read from these passages, by id. */
export async function factsOfPassages(
  tx: Tx,
  brainId: string,
  passageIds: string[],
  /** Contract line F5.7: a share link's guest asked. Only the facts that link's guest reads (share_claims_of, 0083). */
  link: string | null = null,
): Promise<PassageFact[]> {
  if (passageIds.length === 0) return [];
  return inBrain(tx, brainId, async () => {
    const rows = await tx.query<{
      id: string;
      passage_id: string;
      quote: string | null;
      true_from: string | null;
      learned: string;
    }>(
      `select c.id::text, c.passage_id::text, c.quote, c.true_from::text,
              (c.created_at at time zone 'UTC')::date::text as learned
         from claim c
        where c.brain_id = $1 and c.passage_id = any($2::uuid[])
          and c.state = 'live' and c.trust in ('checked', 'confirmed')
          and c.kind not in ('gap', 'guess', 'idea')
          and ($3::uuid is null or c.id in (select public.share_claims_of($3::uuid)))
        order by c.id`,
      [brainId, passageIds, link],
    );
    return rows.map((r) => ({
      id: r.id,
      passageId: r.passage_id,
      quote: r.quote,
      trueFrom: r.true_from,
      learned: r.learned,
    }));
  });
}

/** The notes a task wrote (verb, target, state, error): what an answer refused, counted by reason. */
export async function notesOfTask(
  tx: Tx,
  taskId: string,
): Promise<
  { verb: string; target: string | null; state: string; error: string | null; message: unknown }[]
> {
  return tx.query(
    `select verb, target, state, error, message from run_step
      where task_id = $1 and kind = 'note' order by n`,
    [taskId],
  );
}
