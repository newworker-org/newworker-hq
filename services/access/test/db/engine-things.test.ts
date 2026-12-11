// T8-5: pnpm engine:things on a real database. A count, a merge list written to a file, a person's yes, and an exact
// undo. No model. Made-up "Örnek" data only; each test makes its own Brain.

import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { engineThings } from "../../src/cli/engine-things.js";
import { createData } from "../../src/data/index.js";
import { nodePool } from "../../src/platform/node.js";
import { ACCESS_URL, addPerson, asOwner, unique } from "./support.js";

describe("pnpm engine:things (T8-5)", () => {
  const pool = nodePool(ACCESS_URL, () => {});
  const data = createData(pool);
  const env = { ACCESS_DATABASE_URL: ACCESS_URL };
  const email = `${unique("kurucu")}@example.com`;
  let person = "";
  beforeAll(async () => {
    person = (await addPerson(data, { email, name: "Örnek Kurucu", role: "founder" })).id;
  });
  afterAll(() => pool.end());

  async function brain() {
    const slug = unique("ornek-isci");
    const id =
      (
        await asOwner<{ id: string }>(
          "insert into brain (kind, slug, name) values ('company', $1, 'Örnek İşçi') returning id::text",
          [slug],
        )
      )[0]?.id ?? "";
    return { slug, id };
  }
  async function thing(brainId: string, name: string, kind: string, facts: number, at: string) {
    const id =
      (
        await asOwner<{ id: string }>(
          `insert into thing (brain_id, name, kind, section_code, created_at) values ($1, $2, $3, 'B', $4)
           returning id::text`,
          [brainId, name, kind, at],
          true,
        )
      )[0]?.id ?? "";
    for (let i = 0; i < facts; i++) {
      await asOwner(
        `insert into claim (brain_id, kind, about_id, section_code, short, body, origin, state)
         values ($1, 'fact', $2, 'B', 'Örnek kısa', 'Örnek cümle.', 'hand', 'live')`,
        [brainId, id],
        true,
      );
    }
    return id;
  }
  const run = async (args: string[]) => {
    const lines: string[] = [];
    const status = await engineThings(env, args, (l) => lines.push(l));
    return { status, text: lines.join("\n") };
  };
  const mergedInto = async (id: string) =>
    (
      await asOwner<{ m: string | null }>(
        "select merged_into::text as m from thing where id = $1",
        [id],
        true,
      )
    )[0]?.m ?? null;

  it("counts, writes the list, merges on a person's yes, and each merge is undone exactly", async () => {
    const b = await brain();
    const keep = await thing(b.id, "Örnek İşçi", "company", 3, "2026-12-01T10:00:00Z");
    const two = await thing(b.id, "ÖRNEK IŞÇI", "product", 1, "2026-12-02T10:00:00Z");
    const three = await thing(b.id, "Örnek-İşçi", "brand", 1, "2026-12-03T10:00:00Z");
    await thing(b.id, "Örnek Gıda A.Ş.", "org", 2, "2026-12-04T10:00:00Z");
    await thing(b.id, "Örnek Gıda Ltd.", "org", 2, "2026-12-05T10:00:00Z");

    const count = await run([b.slug]);
    expect(count.status).toBe(0);
    expect(count.text).toContain("Things (not merged): 5");
    expect(count.text).toContain("subgroups (a ball): 3");
    expect(count.text).toContain("candidates (no ball yet): 2");
    expect(count.text).toContain("named as the Brain itself: 3 (one is right)");
    expect(count.text).toContain("Merge list: 1 groups, 2 merges");
    expect(count.text).toContain("Nothing was merged.");
    expect(await mergedInto(two)).toBeNull();

    // --numbers (the deploy's public log): the same numbers, and no name or kind read from the Brain.
    const numbers = await run([b.slug, "--numbers"]);
    expect(numbers.status).toBe(0);
    expect(numbers.text).toContain("subgroups (a ball): 3");
    expect(numbers.text).toContain("named as the Brain itself: 3");
    expect(numbers.text).toContain("Merge list: 1 groups, 2 merges. Nothing was merged.");
    expect(numbers.text).not.toMatch(/Örnek|ÖRNEK|company|product/);
    for (const other of ["--report", "--list", "--apply"])
      expect((await run([b.slug, "--numbers", other, "x"])).status).toBe(2);
    expect(await mergedInto(two)).toBeNull();

    const dir = mkdtempSync(join(tmpdir(), "things-"));
    const page = join(dir, "list.md");
    expect((await run([b.slug, "--report", page])).status).toBe(0);
    const md = readFileSync(page, "utf8");
    expect(md).toContain("- Named as the Brain itself: 3 (one is right)");
    expect(md).toContain("| stays | Örnek İşçi | company | 3 |");
    expect(md).toContain("| goes in | ÖRNEK IŞÇI | product | 1 |");
    expect(await mergedInto(two)).toBeNull();
    const file = join(dir, "list.json");
    expect((await run([b.slug, "--list", file])).status).toBe(0);
    const list = JSON.parse(readFileSync(file, "utf8"));
    expect(list.groups).toHaveLength(1);
    expect(list.groups[0].keep.id).toBe(keep);
    // A person leaves one line out: it is not merged.
    list.groups[0].into = list.groups[0].into.filter((t: { id: string }) => t.id === two);
    writeFileSync(file, JSON.stringify(list));

    const yes = await run([b.slug, "--apply", file, "--by", email]);
    expect(yes.text).toContain("Merged 1 of 1.");
    expect(await mergedInto(two)).toBe(keep);
    expect(await mergedInto(three)).toBeNull();
    const rows = await asOwner<{
      id: string;
      state: string;
      decided_by: string;
      a_id: string;
      b_id: string;
    }>(
      "select id::text, state, decided_by::text, a_id::text, b_id::text from thing_match where brain_id = $1",
      [b.id],
      true,
    );
    expect(rows).toMatchObject([{ state: "merged", decided_by: person, a_id: keep, b_id: two }]);
    // Again: the pair is no longer on the list (merged), so nothing is done.
    const again = await run([b.slug, "--apply", file, "--by", email]);
    expect(again.status).toBe(1);
    expect(again.text).toContain("not on the merge list as it stands now");

    // "Geri al": exact.
    expect(await data.undoMerge(b.id, rows[0]?.id ?? "", person)).toBe(true);
    expect(await mergedInto(two)).toBeNull();
    // A refused pair is never merged by the list, nor is a pair added by hand (a different legal form).
    expect((await run([b.slug, "--apply", file, "--by", email])).text).toContain(
      "Nothing was merged.",
    );
    expect(await mergedInto(two)).toBeNull();
    const [as, ltd] = (
      await asOwner<{ id: string }>(
        "select id::text from thing where brain_id = $1 and name like 'Örnek Gıda%' order by name",
        [b.id],
        true,
      )
    ).map((r) => r.id);
    writeFileSync(
      file,
      JSON.stringify({
        brain: b.slug,
        groups: [
          { keep: { id: as, name: "x", kind: "org" }, into: [{ id: ltd, name: "y", kind: "org" }] },
        ],
      }),
    );
    expect((await run([b.slug, "--apply", file, "--by", email])).text).toContain(
      "Nothing was merged.",
    );
    expect(await mergedInto(ltd ?? "")).toBeNull();
  });

  it('a pair that waited as an "Aynı mı?" card is merged on its own row, and its card is done', async () => {
    const b = await brain();
    const keep = await thing(b.id, "Örnek Liman", "org", 2, "2026-12-01T10:00:00Z");
    const into = await thing(b.id, "ÖRNEK LİMAN", "org", 1, "2026-12-02T10:00:00Z");
    const m =
      (
        await asOwner<{ id: string }>(
          `insert into thing_match (brain_id, a_id, b_id, basis, state, by_worker)
           values ($1, $2, $3, 'suggested', 'suggested', 'matcher') returning id::text`,
          [b.id, keep, into],
          true,
        )
      )[0]?.id ?? "";
    await asOwner(
      `insert into queue_item (brain_id, kind, title, payload)
       values ($1, 'match', 'Bu iki şirket aynı şirket mi?', jsonb_build_object('match_id', $2::text))`,
      [b.id, m],
      true,
    );
    const file = join(mkdtempSync(join(tmpdir(), "things-")), "list.json");
    await run([b.slug, "--list", file]);
    expect((await run([b.slug, "--apply", file, "--by", email])).text).toContain("Merged 1 of 1.");
    expect(await mergedInto(into)).toBe(keep);
    const rows = await asOwner<{ id: string; state: string }>(
      "select id::text, state from thing_match where brain_id = $1",
      [b.id],
      true,
    );
    expect(rows).toEqual([{ id: m, state: "merged" }]);
    const card = await asOwner<{ state: string }>(
      "select state from queue_item where brain_id = $1 and kind = 'match'",
      [b.id],
      true,
    );
    expect(card).toEqual([{ state: "done" }]);
  });

  it("refuses a list of another Brain, and an e-mail of no person", async () => {
    const b = await brain();
    const file = join(mkdtempSync(join(tmpdir(), "things-")), "list.json");
    writeFileSync(file, JSON.stringify({ brain: "ornek-baska", groups: [] }));
    expect((await run([b.slug, "--apply", file, "--by", email])).text).toContain(
      "Nothing was merged.",
    );
    expect((await run([b.slug, "--apply", file, "--by", "yok@example.com"])).text).toContain(
      "No person with the e-mail",
    );
    expect((await run([b.slug, "--apply", file])).status).toBe(2);
    expect((await run([b.slug, "--aply", file])).status).toBe(2);
    expect((await run([b.slug, "--apply", "--by", email])).status).toBe(2);
    expect((await run([b.id])).text).toContain("No Brain with the slug");
  });

  it('--suggest: the list as "Aynı mı?" cards, biggest groups first, at most the limit open, never twice; a yes merges and undoMerge undoes', async () => {
    const b = await brain();
    const big = await thing(b.id, "Örnek Depo", "org", 3, "2026-01-01");
    const big2 = await thing(b.id, "ÖRNEK DEPO", "org", 1, "2026-01-02");
    const big3 = await thing(b.id, "Örnek-Depo", "org", 1, "2026-01-03");
    const small = await thing(b.id, "Örnek Liman", "org", 2, "2026-01-04");
    const small2 = await thing(b.id, "ÖRNEK LİMAN", "org", 1, "2026-01-05");
    const cards = () =>
      asOwner<{ id: string; title: string; a: string; b: string; state: string }>(
        `select id::text, title, payload->>'a_id' as a, payload->>'b_id' as b, state from queue_item
          where brain_id = $1 and kind = 'match' and worker = 'engine:things' order by created_at, id`,
        [b.id],
        true,
      );

    // The limit, through the data module: 2 cards, from the biggest group (Depo: 2 merges) first.
    const input = await data.readForCount(b.id);
    const { cardOrder, mergeList } = await import("../../src/work/things-count.js");
    const pairs = cardOrder(mergeList(input));
    expect(pairs).toEqual([
      { keep: big, into: big2 },
      { keep: big, into: big3 },
      { keep: small, into: small2 },
    ]);
    expect(await data.suggestFromList(b.id, pairs, 2)).toEqual({
      made: 2,
      there: 0,
      gone: 0,
      waiting: 0,
      later: 1,
    });
    expect((await cards()).map((c) => `${c.a} ${c.b}`).sort()).toEqual(
      [`${big} ${big2}`, `${big} ${big3}`].sort(),
    );
    // Still two open: nothing more at a limit of 2, and the two made are never made again.
    expect(await data.suggestFromList(b.id, pairs, 2)).toMatchObject({
      made: 0,
      there: 2,
      later: 1,
    });

    // The command, at its limit of 20: the third pair gets its card; numbers only, no name.
    const r = await run([b.slug, "--suggest"]);
    expect(r.status).toBe(0);
    expect(r.text).toContain('"Aynı mı?" cards made: 1. Still open from before: 2.');
    expect(r.text).toContain("Nothing was merged.");
    expect(r.text).not.toMatch(/Örnek|ÖRNEK/);
    expect((await run([b.slug, "--suggest"])).text).toContain("cards made: 0");
    const all = await cards();
    expect(all).toHaveLength(3);
    expect(all[0]?.title).toBe("Bu iki şirket aynı şirket mi?");
    expect(await mergedInto(big2)).toBeNull();

    // The card as the HQ reads it (Bekleyen): its title and what it points at, with no task behind it.
    const listed = await data.queue.list({
      brainSlug: b.slug,
      kind: null,
      before: null,
      beforeId: null,
      limit: 50,
    });
    const line = listed?.items.find((x) => x.id === all[0]?.id);
    expect(line?.kind).toBe("match");
    expect(line?.title).toContain("Örnek Depo");
    expect(line?.points_at).toMatchObject({ type: "thing_match" });

    // A person's yes on a card merges the pair; undoMerge undoes it exactly.
    const card = all.find((c) => c.b === big2);
    const yes = await data.queue.decide(card?.id ?? "", person, { decision: "approve" });
    expect(yes).not.toHaveProperty("refused");
    expect(await mergedInto(big2)).toBe(big);
    const row = (
      await asOwner<{ id: string; state: string }>(
        `select id::text, state from thing_match
          where brain_id = $1 and least(a_id, b_id) = least($2::uuid, $3::uuid)
            and greatest(a_id, b_id) = greatest($2::uuid, $3::uuid)`,
        [b.id, big, big2],
        true,
      )
    )[0];
    expect(row?.state).toBe("merged");
    expect(await data.undoMerge(b.id, row?.id ?? "", person)).toBe(true);
    expect(await mergedInto(big2)).toBeNull();
    // Refused now: a later run never makes its card again.
    expect((await run([b.slug, "--suggest"])).text).toContain("cards made: 0");

    // --suggest goes alone.
    for (const other of [["--numbers"], ["--report", "x"], ["--list", "x"], ["--apply", "x"]])
      expect((await run([b.slug, "--suggest", ...other])).status).toBe(2);
  });

  it('--suggest: no card where a pair has a row in either order or a Matcher card, and "Farklı" ends a pair for good', async () => {
    const b = await brain();
    const a1 = await thing(b.id, "Örnek Fırın", "org", 2, "2026-02-01");
    const a2 = await thing(b.id, "ÖRNEK FIRIN", "org", 1, "2026-02-02");
    const c1 = await thing(b.id, "Örnek Han", "org", 2, "2026-02-03");
    const c2 = await thing(b.id, "ÖRNEK HAN", "org", 1, "2026-02-04");
    // A Matcher card for the first pair already, with its row the other way round.
    const m = (
      await asOwner<{ id: string }>(
        `insert into thing_match (brain_id, a_id, b_id, basis, state, by_worker)
         values ($1, $2, $3, 'suggested', 'suggested', 'matcher') returning id::text`,
        [b.id, a2, a1],
        true,
      )
    )[0]?.id;
    await asOwner(
      `insert into queue_item (brain_id, kind, title, payload, worker)
       values ($1, 'match', 'Bu iki şirket aynı şirket mi?', $2::jsonb, 'matcher')`,
      [b.id, JSON.stringify({ match_id: m, a_id: a2, b_id: a1 })],
      true,
    );
    const r = await run([b.slug, "--suggest"]);
    expect(r.text).toContain(
      "cards made: 1. Still open from before: 0. Had a card or an answer already: 1.",
    );
    const mine = await asOwner<{ id: string; b: string }>(
      `select id::text, payload->>'b_id' as b from queue_item
        where brain_id = $1 and kind = 'match' and worker = 'engine:things'`,
      [b.id],
      true,
    );
    expect(mine.map((x) => x.b)).toEqual([c2]);
    // "Farklı" on it: refused, and no run makes it again.
    const no = await data.queue.decide(mine[0]?.id ?? "", person, { decision: "dismiss" });
    expect(no).not.toHaveProperty("refused");
    expect(await mergedInto(c2)).toBeNull();
    const after = await run([b.slug, "--suggest"]);
    // The refused pair is off the list itself now; the Matcher's pair still has its card.
    expect(after.text).toContain(
      "cards made: 0. Still open from before: 0. Had a card or an answer already: 1.",
    );
    expect(c1).not.toBe(c2);
  });
});
