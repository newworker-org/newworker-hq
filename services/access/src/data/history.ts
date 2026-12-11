// Geçmiş: one line for every act (migration 0057; plan 4, task G.1).
//
// The database writes the line for every act whose own row says who did it: a step (run_step), a person's decision
// (queue_item), a change applied or undone (change_set), an act on a fact and its undo (claim_act, claim_act_undo), a
// danger act and a limit lifted. This module writes the lines of the acts whose rows do not say who: a Brain's life
// move and a section changed or put back. A writer built later that has no trigger calls writeHistory too.
//
// A line is written in the same piece of work as its act, so an act that is rolled back leaves no line.

import type { HistoryKind, HistorySource } from "@hq/contracts";
import { inBrain, type Tx } from "./tx.js";

export type HistoryWrite = {
  /** Empty: a house line. */
  brainId: string | null;
  kind: HistoryKind;
  /** A fixed word: the act, such as "pause" or "set". At most 60 letters. */
  act: string;
  personId?: string | null;
  worker?: string | null;
  /** On what, in plain words. Cut at 500 letters. */
  target?: string | null;
  source: HistorySource;
  sourceId?: string | null;
  /** Before and after, ids and short values. */
  detail?: Record<string, unknown>;
};

/** Adds one line. A Brain's line is added in that Brain; a house line in none. */
export async function writeHistory(tx: Tx, line: HistoryWrite): Promise<void> {
  const insert = () =>
    tx.query(
      `insert into history_line (brain_id, kind, act, person_id, worker, target, source, source_id, detail)
       values ($1, $2, left($3, 60), $4, $5, left($6, 500), $7, $8, $9)`,
      [
        line.brainId,
        line.kind,
        line.act,
        line.personId ?? null,
        line.worker ?? null,
        line.target ?? null,
        line.source,
        line.sourceId ?? null,
        JSON.stringify(line.detail ?? {}),
      ],
    );
  if (line.brainId === null) await insert();
  else await inBrain(tx, line.brainId, insert);
}
