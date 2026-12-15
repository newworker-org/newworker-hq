// The money and people areas of each kind of Brain: risky_areas of config/sorter.yaml (the areas whose facts always
// wait for a person). Pure, so the Worker reads the bundled file with it too (the Map's Dikkat view, contract line
// B-S5). On Node, ./sorter-config.ts reads the whole file and checks the codes against config/sections.yaml.

import { CORE_SCHEMA, load } from "js-yaml";
import { z } from "zod";

const areas = z
  .object({ people: z.array(z.string().min(1)), money: z.array(z.string().min(1)) })
  .strict();
const shape = z.object({
  risky_areas: z.object({ company: areas, own: areas, sector: areas }).strict(),
});

/** By kind of Brain: its people areas and its money areas, as codes. */
export type RiskyAreas = Record<
  "company" | "own" | "sector",
  { people: readonly string[]; money: readonly string[] }
>;

/** The codes of the money and people areas of a kind of Brain, together. */
export const riskyCodes = (r: RiskyAreas, kind: string): string[] => {
  const entry = r[kind as keyof RiskyAreas];
  return entry ? [...entry.people, ...entry.money] : [];
};

export function riskyAreasFromText(text: string, file = "config/sorter.yaml"): RiskyAreas {
  const parsed = shape.safeParse(load(text, { schema: CORE_SCHEMA }));
  if (!parsed.success) throw new Error(`${file} is not valid:\n${z.prettifyError(parsed.error)}`);
  return parsed.data.risky_areas;
}
