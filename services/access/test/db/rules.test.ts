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

describe("PUT and DELETE /api/brains/:slug/rules/:key: the Brain's own rules (0058)", () => {
  const own = (json: unknown) =>
    rulesReply
      .parse(json)
      .blocks.flatMap((b) => b.lines)
      .filter((l) => l.own !== null);

  it("three own rules: each line says who and the house's sentence; geri al takes one back; each change one Geçmiş line", async () => {
    const b = await brain("customer");
    for (const [key, value] of [
      ["upkeep.proposals_a_morning", 12],
      ["upkeep.night_hour", "03:00"],
      ["keep.copy_days", 60],
    ] as const) {
      const put = await founder.call(`/api/brains/${b.slug}/rules/${key}`, {
        method: "PUT",
        body: { value },
      });
      expect(put.status).toBe(200);
    }
    const got = await engineer.call(`/api/brains/${b.slug}/rules`);
    const lines = own(got.json);
    expect(lines.map((l) => l.key).sort()).toEqual([
      "keep.copy_days",
      "upkeep.night_hour",
      "upkeep.proposals_a_morning",
    ]);
    for (const l of lines) {
      expect(l.own?.by).toBe("Örnek Kurucu");
      expect(l.own?.house).not.toBe(l.text);
    }
    const hour = lines.find((l) => l.key === "upkeep.night_hour");
    expect(hour?.text).toContain("03:00");
    expect(hour?.own?.house).toContain("02:00");

    // The customer's read (C2.3, lead's ruling): rules not applied yet are left out, and every own rule is one of
    // them today, so the customer sees none of the three; still no money.
    const theirs = await founder.call(`/api/brains/${b.slug}/rules?gorunum=onlar`);
    expect(own(theirs.json).length).toBe(0);
    expect(JSON.stringify(theirs.json)).not.toMatch(/\$|usd|dolar/i);

    const back = await engineer.call(`/api/brains/${b.slug}/rules/upkeep.night_hour`, {
      method: "DELETE",
    });
    expect(back.status).toBe(200);
    expect(own(back.json).map((l) => l.key)).not.toContain("upkeep.night_hour");
    expect(texts(back.json)).toContain("Gece bakımının başlama saati, İstanbul saatiyle 02:00.");

    const audit = await asOwner<{
      action: string;
      detail: { key: string; from: string | null; to: string | null };
    }>(
      "select act as action, detail from history_line where brain_id = $1 and source = 'brain_rule' order by at, id",
      [b.id],
      true,
    );
    expect(audit.map((a) => a.action)).toEqual(["rule_set", "rule_set", "rule_set", "rule_reset"]);
    expect(audit[3]?.detail).toEqual({ key: "upkeep.night_hour", from: "03:00", to: null });
  });

  it("a second change of the same rule keeps one row and logs the old value", async () => {
    const b = await brain("customer");
    const key = "upkeep.asleep_days";
    await founder.call(`/api/brains/${b.slug}/rules/${key}`, {
      method: "PUT",
      body: { value: 30 },
    });
    await founder.call(`/api/brains/${b.slug}/rules/${key}`, {
      method: "PUT",
      body: { value: 45 },
    });
    const got = await founder.call(`/api/brains/${b.slug}/rules`);
    expect(own(got.json).map((l) => l.key)).toEqual([key]);
    expect(texts(got.json).join(" ")).toContain("45");
    const audit = await asOwner<{ detail: { from: string | null; to: string } }>(
      "select detail from history_line where brain_id = $1 and act = 'rule_set' order by at, id",
      [b.id],
      true,
    );
    expect(audit.map((a) => [a.detail.from, a.detail.to])).toEqual([
      [null, "30"],
      ["30", "45"],
    ]);
  });

  it("setting newworker's own value takes the Brain's back instead of keeping a copy", async () => {
    const b = await brain("customer");
    const key = "keep.copy_days";
    await founder.call(`/api/brains/${b.slug}/rules/${key}`, {
      method: "PUT",
      body: { value: 60 },
    });
    const same = await founder.call(`/api/brains/${b.slug}/rules/${key}`, {
      method: "PUT",
      body: { value: 35 },
    });
    expect(same.status).toBe(200);
    expect(own(same.json)).toEqual([]);
    // Taking back a rule the Brain never changed is no change and no Geçmiş line.
    const none = await founder.call(`/api/brains/${b.slug}/rules/upkeep.asleep_days`, {
      method: "DELETE",
    });
    expect(none.status).toBe(200);
    const audit = await asOwner<{ action: string }>(
      "select act as action from history_line where brain_id = $1 and source = 'brain_rule' order by at, id",
      [b.id],
      true,
    );
    expect(audit.map((a) => a.action)).toEqual(["rule_set", "rule_reset"]);
  });

  it("refuses a wrong value, a key that cannot change, an unknown Brain and a closed one", async () => {
    const b = await brain("customer");
    const put = (key: string, body: unknown, slug = b.slug) =>
      founder.call(`/api/brains/${slug}/rules/${key}`, { method: "PUT", body });
    expect((await put("upkeep.night_hour", { value: "25:00" })).status).toBe(400);
    expect((await put("keep.copy_days", { value: -1 })).status).toBe(400);
    expect((await put("keep.copy_days", { value: 3, extra: 1 })).status).toBe(400);
    expect((await put("gates.leaves_house", { value: 1 })).status).toBe(404);
    expect((await put("keep.copy_days", { value: 3 }, "ornek-yok-boyle-bir-beyin")).status).toBe(
      404,
    );
    await asOwner("update brain set life = 'archived' where id = $1", [b.id]);
    expect((await put("keep.copy_days", { value: 3 })).status).toBe(409);
  });

  it("a person who is not a founder or an engineer cannot change a rule", async () => {
    const b = await brain("customer");
    const email = `${unique("kural-misafir")}@example.com`;
    const guest = harness(devSettings(email), { houseRules });
    try {
      await addPerson(guest.data, { email, name: "Örnek Misafir", role: "guest" });
      const put = await guest.call(`/api/brains/${b.slug}/rules/keep.copy_days`, {
        method: "PUT",
        body: { value: 3 },
      });
      expect(put.status).toBe(403);
      const del = await guest.call(`/api/brains/${b.slug}/rules/keep.copy_days`, {
        method: "DELETE",
      });
      expect(del.status).toBe(403);
    } finally {
      await guest.end();
    }
  });
});
