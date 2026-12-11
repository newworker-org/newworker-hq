// Kurallar's two calls (plan 4, K.1), against a real database signed in as hq_access: the house, one Brain with
// its package, and the customer's read (?gorunum=onlar), which holds no Sınırlar, no money and no model name.

import { rulesReply } from "@hq/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readHouseRules } from "../../src/rules/house-file.js";
import { devSettings } from "../support/platform.js";
import { addPerson, asOwner, harness, unique } from "./support.js";

const houseRules = readHouseRules();
let founder: ReturnType<typeof harness>;
let engineer: ReturnType<typeof harness>;
let bare: ReturnType<typeof harness>;

async function brain(state: "customer" | "prospect") {
  const slug = unique("ornek-kural");
  const rows = await asOwner<{ id: string }>(
    "insert into brain (kind, slug, name, state) values ('company', $1, $2, $3) returning id",
    [slug, `Örnek ${slug}`, state],
  );
  return { id: rows[0]?.id ?? "", slug };
}

const texts = (json: unknown) =>
  rulesReply.parse(json).blocks.flatMap((b) => b.lines.map((l) => l.text));

beforeAll(async () => {
  const boss = `${unique("kural")}@example.com`;
  founder = harness(devSettings(boss), { houseRules });
  await addPerson(founder.data, { email: boss, name: "Örnek Kurucu", role: "founder" });
  const builder = `${unique("kural-muhendis")}@example.com`;
  engineer = harness(devSettings(builder), { houseRules });
  await addPerson(engineer.data, { email: builder, name: "Örnek Mühendis", role: "engineer" });
  bare = harness(devSettings(boss));
});
afterAll(async () => {
  await Promise.all([founder.end(), engineer.end(), bare.end()]);
});

describe("GET /api/rules and /api/brains/:slug/rules", () => {
  it("the house: five blocks, every kind's wait before deletion", async () => {
    const got = await founder.call("/api/rules");
    expect(got.status).toBe(200);
    const read = rulesReply.parse(got.json);
    expect(read.brain).toBeNull();
    expect(read.view).toBe("ours");
    expect(read.blocks.map((b) => b.key)).toEqual(["saklama", "kim", "onay", "bakim", "sinirlar"]);
  });

  it("a Brain with a package: its own limits, its money to an engineer too, nothing of its own changed", async () => {
    const b = await brain("customer");
    const put = await founder.call(`/api/brains/${b.slug}/package`, {
      method: "PUT",
      body: {
        month_usd: 100,
        per_team_usd: 40,
        ask_reserve_usd: 10,
        storage_bytes: 5_000_000_000,
        seats: 4,
      },
    });
    expect(put.status).toBe(200);
    for (const who of [founder, engineer]) {
      const got = await who.call(`/api/brains/${b.slug}/rules`);
      expect(got.status).toBe(200);
      const all = texts(got.json);
      expect(all).toContain("Bu Beyin ayda en fazla 100 $ harcar.");
      expect(all).toContain("Bu Beyin 5 GB yer kullanabilir.");
      expect(all).toContain("Bu Beyinde en fazla 4 kişi çalışabilir.");
      expect(all).toContain("Silinmesi istenen bir müşteri Beyni 14 gün bekler, sonra silinir.");
      const read = rulesReply.parse(got.json);
      expect(read.blocks.flatMap((x) => x.lines).filter((l) => l.own !== null)).toEqual([]);
    }
  });

  it("the customer's read of that Brain: no Sınırlar, no money", async () => {
    const b = await brain("customer");
    await founder.call(`/api/brains/${b.slug}/package`, {
      method: "PUT",
      body: { month_usd: 100, ask_reserve_usd: 10, storage_bytes: 5_000_000_000 },
    });
    const got = await founder.call(`/api/brains/${b.slug}/rules?gorunum=onlar`);
    expect(got.status).toBe(200);
    const read = rulesReply.parse(got.json);
    expect(read.view).toBe("theirs");
    expect(read.blocks.map((x) => x.key)).not.toContain("sinirlar");
    expect(JSON.stringify(got.json)).not.toMatch(/\$|usd|dolar/i);
  });

  it("a prospect with no package: the house storage", async () => {
    const b = await brain("prospect");
    const all = texts((await founder.call(`/api/brains/${b.slug}/rules`)).json);
    expect(all).toContain("Bu Beynin paketi yok: 50 GB yer kullanabilir.");
  });

  it("an unknown Brain is 404; a service with no house values answers 503", async () => {
    expect((await founder.call("/api/brains/ornek-yok-boyle-bir-beyin/rules")).status).toBe(404);
    expect((await bare.call("/api/rules")).status).toBe(503);
  });
});
