// The one sample company. Previews, the bench, the tests and the maker all use it: config/sample-company.json.
// It matches the screen book (hq-v1/screen-book, sitting 1): Örnek Lojistik, a customer in Sınanıyor, beside two
// other Brains, newworker (ours) and Örnek Market (a Dış Beyin, Görüşüldü). For previews, the bench, tests and the
// maker only: the real app with real data never shows an "Örnek" name (ruling P12).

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
  phase: z.string().min(1),
  people: z.array(z.strictObject({ name, role: z.string().min(1) })).min(3),
  teams: z.array(z.strictObject({ name: z.string().min(1), line: z.string().min(1) })).min(1),
  sections: z.array(z.string().min(1)).min(2),
  product_words: z.array(z.string().min(1)).min(4),
  files: names(5, 8),
  things: names(5, 8),
  questions: z.array(z.strictObject({ q: z.string().min(1), a: z.string().min(1) })).length(5),
  // The other Brains beside it: our own (its real name) and Örnek ones.
  others: z
    .array(
      z.union([
        z.strictObject({ name: z.literal("newworker"), ours: z.literal(true), note: z.string() }),
        z.strictObject({
          name,
          phase: z.string().min(1),
          kind: z.string().min(1),
          sector: z.string().min(1),
        }),
      ]),
    )
    .min(1),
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
