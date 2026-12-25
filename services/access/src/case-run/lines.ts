// How a writer hands in: its lines, a few at a time (docs/contracts/customer-files.md, "The reading"). Pure.
//
// Each line is held against the rules alone, at once, so one that can't stand doesn't take the others with it.

import { z } from "zod";
import { type ReadingFile, readingFile, type VersionFile } from "../customer/forms.js";
import { type Carrier, readingFaults } from "../customer/reading.js";
import {
  type Author,
  answered,
  bare,
  done,
  type Handed,
  handIn,
  type Known,
  unreadable,
  type Work,
  why,
  workOf,
} from "./work.js";

export type LinesJob = Author & {
  version: VersionFile;
  /** Every claim of the case. */
  claims: readonly Carrier[];
};
type Line = ReadingFile["lines"][number];

const line = readingFile.shape.lines.element;
const whole = z.strictObject({ lines: z.array(line).optional(), done });
const piece = z.strictObject({
  lines: z.array(z.unknown()).default([]),
  done: z.boolean().default(false),
});

const DESCRIPTION = `Hands in your lines, a few at a time or all at once. What is taken is safe.
- "about" is what the line is about. The same "about" again takes the place of the first.
- "claims" are numbers of your list, "profile" are keys of the profile's lines.
- A line that is refused twice is left out.
- With "done": true your work is finished, and nothing can be added.`;

export function linesWork(job: LinesJob): Work {
  const fileOf = (lines: Line[], talk: Known): ReadingFile => ({
    ...{ format: "reading/1", case: job.case, by: job.by, work: workOf(talk, job.clock), lines },
  });
  const drafted = (took: readonly unknown[]) =>
    new Map((took as { lines: Line[] }[]).flatMap((p) => p.lines.map((l) => [l.about, l])));

  async function take(input: unknown, talk: Known): Promise<Handed> {
    const read = piece.safeParse(bare(input));
    if (!read.success) return unreadable(read.error);
    const lines: Line[] = [];
    const refused: string[] = [];
    const faults: string[] = [];
    for (const [i, raw] of read.data.lines.entries()) {
      const about = (raw as { about?: unknown } | null)?.about;
      const name = typeof about === "string" ? about : `number ${i + 1}`;
      const before = talk.refused.filter((r) => r === `line ${name}`).length;
      if (before >= 2) {
        faults.push(`- ${name}: it was refused twice, so it stays out`);
        continue;
      }
      const l = line.safeParse(raw);
      const found = l.success
        ? readingFaults(fileOf([l.data], talk), job.version, job.claims).map((f) =>
            f.replace(`${name}: `, ""),
          )
        : [why(l.error)];
      if (found.length > 0 || !l.success) {
        refused.push(`line ${name}`);
        faults.push(
          `- ${name}: ${found.join("; ")}${before === 1 ? ". Refused twice, so it is left out" : ""}`,
        );
      } else lines.push(l.data);
    }
    const all = drafted([...talk.took, { lines }]);
    let file: Handed["file"];
    // A file may give the writer nothing to say. Said once more, that is taken.
    if (read.data.done && all.size === 0 && !talk.refused.includes("done")) {
      refused.push("done");
      faults.push('- Not finished: no line is taken yet. Hand one in, or say "done" once more');
    } else if (read.data.done) file = all.size === 0 ? null : fileOf([...all.values()], talk);
    return {
      said: {
        text: answered(
          lines.map((l) => l.about),
          faults,
        ),
        ...(lines.length > 0 ? { took: { lines } } : {}),
        ...(refused.length > 0 ? { refused } : {}),
      },
      ...(file === undefined ? {} : { file }),
    };
  }

  return {
    tool: handIn(DESCRIPTION, whole),
    take,
    still(talk) {
      const have = [...drafted(talk.took).keys()];
      return have.length > 0 ? `Lines so far: ${have.join(", ")}.` : "No line is taken yet.";
    },
  };
}
