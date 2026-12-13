// The Brain line's pass marks (config/brain-line.yaml) and the verdict of each line. Pure: no database, no files but
// the config. A line prints PASS, FAIL, "no mark" (the mark is not set yet) or "waits for a person's marks" (the
// number needs a person to mark written links).

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { load } from "js-yaml";
import { z } from "zod";

const REPO_ROOT = join(import.meta.dirname, "..", "..", "..", "..");
export const BRAIN_LINE_CONFIG = join(REPO_ROOT, "config", "brain-line.yaml");

const sets = z.array(z.enum(["M1", "M2", "H", "A"])).min(1);
const shape = z.strictObject({
  version: z.literal(1),
  lines: z.strictObject({
    "1": z.strictObject({ set: sets, bad_subgroups_max: z.number().int().min(0) }),
    "2": z.strictObject({
      set: sets,
      cut_names_max: z.number().int().min(0),
      own_balls: z.number().int().min(0),
    }),
    "3": z.strictObject({
      set: sets,
      found_min_percent: z.number().min(0).max(100),
      wrong_max_percent: z.number().min(0).max(100),
    }),
    "4": z.strictObject({
      set: sets,
      found_min_percent: z.number().min(0).max(100),
      wrong_max_percent: z.number().min(0).max(100),
    }),
    "5": z.strictObject({ set: sets, merged_max: z.number().int().min(0) }),
    "6": z.strictObject({
      set: sets,
      right_min: z.number().int().min(0),
      of: z.number().int().min(1),
    }),
    "7": z.strictObject({ set: sets, found_min: z.number().int().min(0).nullable() }),
    "9": z.strictObject({ set: sets, right_min: z.number().int().min(0).nullable() }),
  }),
});
export type BrainLineConfig = z.infer<typeof shape>;

export function parseBrainLineConfig(
  text: string,
): { ok: true; config: BrainLineConfig } | { ok: false; problems: string[] } {
  let raw: unknown;
  try {
    raw = load(text);
  } catch {
    return { ok: false, problems: ["config/brain-line.yaml is not YAML"] };
  }
  const read = shape.safeParse(raw);
  if (read.success) return { ok: true, config: read.data };
  return {
    ok: false,
    problems: read.error.issues.map((i) => `${i.path.join(".") || "(file)"}: ${i.message}`),
  };
}

export function readBrainLineConfig(path = BRAIN_LINE_CONFIG): BrainLineConfig {
  const read = parseBrainLineConfig(readFileSync(path, "utf8"));
  if (!read.ok) throw new Error(`config/brain-line.yaml is refused: ${read.problems.join("; ")}`);
  return read.config;
}

export type Verdict = "PASS" | "FAIL" | "no mark" | "waits for a person's marks";

/** The count of wrong written links a person marked, or null while no marks were given. */
export type Wrong = number | null;

/** Wrong written links at most `maxPercent` in 100 of what was written. Integers only: no rounding. */
const wrongOk = (wrong: number, written: number, maxPercent: number) =>
  wrong * 100 <= maxPercent * written;

export function verdictLine1(c: BrainLineConfig, bad: number): Verdict {
  return bad <= c.lines["1"].bad_subgroups_max ? "PASS" : "FAIL";
}

export function verdictLine2(c: BrainLineConfig, cut: number | null, balls: number): Verdict {
  const l = c.lines["2"];
  return (cut === null || cut <= l.cut_names_max) && balls === l.own_balls ? "PASS" : "FAIL";
}

/** Found first (it decides a FAIL alone); then the wrong share, which needs a person's marks. */
export function verdictLinks(
  m: { found_min_percent: number; wrong_max_percent: number },
  found: number,
  key: number,
  written: number,
  wrong: Wrong,
  unknown: number,
): Verdict {
  if (found * 100 < m.found_min_percent * key) return "FAIL";
  // The wrong links are among the unknown ones (written, and in no key). So with no marks, the unknown count is the
  // most that can be wrong: if even that passes, the line passes; otherwise a person's marks decide.
  if (wrong === null)
    return wrongOk(unknown, written, m.wrong_max_percent) ? "PASS" : "waits for a person's marks";
  return wrongOk(wrong, written, m.wrong_max_percent) ? "PASS" : "FAIL";
}

export function verdictLine5(c: BrainLineConfig, merged: number): Verdict {
  return merged <= c.lines["5"].merged_max ? "PASS" : "FAIL";
}

export function verdictLine6(c: BrainLineConfig, right: number): Verdict {
  return right >= c.lines["6"].right_min ? "PASS" : "FAIL";
}

export function verdictLine7(c: BrainLineConfig, found: number): Verdict {
  const min = c.lines["7"].found_min;
  if (min === null) return "no mark";
  return found >= min ? "PASS" : "FAIL";
}
