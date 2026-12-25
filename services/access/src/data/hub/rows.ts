// Rows that more than one page reads, turned into the contract's shapes.

import type { HubFile, HubTask } from "@hq/contracts";
import type { Names } from "./people.js";

export type FileRow = Omit<HubFile, "by"> & { by: string | null };

/** The file of a row "f" as a part of an answer, or null. */
export const FILE = `case when f.id is not null then json_build_object('id', f.id, 'no', f.no, 'name', f.name,
                'type', f.type, 'bytes', f.bytes, 'at', f.at, 'by', f.who) end`;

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
