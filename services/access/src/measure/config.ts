// config/measure.yaml, read and checked. A bad file stops the command before anything runs.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { load } from "js-yaml";
import { z } from "zod";

const REPO_ROOT = join(import.meta.dirname, "..", "..", "..", "..");
export const MEASURE_CONFIG = join(REPO_ROOT, "config", "measure.yaml");

const shape = z.strictObject({
  version: z.literal(1),
  answer_usd: z.number().positive().max(10),
  quick_questions: z.number().int().min(1).max(1000),
  month_cap_usd: z.number().nonnegative().max(10_000),
  brain_month_cap_usd: z.number().nonnegative().max(10_000),
  keep_alpha: z.number().gt(0).lt(0.5),
});
export type MeasureConfig = z.infer<typeof shape>;

/** The checked file, or the reasons it is refused. */
export function parseMeasureConfig(
  text: string,
): { ok: true; config: MeasureConfig } | { ok: false; problems: string[] } {
  let raw: unknown;
  try {
    raw = load(text);
  } catch {
    return { ok: false, problems: ["config/measure.yaml is not YAML"] };
  }
  const read = shape.safeParse(raw);
  if (read.success) return { ok: true, config: read.data };
  return {
    ok: false,
    problems: read.error.issues.map((i) => `${i.path.join(".") || "(file)"}: ${i.message}`),
  };
}

export function readMeasureConfig(path = MEASURE_CONFIG): MeasureConfig {
  const read = parseMeasureConfig(readFileSync(path, "utf8"));
  if (!read.ok) throw new Error(`config/measure.yaml is refused: ${read.problems.join("; ")}`);
  return read.config;
}
