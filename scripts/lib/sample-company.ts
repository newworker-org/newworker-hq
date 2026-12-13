// The one sample company. Previews, the bench, the tests and the maker all use it: config/sample-company.json.

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";

export const SAMPLE_COMPANY_FILE = join(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  "config",
  "sample-company.json",
);

const name = z.string().startsWith("Örnek", "the name must start with Örnek");
const names = (min: number, max: number) => z.array(name).min(min).max(max);

export const sampleCompanySchema = z.strictObject({
  company: name,
  short: name,
  slug: z.string().regex(/^[a-z][a-z0-9-]*$/),
  brain: name,
  sector: z.string().min(1),
  people: z.array(z.strictObject({ name, role: z.string().min(1) })).min(3),
  sections: z.array(z.string().min(1)).min(2),
  product_words: z.array(z.string().min(1)).min(4),
  files: names(5, 8),
  things: names(5, 8),
  questions: z.array(z.strictObject({ q: z.string().min(1), a: z.string().min(1) })).length(5),
});
export type SampleCompany = z.infer<typeof sampleCompanySchema>;

export function parseSampleCompany(
  text: string,
  label = "config/sample-company.json",
): SampleCompany {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (err) {
    throw new Error(`${label}: not valid JSON: ${err instanceof Error ? err.message : err}`);
  }
  const result = sampleCompanySchema.safeParse(raw);
  if (!result.success) {
    throw new Error(
      result.error.issues
        .map((i) => `${label}: ${i.path.join(".") || "(file)"}: ${i.message}`)
        .join("\n"),
    );
  }
  return result.data;
}

export function loadSampleCompany(file = SAMPLE_COMPANY_FILE): SampleCompany {
  return parseSampleCompany(readFileSync(file, "utf8"), file);
}

export const SAMPLE_COMPANY: SampleCompany = loadSampleCompany();
