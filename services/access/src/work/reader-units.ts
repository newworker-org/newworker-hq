// The Reader's unit test (task U1). Pure. The number test of reader-text.ts reads digits only;
// this reads the unit that stands with a number (scale, currency, percent, weight), with the
// same reading the Answerer's check uses (amountsOf, unitWord in answer-check.ts).

import { type Amount, amountsOf, unitWord } from "./answer-check.js";

export type UnitProblem = "unit_differs" | "unit_not_in_quote";

type Family = "scale" | "currency" | "percent" | "weight";
const FAMILIES: Family[] = ["scale", "currency", "percent", "weight"];

/** The unit a number carries in one family, "" for none. Percent shares a field with currency. */
function unitOf(a: Amount, family: Family): string {
  if (family === "scale") return a.scale;
  if (family === "weight") return a.weight;
  if (family === "percent") return a.currency === "PCT" ? "PCT" : "";
  return a.currency && a.currency !== "PCT" ? a.currency : "";
}

/** Every unit word of a text in one family, standing anywhere: a heading "(milyon TL)" counts. */
function unitsAnywhere(text: string, family: Family): Set<string> {
  const out = new Set<string>();
  for (const m of text.matchAll(/[\p{L}]+|[%₺€$£]/gu)) {
    const u = unitWord(m[0]);
    if (!u) continue;
    if (family === "scale" && u.scale) out.add(u.scale);
    if (family === "weight" && u.weight) out.add(u.weight);
    if (family === "currency" && u.currency && u.currency !== "PCT") out.add(u.currency);
    if (family === "percent" && u.currency === "PCT") out.add("PCT");
  }
  return out;
}

/**
 * The first unit problem of the statement against its evidence (quote and headings), or null.
 * Each number of the statement that carries a unit is matched to the same number in the evidence.
 * A unit the evidence gives to that number must be the same; a number with no unit of its own may
 * take the unit from the evidence's headings. A statement number with no unit is never refused
 * here (the Checker reads meaning). A number the evidence does not hold is left to missingFrom.
 */
export function unitProblem(statement: string, evidence: string): UnitProblem | null {
  const have = amountsOf(evidence);
  let notInQuote = false;
  for (const a of amountsOf(statement)) {
    const there = have.filter((h) => h.num === a.num);
    if (there.length === 0) continue;
    // A currency with the scale word dropped is another amount ("5 TL" for "5 milyon TL"). A number
    // with no unit at all is left to the Checker.
    if (unitOf(a, "currency") !== "" && a.scale === "" && there.every((h) => h.scale !== ""))
      return "unit_differs";
    for (const family of FAMILIES) {
      const said = unitOf(a, family);
      if (said === "") continue;
      if (there.some((h) => unitOf(h, family) === said)) continue;
      if (there.some((h) => unitOf(h, family) !== "")) return "unit_differs";
      // The evidence number already carries a unit of a family the statement does not give it
      // ("%15" against "15 milyon TL"): no unit may be lent to it from elsewhere.
      if (there.every((h) => FAMILIES.some((f) => unitOf(h, f) !== "" && unitOf(a, f) === "")))
        return "unit_differs";
      const anywhere = unitsAnywhere(evidence, family);
      if (anywhere.has(said)) continue;
      if (anywhere.size > 0) return "unit_differs";
      notInQuote = true;
    }
  }
  return notInQuote ? "unit_not_in_quote" : null;
}
