// Task E0: pnpm workers:sync writes the cards of a folder into worker_card (src/data/cards.ts).
// Each test uses a folder of its own with made-up worker names, so it touches no other row.

import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { cardsInFolder, workersSync } from "../../src/cli/workers-sync.js";
import { ACCESS_URL, asOwner, unique } from "./support.js";

const REPO_WORKERS = join(import.meta.dirname, "..", "..", "..", "..", "workers");

function card(worker: string, usd = "0.05") {
  return [
    `worker: ${worker}`,
    "team: read",
    "job: read",
    "starts_on: [hand]",
    "writes: [fact]",
    `budget: {usd: ${usd}, tool_calls: 0, seconds: 30}`,
    "keep_messages: false",
    "instructions: |",
    "  Örnek.",
    "",
  ].join("\n");
}

function folder(files: Record<string, string>) {
  const dir = mkdtempSync(join(tmpdir(), "ornek-cards-"));
  for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text);
  return dir;
}

const rowsOf = (worker: string) =>
  asOwner<{ n: number; status: string; card: { budget: { usd: number } } }>(
    "select n, status, card from worker_card where worker = $1 order by n",
    [worker],
  );

const sync = async (dir: string) => {
  const said: string[] = [];
  const status = await workersSync({ ACCESS_DATABASE_URL: ACCESS_URL }, (l) => said.push(l), dir);
  return { status, said };
};

describe("pnpm workers:sync (E0)", () => {
  it("every card in workers/ is one the loop can read", () => {
    expect(cardsInFolder(REPO_WORKERS).problems).toEqual([]);
  });

  it("a new card is version 1, current; run twice, nothing more is written", async () => {
    const w = unique("ornek-sync");
    const dir = folder({ [`${w}.yaml`]: card(w) });
    expect((await sync(dir)).status).toBe(0);
    expect(await rowsOf(w)).toEqual([
      { n: 1, status: "current", card: expect.objectContaining({ worker: w }) },
    ]);
    const again = await sync(dir);
    expect(again.status).toBe(0);
    expect(again.said.join("\n")).toMatch(/nothing written/);
    expect(await rowsOf(w)).toHaveLength(1);
  });

  it("a changed file is the new current version and the old one is retired; once", async () => {
    const w = unique("ornek-sync");
    await sync(folder({ [`${w}.yaml`]: card(w) }));
    const changed = folder({ [`${w}.yaml`]: card(w, "0.08") });
    expect((await sync(changed)).said.join("\n")).toMatch(/current; version 1 retired/);
    await sync(changed);
    const rows = await rowsOf(w);
    expect(rows.map((r) => [r.n, r.status, r.card.budget.usd])).toEqual([
      [1, "retired", 0.05],
      [2, "current", 0.08],
    ]);
    // The merged pull request was the yes: nothing waits in the Queue.
    expect(await asOwner("select 1 from queue_item where worker = $1", [w])).toEqual([]);
  });

  it("two syncs of a changed file at the same moment write one new version", async () => {
    const w = unique("ornek-sync");
    await sync(folder({ [`${w}.yaml`]: card(w) }));
    const changed = folder({ [`${w}.yaml`]: card(w, "0.08") });
    const both = await Promise.all([sync(changed), sync(changed)]);
    expect(both.map((r) => r.status)).toEqual([0, 0]);
    expect((await rowsOf(w)).map((r) => [r.n, r.status])).toEqual([
      [1, "retired"],
      [2, "current"],
    ]);
  });

  it("a file that is not a card: nothing at all is written, and the file is named", async () => {
    const good = unique("ornek-sync");
    const bad = unique("ornek-sync");
    const dir = folder({
      [`${good}.yaml`]: card(good),
      [`${bad}.yaml`]: card(bad).replace("job: read", "job: ornek-no-job"),
    });
    const { status, said } = await sync(dir);
    expect(status).toBe(1);
    expect(said.join("\n")).toMatch(new RegExp(`${bad}\\.yaml`));
    expect(await rowsOf(good)).toEqual([]);
    expect(await rowsOf(bad)).toEqual([]);
  });

  it("a card that says it is another worker is refused", () => {
    const w = unique("ornek-sync");
    const dir = folder({ [`${w}.yaml`]: card("ornek-someone-else") });
    expect(cardsInFolder(dir).problems.join("\n")).toMatch(/says it is "ornek-someone-else"/);
  });
});
