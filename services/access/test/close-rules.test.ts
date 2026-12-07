// The close of a research round, the pure part (brief W6, part A): readClose, mergeFound, the config and the card.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { CompanyCard } from "@hq/contracts";
import { CORE_SCHEMA, load } from "js-yaml";
import { describe, expect, it } from "vitest";
import { CLOSE_FILE, parseCloseConfig, readCloseConfig } from "../src/work/close-config.js";
import {
  type CloseFact,
  closeFacts,
  closeLevel,
  closeRequest,
  mergeFound,
  readClose,
} from "../src/work/close-rules.js";

const ROOT = join(import.meta.dirname, "..", "..", "..");
const config = readCloseConfig();

const facts: CloseFact[] = closeFacts(
  [
    {
      id: "a1",
      record_id: null,
      grp: "org",
      label: "Kuruluş",
      body: "Örnek Mobilya 1998'de Bursa'da kuruldu.",
      sensitivity: 1,
    },
    {
      id: "a2",
      record_id: null,
      grp: "org",
      label: "Kuruluş",
      body: "Örnek Mobilya'da 2.500 kişi çalışıyor.",
      sensitivity: 1,
    },
    {
      id: "a3",
      record_id: null,
      grp: "org",
      label: "Kuruluş",
      body: "Ciro 2500 TL oldu.",
      sensitivity: 2,
    },
    {
      id: "a4",
      record_id: null,
      grp: "~people",
      label: null,
      body: "Örnek Kişi genel müdürdür.",
      sensitivity: 2,
    },
    {
      id: "a5",
      record_id: null,
      grp: "org",
      label: "Kuruluş",
      body: "Örnek Mobilya'nın bir tesisi gizli bir köydedir.",
      sensitivity: 3,
    },
    {
      id: "a6",
      record_id: null,
      grp: "org",
      label: "Kuruluş",
      body: "Biz  her evin   ustasıyız. Örnek Mobilya ofis mobilyası yapar.",
      sensitivity: 1,
    },
  ],
  400,
);
const PACKS = ["mobilya", "lojistik"];
const read = (reply: unknown) => readClose(JSON.stringify(reply), facts, PACKS, config);
const field = (group: string, label: string, value: string, refs: string[]) => ({
  group,
  label,
  value,
  refs,
});

describe("readClose", () => {
  it("keeps only refs the call gave and drops a part with no ref left", () => {
    const r = read({
      title: { text: "Örnek Mobilya", refs: ["F1", "F99"] },
      tags: [{ text: "mobilya", refs: ["F99"] }],
      fields: [field("who", "Kuruluş", "1998, Bursa", ["F9"])],
      voice: null,
      pack: null,
    });
    expect(r?.title).toBe("Örnek Mobilya");
    expect(r?.tags).toEqual([]);
    expect(r?.fields).toEqual([]);
    expect(r?.dropped).toBe(2);
  });

  it("drops a label not in its group's list and a second field of one label", () => {
    const r = read({
      fields: [
        field("shape", "Kuruluş", "1998", ["F1"]),
        field("who", " kuruluş ", "1998", ["F1"]),
        field("who", "Kuruluş", "Bursa", ["F1"]),
        field("who", "Uydurma", "x", ["F1"]),
      ],
    });
    expect(r?.fields).toEqual([{ group: "who", label: "Kuruluş", value: "1998" }]);
    expect(r?.dropped).toBe(3);
  });

  it("keeps people and level 3 out of shape, what and run, and lets them in who", () => {
    const r = read({
      fields: [
        field("shape", "Tesis", "bir köy", ["F5"]),
        field("run", "Araçlar", "Örnek Kişi", ["F4"]),
        field("what", "Ürün", "ofis mobilyası", ["F6", "F4"]),
        field("who", "Yönetim", "Örnek Kişi, genel müdür", ["F4"]),
        field("who", "Adres", "gizli bir köy", ["F5"]),
      ],
    });
    expect(r?.fields.map((f) => f.label)).toEqual(["Yönetim", "Adres"]);
    expect(r?.dropped).toBe(3);
  });

  it("keeps people and level 3 out of the title and the tags, which a share link shows", () => {
    const r = read({
      title: { text: "Örnek Kişi'nin şirketi", refs: ["F1", "F4"] },
      tags: [
        { text: "Örnek Kişi'nin şirketi", refs: ["F4"] },
        { text: "gizli köy", refs: ["F5"] },
        { text: "mobilya", refs: ["F6"] },
      ],
    });
    expect(r?.title).toBeNull();
    expect(r?.tags).toEqual(["mobilya"]);
    expect(r?.dropped).toBe(3);
    const t = read({ title: { text: "Gizli köyün şirketi", refs: ["F5"] } });
    expect(t?.title).toBeNull();
    expect(t?.dropped).toBe(1);
  });

  it("drops a shared part citing a clean fact but copying a people fact's name (review 2, finding 1)", () => {
    const r = read({
      title: { text: "Örnek Mobilya, Kişi", refs: ["F1"] },
      tags: [
        { text: "genel müdür", refs: ["F6"] },
        { text: "ofis mobilyası", refs: ["F6"] },
      ],
      fields: [
        field("shape", "Çalışan", "2.500 kişi, genel müdür Örnek Kişi", ["F2"]),
        field("what", "Ürün", "ofis mobilyası, gizli tesis", ["F6"]),
        field("run", "Araçlar", "ofis mobilyası", ["F6"]),
        field("who", "Yönetim", "genel müdür Örnek Kişi", ["F2"]),
      ],
    });
    expect(r?.title).toBeNull();
    expect(r?.tags).toEqual(["ofis mobilyası"]);
    // "müdür" stands only in the people fact F4, "gizli" only in the level 3 fact F5: dropped.
    expect(r?.fields.map((f) => f.label)).toEqual(["Araçlar", "Yönetim"]);
    expect(r?.dropped).toBe(4);
  });

  it("drops a shared part copying a stored who value's name (review 2, finding 1)", () => {
    const card: CompanyCard = {
      title: null,
      tags: [],
      groups: [
        { key: "who", fields: [{ label: "Yönetim", value: "Örnek Zeynepoğlu", state: "found" }] },
      ],
      voice: null,
      for_us: [],
    };
    const reply = JSON.stringify({
      title: { text: "Zeynepoğlu Mobilya", refs: ["F1"] },
      tags: [{ text: "zeynepoğlu", refs: ["F1"] }],
      fields: [
        field("shape", "Çalışan", "2.500 kişi, Zeynepoğlu yönetiminde", ["F2"]),
        field("what", "Ürün", "ofis mobilyası", ["F6"]),
      ],
    });
    const r = readClose(reply, facts, PACKS, config, card);
    expect(r?.title).toBeNull();
    expect(r?.tags).toEqual([]);
    expect(r?.fields.map((f) => f.label)).toEqual(["Ürün"]);
    expect(r?.dropped).toBe(3);
    // Without the stored card the same words are not private: they are kept.
    expect(readClose(reply, facts, PACKS, config)?.title).toBe("Zeynepoğlu Mobilya");
  });

  it("checks numbers against the cited facts", () => {
    const r = read({
      fields: [
        field("shape", "Çalışan", "3.000 kişi", ["F2"]),
        field("shape", "Ciro", "2.500 TL", ["F3"]),
      ],
    });
    expect(r?.fields).toEqual([{ group: "shape", label: "Ciro", value: "2.500 TL" }]);
    expect(r?.dropped).toBe(1);
  });

  it("cuts a long value at value_chars", () => {
    const r = read({ fields: [field("what", "Hizmet", "ç".repeat(600), ["F6"])] });
    expect(Array.from(r?.fields[0]?.value ?? "")).toHaveLength(config.valueChars);
  });

  it("keeps a voice only in its cited fact's own words", () => {
    const yes = read({ voice: { text: "Biz her evin ustasıyız.", refs: ["F6"] } });
    expect(yes?.voice).toBe("Biz her evin ustasıyız.");
    const no = read({ voice: { text: "Biz dünyanın en iyisiyiz.", refs: ["F6"] } });
    expect(no?.voice).toBeNull();
    expect(no?.dropped).toBe(1);
  });

  it("keeps a pack only from the list", () => {
    expect(read({ pack: "mobilya" })?.pack).toBe("mobilya");
    expect(read({ pack: "uzay" })?.pack).toBeNull();
  });

  it("caps the tags and drops a long one", () => {
    const tags = Array.from({ length: 12 }, (_, i) => ({
      text: `etiket ${String.fromCharCode(97 + i)}`,
      refs: ["F1"],
    }));
    tags.push({ text: "u".repeat(41), refs: ["F1"] });
    expect(read({ tags })?.tags).toHaveLength(config.tagsMax);
  });

  it("refuses prose around the JSON, and takes a JSON code block", () => {
    expect(readClose('İşte kart: {"pack": null}', facts, PACKS, config)).toBeNull();
    expect(readClose("not json", facts, PACKS, config)).toBeNull();
    expect(readClose('```json\n{"pack": "mobilya"}\n```', facts, PACKS, config)?.pack).toBe(
      "mobilya",
    );
  });
});

describe("closeRequest", () => {
  it("puts the name, the card and the facts between the fence lines only", () => {
    const card: CompanyCard = {
      title: null,
      tags: [],
      groups: [{ key: "who", fields: [{ label: "Adres", value: "Örnek Sokak 1", state: "ours" }] }],
      voice: null,
      for_us: [],
    };
    const text = closeRequest({
      brainName: "Örnek Mobilya",
      card,
      facts,
      packs: [{ pack: "mobilya", labels: ["Ürün tipi"] }],
      config,
      draw: () => "kxq",
    });
    const start = text.indexOf("=== DATA kxq ===\n");
    const end = text.lastIndexOf("=== END DATA kxq ===");
    expect(text.startsWith("STEP CLOSE\n")).toBe(true);
    for (const inside of [
      "Company: Örnek Mobilya",
      "who / Adres: Örnek Sokak 1 [ours]",
      "GROUP İnsanlar",
      "F1 Örnek Mobilya 1998",
    ]) {
      const at = text.indexOf(inside);
      expect(at).toBeGreaterThan(start);
      expect(at).toBeLessThan(end);
    }
    expect(text.indexOf("mobilya: Ürün tipi")).toBeLessThan(start);
  });
});

describe("closeLevel", () => {
  const low = facts.filter((f) => f.sensitivity <= 2);
  const card = (who: (string | null)[]): CompanyCard => ({
    title: null,
    tags: [],
    groups: [
      { key: "who", fields: who.map((value, i) => ({ label: `L${i}`, value, state: "found" })) },
      { key: "what", fields: [{ label: "Ürün", value: "ofis mobilyası", state: "found" }] },
    ],
    voice: null,
    for_us: [],
  });

  it("states the highest level of the facts", () => {
    expect(closeLevel(low, null)).toBe(2);
    expect(closeLevel(facts, null)).toBe(3);
  });

  it("states 3 when a stored who value is sent, which may rest on a level 3 fact", () => {
    expect(closeLevel(low, card(["Örnek Kişi, genel müdür"]))).toBe(3);
    expect(closeLevel(low, card([null]))).toBe(2);
    expect(
      closeLevel(
        low.filter((f) => f.sensitivity === 1),
        card([]),
      ),
    ).toBe(1);
  });
});

describe("mergeFound", () => {
  const stored: CompanyCard = {
    title: "Örnek Eski",
    tags: ["mobilya"],
    groups: [
      {
        key: "who",
        fields: [
          { label: "Kuruluş", value: "1990", state: "confirmed" },
          { label: "Adres", value: "Örnek Sokak", state: "ours" },
          { label: "Web sitesi", value: "eski", state: "found" },
        ],
      },
    ],
    voice: { label: "Ses", value: "eski", state: "ours" },
    for_us: [{ label: "Not", value: "bizim" }],
  };

  it("keeps confirmed and ours, replaces found, appends new, makes missing groups", () => {
    const m = mergeFound(
      stored,
      {
        title: "Örnek Yeni",
        tags: ["Mobilya", "Bursa"],
        voice: "yeni",
        fields: [
          { group: "who", label: "Kuruluş", value: "1998" },
          { group: "who", label: "Adres", value: "Bursa" },
          { group: "who", label: "Web sitesi", value: "yeni" },
          { group: "shape", label: "Çalışan", value: "2.500" },
        ],
      },
      2,
    );
    if (m === "unreadable") throw new Error("unreadable");
    const who = m.card.groups.find((g) => g.key === "who")?.fields;
    expect(who).toEqual([
      { label: "Kuruluş", value: "1990", state: "confirmed" },
      { label: "Adres", value: "Örnek Sokak", state: "ours" },
      { label: "Web sitesi", value: "yeni", state: "found" },
    ]);
    expect(m.card.groups.map((g) => g.key)).toEqual(["who", "shape", "what", "run"]);
    expect(m.card.groups.find((g) => g.key === "shape")?.fields).toEqual([
      { label: "Çalışan", value: "2.500", state: "found" },
    ]);
    expect(m.card.title).toBe("Örnek Eski");
    expect(m.card.tags).toEqual(["mobilya", "Bursa"]);
    expect(m.card.voice?.value).toBe("eski");
    expect(m.card.for_us).toEqual(stored.for_us);
    expect(m).toMatchObject({ fields: 2, keptOurs: 1, keptConfirmed: 1 });
    expect(stored.groups).toHaveLength(1);
  });

  it("matches a label inside its own group only: a who value never lands in shape (review 2, finding 2)", () => {
    const older: CompanyCard = {
      title: null,
      tags: [],
      groups: [{ key: "shape", fields: [{ label: "Yönetim", value: null, state: "found" }] }],
      voice: null,
      for_us: [],
    };
    const m = mergeFound(
      older,
      {
        title: null,
        tags: [],
        voice: null,
        fields: [{ group: "who", label: "Yönetim", value: "Örnek Kişi" }],
      },
      8,
    );
    if (m === "unreadable") throw new Error("unreadable");
    expect(m.card.groups.find((g) => g.key === "shape")?.fields).toEqual([
      { label: "Yönetim", value: null, state: "found" },
    ]);
    expect(m.card.groups.find((g) => g.key === "who")?.fields).toEqual([
      { label: "Yönetim", value: "Örnek Kişi", state: "found" },
    ]);
  });

  it("writes the title and voice when there are none, and refuses a card of another shape", () => {
    const m = mergeFound(null, { title: "Örnek", tags: [], fields: [], voice: "söz" }, 8);
    if (m === "unreadable") throw new Error("unreadable");
    expect(m.card.title).toBe("Örnek");
    expect(m.card.voice).toEqual({ label: "Ses", value: "söz", state: "found" });
    expect(mergeFound({ title: 3 }, { title: null, tags: [], fields: [], voice: null }, 8)).toBe(
      "unreadable",
    );
  });
});

describe("config/close.yaml", () => {
  const text = readFileSync(CLOSE_FILE, "utf8");
  it("refuses an unknown key", () => {
    expect(() => parseCloseConfig(`${text}\nextra: 1\n`)).toThrow(/not valid/);
  });
  it("refuses wait_seconds outside 60 to 3,600", () => {
    expect(() => parseCloseConfig(text.replace(/wait_seconds: 60/, "wait_seconds: 59"))).toThrow();
    expect(() =>
      parseCloseConfig(text.replace(/wait_seconds: 60/, "wait_seconds: 3601")),
    ).toThrow();
    expect(
      parseCloseConfig(text.replace(/wait_seconds: 60/, "wait_seconds: 3600")).waitSeconds,
    ).toBe(3600);
  });
});

describe("workers/research-close.yaml", () => {
  const card = load(readFileSync(join(ROOT, "workers", "research-close.yaml"), "utf8"), {
    schema: CORE_SCHEMA,
  }) as { instructions: string; job: string; budget: { usd: number } };
  const models = load(readFileSync(join(ROOT, "config", "models.yaml"), "utf8"), {
    schema: CORE_SCHEMA,
  }) as {
    routes?: Record<string, string>;
    prices?: { model: string; usd_in: number; usd_out: number }[];
  };

  it("holds the fixed step, the JSON form and the field names", () => {
    expect(card.instructions).toContain('STEP "CLOSE".');
    expect(card.instructions).toContain(
      'Answer with JSON only:\n{"title": {"text": "...", "refs": ["F1"]}, "tags": [{"text": "...", "refs": ["F2"]}],\n "fields": [{"group": "shape", "label": "...", "value": "...", "refs": ["F3"]}],\n "voice": {"text": "...", "refs": ["F4"]}, "pack": "..."}',
    );
    expect(card.job).toBe("plan");
  });

  it("has a budget that covers two CLOSE calls at their limits", () => {
    const text = JSON.stringify(models);
    const route = /"plan":"([^"]+)"/.exec(text)?.[1];
    expect(route).toBeDefined();
    const price = models.prices?.find((p) => p.model === route);
    expect(price).toMatchObject({ usd_in: 4, usd_out: 20 });
    const one = (40_000 * (price?.usd_in ?? 0) + config.maxTokens * (price?.usd_out ?? 0)) / 1e6;
    expect(one).toBeCloseTo(0.24, 6);
    expect(2 * one).toBeCloseTo(0.48, 6);
    expect(card.budget.usd).toBe(0.6);
    expect(2 * one).toBeLessThan(card.budget.usd);
    // 300 facts of 400 characters at about 4 characters a token, with the labels and the card: about 40k tokens.
    expect((config.areas * config.factsPerArea * config.factChars) / 4).toBeLessThanOrEqual(40_000);
  });
});

describe("at scale (review 2, finding 3)", () => {
  it("the largest call the config allows: 3,000 facts of 2,000 letters, a card of 1,000 who values, in one pass", () => {
    const n = 100 * 30;
    const big = closeFacts(
      Array.from({ length: n }, (_, i) => ({
        id: `s${i}`,
        record_id: null,
        grp: i % 10 === 0 ? "~people" : "org",
        label: "Kuruluş",
        body: `Örnek${i} kelime${i % 97} ${"Örnek Mobilya ofis mobilyası yapar. ".repeat(60)}`,
        sensitivity: i % 7 === 0 ? 3 : 2,
      })),
      2000,
    );
    const card: CompanyCard = {
      title: null,
      tags: [],
      groups: [
        {
          key: "who",
          fields: Array.from({ length: 1000 }, (_, i) => ({
            label: `L${i}`,
            value: `Örnek Kişi${i} genel müdür`,
            state: "found" as const,
          })),
        },
      ],
      voice: null,
      for_us: [],
    };
    const refs = big
      .filter((f) => f.grp !== "~people" && f.sensitivity < 3)
      .slice(0, 100)
      .map((f) => f.ref);
    const labels = (Object.entries(config.labels) as [string, string[]][]).flatMap(([g, ls]) =>
      ls.map((l) => field(g, l, "Örnek Mobilya ofis mobilyası yapar", refs)),
    );
    const reply = JSON.stringify({
      title: { text: "Örnek Mobilya", refs },
      tags: Array.from({ length: 20 }, (_, i) => ({ text: `mobilya ${i}`, refs })),
      fields: labels,
      voice: { text: "Örnek Mobilya ofis mobilyası yapar.", refs },
      pack: "mobilya",
    });
    const t0 = performance.now();
    expect(closeLevel(big, card)).toBe(3);
    const request = closeRequest({
      brainName: "Örnek Mobilya",
      card,
      facts: big,
      packs: [],
      config,
      draw: () => "kxq",
    });
    const r = readClose(reply, big, PACKS, config, card);
    const m = mergeFound(
      card,
      r ?? { title: null, tags: [], fields: [], voice: null },
      config.tagsMax,
    );
    const ms = performance.now() - t0;
    expect(request.length).toBeGreaterThan(n * 1000);
    expect(r?.title).toBe("Örnek Mobilya");
    // Every part cites 100 clean facts: every label of every group is kept.
    expect(r?.fields).toHaveLength(labels.length);
    expect(m).not.toBe("unreadable");
    expect(ms).toBeLessThan(3000);
  });
});
