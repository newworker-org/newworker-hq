// The shape file: what kind of invented company to make. A mistake stops here, with the file's name.

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { CORE_SCHEMA, load } from "js-yaml";
import { z } from "zod";

export const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
export const SHAPES_DIR = join(REPO_ROOT, "config", "shapes");

// Every kind of planted case. A shape says how many of each. Five is the least (page 0, part c).
export const CASE_KINDS = [
  "clash", // two files disagree on one value
  "change", // a value replaced by a later dated file
  "duplicate", // the same fact in two files
  "scan", // a fact that lives only in a rough scan
  "chain", // the answer needs two files
  "unit_form", // "3,2 milyon TL", "12 thousand TRY"
  "number_format", // Turkish and English numbers
  "range", // "120 to 140"
  "list", // a list of products
  "no_date", // a file with no date
  "two_values_one_day", // two files, one day, two values
  "weak_date", // a later file restates an old value
  "hedge", // "our best guess"
  "told", // "the manager told us"
  "draft", // a draft file with another value
  "merge_undo", // two firms merged, then the merge undone
  "retired", // a product retired after the belief
] as const;
export type CaseKind = (typeof CASE_KINDS)[number];

export const MIN_PER_KIND = 5;

const casesSchema = z.strictObject(
  Object.fromEntries(
    CASE_KINDS.map((k) => [k, z.number().int().min(MIN_PER_KIND).max(60)]),
  ) as Record<CaseKind, z.ZodNumber>,
);

export const shapeSchema = z.strictObject({
  company: z.string().startsWith("Örnek", "the company name must start with Örnek"),
  sector: z.string().min(1),
  files: z.number().int().min(50).max(2000),
  sections: z.array(z.string().min(1)).min(2),
  product_words: z.array(z.string().min(1)).min(4),
  turkish_share: z.number().min(0.2).max(0.9), // the rest is English
  table_share: z.number().min(0.05).max(0.4), // csv files
  scan_share: z.number().min(0.05).max(0.3), // rough scans, kept as .txt
  question_sets: z.number().int().min(3).max(20), // one set is 20 questions
  cases: casesSchema,
});
export type Shape = z.infer<typeof shapeSchema>;

export function parseShape(text: string, label: string): Shape {
  let raw: unknown;
  try {
    raw = load(text, { schema: CORE_SCHEMA });
  } catch (err) {
    throw new Error(`${label}: not valid YAML: ${err instanceof Error ? err.message : err}`);
  }
  const result = shapeSchema.safeParse(raw);
  if (!result.success) {
    const lines = result.error.issues.map(
      (i) => `${label}: ${i.path.join(".") || "(file)"}: ${i.message}`,
    );
    throw new Error(lines.join("\n"));
  }
  return result.data;
}

export function loadShape(name: string, dir = SHAPES_DIR): Shape {
  if (!/^[a-z][a-z0-9_]*$/.test(name)) {
    throw new Error(`shape name "${name}": use lower-case letters, digits and _`);
  }
  const file = join(dir, `${name}.yaml`);
  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch {
    throw new Error(`no shape file at ${file}`);
  }
  return parseShape(text, `config/shapes/${name}.yaml`);
}
