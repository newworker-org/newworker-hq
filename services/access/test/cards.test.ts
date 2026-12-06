// Every card in workers/ has the shape the access service reads (src/model/cards.ts).
// A broken card fails with its file name and the field. Nothing here needs the database.

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { CORE_SCHEMA, load } from "js-yaml";
import { describe, expect, it } from "vitest";
import { readCard } from "../src/model/cards.js";
import { readLoopCard } from "../src/work/card.js";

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

describe("the rubric on a card (T7)", () => {
  const base = { worker: "ornek", budget: { usd: 0.5, seconds: 60 }, keep_messages: false };
  const items = (n: number) =>
    Array.from({ length: n }, (_, i) => ({
      key: `item_${"abcdefghijklmnop"[i]}`,
      says: "Örnek soru.",
      weight: 2,
    }));
  const read = (rubric?: unknown) =>
    readLoopCard("ornek", { ...base, ...(rubric === undefined ? {} : { rubric }) });

  it("reads a good rubric", () => {
    const card = read({ pass: 0.7, items: items(3) });
    expect(card.rubric?.pass).toBe(0.7);
    expect(card.rubric?.items.map((i) => i.key)).toEqual(["item_a", "item_b", "item_c"]);
  });

  it("reads null when a card has none", () => expect(read().rubric).toBeNull());

  it("refuses 1 item, 13 items, weight 0, a repeated key and a says of 301 characters", () => {
    expect(() => read({ pass: 0.5, items: items(1) })).toThrow(/not a card/);
    expect(() => read({ pass: 0.5, items: items(13) })).toThrow(/not a card/);
    expect(() => read({ pass: 0.5, items: [{ ...items(2)[0], weight: 0 }, items(2)[1]] })).toThrow(
      /not a card/,
    );
    expect(() => read({ pass: 0.5, items: [items(2)[0], items(2)[0]] })).toThrow(/a key once/);
    expect(() =>
      read({ pass: 0.5, items: [{ ...items(2)[0], says: "x".repeat(301) }, items(2)[1]] }),
    ).toThrow(/not a card/);
  });
});
