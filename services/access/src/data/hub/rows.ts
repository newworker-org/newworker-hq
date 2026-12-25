// Rows that more than one page reads, turned into the contract's shapes.

import type { HubTask } from "@hq/contracts";
import type { Names } from "./people.js";

/** A file with the person who sent it. One that a rule or an agent of ours made has none. */
export const fileOut = <T extends { by: string | null }>(file: T, who: Names) => ({
  ...file,
  by: who.by(file.by),
});

export type TaskRow = Omit<HubTask, "owner" | "done_by"> & {
  their_person: string | null;
  our_person: string | null;
  done_by: string | null;
};

export const tasksOut = (rows: TaskRow[], who: Names): HubTask[] =>
  rows.flatMap(({ their_person, our_person, done_by, ...t }) => {
    const owner = who.of(their_person, our_person);
    return owner ? [{ ...t, owner, done_by: who.by(done_by) }] : [];
  });
