// The switch that holds level 3 text back from models (events.md, "Hold back level 3").
// brain.hold_level3 is written here and nowhere else.

import { askedAsOf } from "./ask.js";
import { writeAudit } from "./audit.js";
import { inBrain, type Tx } from "./tx.js";

/** Who may change the switch: level 4 and up. */
export const mayHold = (level: number): boolean => level >= 4;

export type HoldResult = { hold_level3: boolean } | { refused: "not_allowed" };

/**
 * Sets the Brain's switch and writes one audit line `brain.hold_level3` with `{ on }` only, in one
 * piece of work. Setting what is already set writes the line again and answers the same.
 */
export async function setHoldLevel3(
  tx: Tx,
  brainId: string,
  personId: string,
  on: boolean,
): Promise<HoldResult> {
  return inBrain(tx, brainId, async () => {
    const view = await askedAsOf(tx, brainId);
    if (!mayHold(view.level)) return { refused: "not_allowed" as const };
    await tx.query("update brain set hold_level3 = $2 where id = $1", [brainId, on]);
    await writeAudit(tx, personId, "brain.hold_level3", `brain:${brainId}`, { on });
    return { hold_level3: on };
  });
}
