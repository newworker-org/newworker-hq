// S1.5: pnpm engine:relink on a real database. A Brain with read sources: one already has a done link task, one has
// only a failed one (that counts as none), one has no passages. --plan counts and queues nothing; --run refuses over
// the cap and for a Brain config/links.yaml does not name; within the cap it queues exactly one hand link task with
// the card's budget, and a second run queues none. engine:things --numbers counts the links by state. No model.
// Made-up "Örnek" data only; each test makes its own Brain.

import { beforeAll, describe, expect, it } from "vitest";
import { engineRelink } from "../../src/cli/engine-relink.js";
import { engineThings } from "../../src/cli/engine-things.js";
import type { LinksConfig } from "../../src/work/links-config.js";
import { ACCESS_URL, asOwner, unique } from "./support.js";

const env = { ACCESS_DATABASE_URL: ACCESS_URL };
let linkerUsd = "";

beforeAll(async () => {
  const have = await asOwner(
    "select 1 from worker_card where worker = 'linker' and status = 'current'",
  );
  if (have.length === 0) {
    try {
      await asOwner(
        "insert into worker_card (worker, n, card, status) values ('linker', 1, $1::jsonb, 'current')",
        [
          JSON.stringify({
            worker: "linker",
            job: "link",
            budget: { usd: 1.0, tool_calls: 400, seconds: 1800 },
            writes: ["relation"],
            starts_on: ["claims.drafted"],
            keep_messages: false,
          }),
        ],
      );
    } catch {
      // another test file wrote it at the same moment
    }
  }
  linkerUsd =
    (
      await asOwner<{ usd: string }>(
        "select card->'budget'->>'usd' as usd from worker_card where worker = 'linker' and status = 'current'",
      )
    )[0]?.usd ?? "";
});

async function brain() {
  const slug = unique("ornek-bag");
  const id =
    (
      await asOwner<{ id: string }>(
        "insert into brain (kind, slug, name) values ('company', $1, 'Örnek Bağ') returning id::text",
        [slug],
        true,
      )
    )[0]?.id ?? "";
  const record = async (title: string, bodies: string[]) => {
    const r =
      (
        await asOwner<{ id: string }>(
          `insert into record (brain_id, kind, origin, title, sensitivity, state)
           values ($1::uuid, 'file', 'upload', $2, 3, 'read') returning id::text`,
          [id, title],
          true,
        )
      )[0]?.id ?? "";
    for (const [i, body] of bodies.entries())
      await asOwner(
        "insert into passage (brain_id, record_id, body, page, start_char) values ($1::uuid, $2::uuid, $3, 1, $4)",
        [id, r, body, i * 100],
        true,
      );
    return r;
  };
  const task = (recordId: string, state: string) =>
    asOwner(
      `insert into task (brain_id, worker, kind, trigger, input, budget_usd, state)
       values ($1::uuid, 'linker', 'research', 'event', jsonb_build_object('record_id', $2::text), 1, $3)`,
      [id, recordId, state],
    );
  // Linked before: a done link task.
  const linked = await record("Örnek Gizli Dosya 1", ["Örnek bir iki üç"]);
  await task(linked, "done");
  // Read before the step was on, and its one try failed: still to link. Five words a piece: two pieces.
  const toLink = await record("Örnek Gizli Dosya 2", ["bir iki üç", "dört beş altı", "yedi"]);
  await task(toLink, "failed");
  // No passages: nothing to read.
  await record("Örnek Gizli Dosya 3", []);
  return { slug, id, linked, toLink };
}

const config = (slug: string): LinksConfig => ({
  brains: new Set([slug]),
  kinds: new Set(),
  words: 5,
  atOnce: 4,
  effort: "low",
  pieceUsd: 0.5,
});

const run = async (args: string[], links?: LinksConfig) => {
  const lines: string[] = [];
  const status = await engineRelink(env, args, (l) => lines.push(l), links ? { links } : {});
  return { status, text: lines.join("\n") };
};

const linkTasks = (brainId: string) =>
  asOwner<{
    record_id: string;
    trigger: string;
    kind: string;
    state: string;
    budget_usd: string;
    dry_run: boolean;
  }>(
    `select input->>'record_id' as record_id, trigger, kind, state, budget_usd::text, dry_run from task
      where brain_id = $1 and worker = 'linker' and state = 'queued' order by created_at`,
    [brainId],
  );

describe("pnpm engine:relink (S1.5)", () => {
  it("plans, refuses over the cap and off the list, queues one hand link task, and queues none the second time", async () => {
    const b = await brain();
    const links = config(b.slug);

    const plan = await run([b.slug, "--plan"], links);
    expect(plan.status).toBe(0);
    expect(plan.text).toBe(
      [
        "Sources without links: 1",
        "Pieces: 2",
        "Expected cost: 1.00 USD (2 pieces at 0.5 USD, config/links.yaml)",
        "Nothing was queued (--plan).",
      ].join("\n"),
    );
    expect(await linkTasks(b.id)).toEqual([]);

    const over = await run([b.slug, "--run", "--cap", "0.99"], links);
    expect(over.status).toBe(1);
    expect(over.text).toContain(
      "Refused: the expected cost 1.00 USD is over the cap of 0.99 USD. Nothing was queued.",
    );
    expect(await linkTasks(b.id)).toEqual([]);

    // A config that names neither this Brain nor its kind.
    const off = await run([b.slug, "--run", "--cap", "5"], { ...links, brains: new Set() });
    expect(off.status).toBe(1);
    expect(off.text).toContain("Refused: config/links.yaml does not name this Brain or its kind.");
    expect(await linkTasks(b.id)).toEqual([]);

    const yes = await run([b.slug, "--run", "--cap", "1"], links);
    expect(yes.status).toBe(0);
    expect(yes.text).toContain("Link tasks queued: 1");
    const queued = await linkTasks(b.id);
    expect(queued).toHaveLength(1);
    expect(queued[0]).toMatchObject({
      record_id: b.toLink,
      trigger: "hand",
      kind: "research",
      state: "queued",
      dry_run: false,
    });
    expect(Number(queued[0]?.budget_usd)).toBe(Number(linkerUsd));

    const again = await run([b.slug, "--run", "--cap", "1"], links);
    expect(again.status).toBe(0);
    expect(again.text).toContain("Sources without links: 0");
    expect(again.text).toContain("Expected cost: 0.00 USD");
    expect(again.text).toContain("Link tasks queued: 0");
    expect(await linkTasks(b.id)).toHaveLength(1);

    // Numbers only, every time: no name, title or text of the Brain.
    for (const r of [plan, over, off, yes, again])
      expect(r.text).not.toMatch(/Örnek|Gizli|bir iki/);
  });

  it("says nothing of a Brain it does not know, and queues nothing", async () => {
    const r = await run([unique("ornek-yok"), "--plan"]);
    expect(r.status).toBe(1);
    expect(r.text).toBe("No Brain with that slug. Nothing was queued.");
  });

  it("engine:things --numbers counts the links by state, numbers only", async () => {
    const b = await brain();
    const thing = async (name: string) =>
      (
        await asOwner<{ id: string }>(
          "insert into thing (brain_id, name, kind, section_code) values ($1, $2, 'org', 'B') returning id::text",
          [b.id, name],
          true,
        )
      )[0]?.id ?? "";
    const a = await thing("Örnek Gizli A");
    const c = await thing("Örnek Gizli C");
    for (const state of ["proposed", "proposed", "live"])
      await asOwner(
        `insert into claim (brain_id, kind, about_id, to_id, relation, section_code, short, body, origin, state)
         values ($1, 'relation', $2, $3, 'manages', 'B', 'Örnek kısa', 'Örnek cümle.', 'hand', $4)`,
        [b.id, a, c, state],
        true,
      );
    const lines: string[] = [];
    expect(await engineThings(env, [b.slug, "--numbers"], (l) => lines.push(l))).toBe(0);
    const text = lines.join("\n");
    expect(text).toContain("Links: 3 (proposed 2, live 1, closed 0, superseded 0, rejected 0)");
    expect(text).not.toMatch(/Örnek|Gizli/);
  });
});
