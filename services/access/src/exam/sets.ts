// The map of sets (E6). Sets A, B and C are the three kinds of material the proof run reads
// (task E7 loads them). The samples are spread over the sets by their share, so the draw needs to
// know which record is in which set. E7's load writes this file; the form is:
//
//   sets:
//     "<record id>": A      # A, B or C
//     "<record id>": B
//
// A record that is not in the map is left out of every sample, and the draw says how many.

import { CORE_SCHEMA, load } from "js-yaml";
import { z } from "zod";

export const SETS = ["A", "B", "C"] as const;
export type SetName = (typeof SETS)[number];

const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const shape = z.object({ sets: z.record(z.string().regex(ID), z.enum(SETS)) }).strict();

export function readSetMap(
  text: string,
): { ok: true; sets: Map<string, SetName> } | { ok: false; problems: string[] } {
  let raw: unknown;
  try {
    raw = load(text, { schema: CORE_SCHEMA });
  } catch (cause) {
    return { ok: false, problems: [`not YAML: ${cause instanceof Error ? cause.message : cause}`] };
  }
  const parsed = shape.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      problems: parsed.error.issues.map((i) => `${i.path.join(".") || "file"}: ${i.message}`),
    };
  }
  return { ok: true, sets: new Map(Object.entries(parsed.data.sets)) };
}
