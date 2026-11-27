// Every card in workers/ has the shape the access service reads (src/model/cards.ts).
// A broken card fails with its file name and the field. Nothing here needs the database.

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { CORE_SCHEMA, load } from "js-yaml";
import { describe, expect, it } from "vitest";
import { readCard } from "../src/model/cards.js";

const FOLDER = join(import.meta.dirname, "..", "..", "..", "workers");
const files = readdirSync(FOLDER).filter((f) => f.endsWith(".yaml"));

/** What is wrong with one card file, as lines that name the file and the field. Empty when fine. */
function problemsOf(file: string): string[] {
  const worker = file.replace(/\.yaml$/, "");
  let parsed: unknown;
  try {
    parsed = load(readFileSync(join(FOLDER, file), "utf8"), { schema: CORE_SCHEMA });
  } catch (cause) {
    return [`${file}: not readable as YAML: ${(cause as Error).message}`];
  }
  const problems: string[] = [];
  try {
    const card = readCard(worker, parsed);
    // The wrapper holds a call to the card's own cap. A card with no cap has none.
    if (card.budgetUsd === null) problems.push(`${file}: field budget.usd is missing`);
  } catch (cause) {
    problems.push(`${file}: ${(cause as Error).message}`);
  }
  const keep = (parsed as { keep_messages?: unknown } | null)?.keep_messages;
  if (typeof keep !== "boolean")
    problems.push(`${file}: field keep_messages must be true or false`);
  return problems;
}

describe("worker cards in workers/", () => {
  it("there is at least one card", () => {
    expect(files.length).toBeGreaterThan(0);
  });

  it("every card has the shape the access service reads", () => {
    expect(files.flatMap(problemsOf)).toEqual([]);
  });

  it("model-try.yaml gives model:try its cap of one cent", () => {
    const card = readCard(
      "model-try",
      load(readFileSync(join(FOLDER, "model-try.yaml"), "utf8"), { schema: CORE_SCHEMA }),
    );
    expect(card).toMatchObject({ worker: "model-try", budgetUsd: "0.01", keepMessages: false });
  });
});
