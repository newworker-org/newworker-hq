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
  closeHandover,
  closeLevel,
  closeRequest,
  mergeFound,
  readClose,
} from "../src/work/close-rules.js";
import { givenHost, givenSite, hostOf, standing } from "../src/work/site-rules.js";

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
    expect(r?.fields).toEqual([{ group: "who", label: "Kuruluş", value: "1998", refs: ["a1"] }]);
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
    expect(r?.fields).toEqual([{ group: "shape", label: "Ciro", value: "2.500 TL", refs: ["a3"] }]);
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
    expect(read({ pack: { name: "mobilya", refs: ["F6"] } })?.pack).toBe("mobilya");
    expect(read({ pack: { name: "uzay", refs: ["F6"] } })?.pack).toBeNull();
    // A bare name names no fact (review, finding 7).
    expect(read({ pack: "mobilya" })?.pack).toBeNull();
    expect(read({ pack: "mobilya" })?.droppedWhy.no_refs).toBe(1);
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
    expect(
      readClose('```json\n{"pack": {"name": "mobilya", "refs": ["F1"]}}\n```', facts, PACKS, config)
        ?.pack,
    ).toBe("mobilya");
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
      "F1 [dosya] Örnek Mobilya 1998",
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

  it("names the facts a found value cites (CardField.claims, at most 5), and drops an old list with the old value", () => {
    const a = "00000000-0000-4000-8000-0000000000a1";
    const b = "00000000-0000-4000-8000-0000000000b2";
    const withOld: CompanyCard = {
      ...stored,
      groups: [
        {
          key: "who",
          fields: [{ label: "Web sitesi", value: "eski", state: "found", claims: [b] }],
        },
      ],
    };
    const m = mergeFound(
      withOld,
      {
        title: null,
        tags: [],
        voice: null,
        fields: [
          { group: "who", label: "Web sitesi", value: "yeni", refs: [] },
          { group: "shape", label: "Ciro", value: "Örnek", refs: [a, a, "not-an-id", b, b] },
          {
            group: "what",
            label: "Ürün",
            value: "Örnek",
            refs: Array.from({ length: 7 }, (_, i) => `00000000-0000-4000-8000-00000000000${i}`),
          },
        ],
      },
      12,
    );
    if (m === "unreadable") throw new Error("unreadable");
    const of = (key: string) => m.card.groups.find((g) => g.key === key)?.fields[0];
    expect(of("who")).toEqual({ label: "Web sitesi", value: "yeni", state: "found" });
    expect(of("shape")?.claims).toEqual([a, b]);
    expect(of("what")?.claims).toHaveLength(5);
  });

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
    // A title this close kept replaces a found one; tags add to the stored ones (review of R4, finding 2).
    expect(m.card.title).toBe("Örnek Yeni");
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

  it("checks again what an earlier close wrote: what the reply gave again and code refused is removed, what it did not mention stays; ours and confirmed stay (review, finding 2)", () => {
    // The run-2 card: a namesake's title, tags and found fields, beside a person's own values.
    const older: CompanyCard = {
      title: "Örnek Yapı Malzemeleri",
      tags: ["yapı", "İstanbul"],
      groups: [
        {
          key: "who",
          fields: [
            { label: "Kuruluş", value: "2007, İstanbul", state: "found" },
            { label: "Adres", value: "Örnek Sokak", state: "ours" },
            { label: "Sahip", value: "Örnek Kişi", state: "confirmed" },
          ],
        },
        { key: "shape", fields: [{ label: "Çalışan", value: "250 uzman", state: "found" }] },
        { key: "what", fields: [{ label: "Ürün", value: "yapı malzemesi", state: "found" }] },
      ],
      voice: null,
      for_us: [],
    };
    const m = mergeFound(
      older,
      {
        title: null,
        tags: [],
        voice: null,
        fields: [{ group: "what", label: "Ürün", value: "mobilya" }],
        refused: { title: true, tags: ["yapı"], fields: ["who/kuruluş", "who/adres", "who/sahip"] },
      },
      8,
    );
    if (m === "unreadable") throw new Error("unreadable");
    expect(m.card.title).toBeNull();
    expect(m.card.tags).toEqual(["İstanbul"]);
    expect(m.card.groups.find((g) => g.key === "who")?.fields).toEqual([
      { label: "Adres", value: "Örnek Sokak", state: "ours" },
      { label: "Sahip", value: "Örnek Kişi", state: "confirmed" },
    ]);
    // Çalışan was not mentioned by this close: it stays.
    expect(m.card.groups.find((g) => g.key === "shape")?.fields).toEqual([
      { label: "Çalışan", value: "250 uzman", state: "found" },
    ]);
    expect(m.card.groups.find((g) => g.key === "what")?.fields).toEqual([
      { label: "Ürün", value: "mobilya", state: "found" },
    ]);
    // readClose names what it refused of what the reply gave; it counts nothing for what the reply left out.
    const r = readClose(
      JSON.stringify({
        title: { text: "Örnek Yapı Malzemeleri", refs: [] },
        fields: [
          field("what", "Ürün", "ofis mobilyası", ["F6"]),
          field("shape", "Çalışan", "250 uzman", ["F99"]),
        ],
        tags: [{ text: "Yapı", refs: ["F99"] }],
      }),
      facts,
      PACKS,
      config,
      older,
    );
    expect(r?.refused).toEqual({ title: true, tags: ["yapı"], fields: ["shape/çalışan"] });
    expect(r?.droppedWhy.no_refs).toBe(3);
    const text = closeRequest({
      brainName: "Örnek",
      card: older,
      facts,
      packs: [],
      config,
      draw: () => "kxq",
    });
    expect(text).toContain("title: Örnek Yapı Malzemeleri [found]");
    expect(text).toContain("tag: İstanbul [found]");
    expect(text).toContain("One whose facts no longer hold it is removed.");
  });

  it("F7.5: a tag a person added is sent as theirs, and the merge keeps it and leaves out a tag a person removed", () => {
    const card = {
      title: null,
      tags: ["Örnek Bizim", "Örnek Bulunan"],
      tags_ours: ["Örnek Bizim"],
      tags_gone: ["örnek silinen"],
      groups: [],
      voice: null,
      for_us: [],
    };
    const text = closeRequest({
      brainName: "Örnek",
      card,
      facts: [],
      packs: [],
      config: readCloseConfig(),
      draw: () => "kxq",
    });
    expect(text).toContain("tag: Örnek Bizim [ours]");
    expect(text).toContain("tag: Örnek Bulunan [found]");
    const m = mergeFound(
      card,
      {
        title: null,
        tags: ["Örnek Silinen", "Örnek Yeni"],
        fields: [],
        voice: null,
        refused: { title: false, tags: ["örnek bizim", "örnek bulunan"], fields: [] },
      },
      8,
    );
    if (m === "unreadable") throw new Error("unreadable");
    expect(m.card.tags).toEqual(["Örnek Bizim", "Örnek Yeni"]);
    expect(m.card.tags_ours).toEqual(["Örnek Bizim"]);
    expect(m.card.tags_gone).toEqual(["örnek silinen"]);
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
      'Answer with JSON only:\n{"title": {"text": "...", "refs": ["F1"]}, "tags": [{"text": "...", "refs": ["F2"]}],\n "fields": [{"group": "shape", "label": "...", "value": "...", "refs": ["F3"]}],\n "voice": {"text": "...", "refs": ["F4"]}, "pack": {"name": "...", "refs": ["F5"]}}',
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
      pack: { name: "mobilya", refs },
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

// ---------- brief R4: a site found by the company's name, the handover's words, the drops by reason ----------

describe("a site found by name (brief R4, item 1)", () => {
  const SITE = "https://ornek-deneme.example/hakkimizda";
  const sources = [
    { id: "up", origin: "upload", url: null },
    { id: "web", origin: "crawl", url: SITE },
  ];
  const rows = [
    ...Array.from({ length: 6 }, (_, i) => ({
      id: `u${i + 1}`,
      record_id: "up",
      grp: "org",
      label: "Kuruluş",
      body: `Örnek Deneme A.Ş. dosya bilgisi ${i + 1}.`,
      sensitivity: 1,
    })),
    ...Array.from({ length: 4 }, (_, i) => ({
      id: `w${i + 1}`,
      record_id: "web",
      grp: "org",
      label: "Kuruluş",
      body: `Örnek Deneme sitesi bilgisi ${i + 1}.`,
      sensitivity: 1,
    })),
  ];
  const webLabel = config.webLabel;
  const cardWith = (value: string, state: "ours" | "confirmed" | "found"): CompanyCard => ({
    title: null,
    tags: [],
    groups: [{ key: "who", fields: [{ label: webLabel, value, state }] }],
    voice: null,
    for_us: [],
  });
  // F1..F6 the uploaded facts, F7..F10 the crawl facts.
  const reply = {
    title: { text: "Örnek Deneme", refs: ["F7", "F8"] },
    tags: [],
    fields: [
      { group: "what", label: "Ürün", value: "site bilgisi", refs: ["F7", "F9"] },
      { group: "what", label: "Hizmet", value: "dosya bilgisi", refs: ["F1", "F10"] },
    ],
    voice: null,
    pack: null,
  };
  const close = (card: CompanyCard | null) => {
    const f = closeFacts(rows, 400, sources, givenSite(card, config));
    return readClose(JSON.stringify(reply), f, [], config, card);
  };

  it("the web label is read from config/close.yaml by its key, and must be a who label (review, finding 5)", () => {
    expect(webLabel).toBe("Web sitesi");
    expect(config.labels.who).toContain(webLabel);
    const text = readFileSync(CLOSE_FILE, "utf8");
    expect(() =>
      parseCloseConfig(text.replace("web_label: Web sitesi", "web_label: Site")),
    ).toThrow(/web_label/);
    // A second who label with "web" in it, or a renamed web label, breaks nothing.
    const renamed = parseCloseConfig(
      text
        .replace("web_label: Web sitesi", "web_label: İnternet sitesi")
        .replace("Web sitesi, Bağlantılar", "İnternet sitesi, Bağlantılar, Web'de görünürlük"),
    );
    expect(renamed.webLabel).toBe("İnternet sitesi");
    const card: CompanyCard = {
      title: null,
      tags: [],
      groups: [
        {
          key: "who",
          fields: [{ label: "İnternet sitesi", value: "ornek-deneme.example", state: "ours" }],
        },
      ],
      voice: null,
      for_us: [],
    };
    expect(givenHost(card, renamed)).toBe("ornek-deneme.example");
    expect(givenHost(card, config)).toBeNull();
  });

  it("(a) no web address: a part citing only the crawl facts is dropped as unconfirmed_site", () => {
    const r = close(null);
    expect(r?.title).toBeNull();
    expect(r?.fields.map((f) => f.label)).toEqual(["Hizmet"]);
    expect(r?.dropped).toBe(2);
    expect(r?.droppedWhy.unconfirmed_site).toBe(2);
    // A found web field is no address a person gave.
    expect(close(cardWith("ornek-deneme.example", "found"))?.droppedWhy.unconfirmed_site).toBe(2);
  });

  it("(b) the address given, ours or confirmed: the same reply keeps all three", () => {
    for (const state of ["ours", "confirmed"] as const) {
      const r = close(cardWith("ornek-deneme.example", state));
      expect(r?.title).toBe("Örnek Deneme");
      expect(r?.fields.map((f) => f.label)).toEqual(["Ürün", "Hizmet"]);
      expect(r?.dropped).toBe(0);
    }
  });

  it("(c) www. and a subdomain of the given host count as given; a longer name does not", () => {
    const given = givenSite(cardWith("https://www.ornek-deneme.example/", "ours"), config);
    expect(given).toEqual({ host: "ornek-deneme.example", path: null });
    expect(standing("crawl", "https://www.ornek-deneme.example/a", given)).toBe("given");
    expect(standing("lookup", "https://bilgi.ornek-deneme.example", given)).toBe("given");
    expect(standing("crawl", "https://ornek-deneme-insaat.example", given)).toBe("unconfirmed");
    expect(standing("crawl", "https://xornek-deneme.example", given)).toBe("unconfirmed");
    // Lookalikes (review, finding 8): the given name inside another host, and a user part before another host.
    expect(standing("crawl", "https://ornek-deneme.example.evil.example", given)).toBe(
      "unconfirmed",
    );
    expect(standing("crawl", "https://ornek-deneme.example@evil.example", given)).toBe(
      "unconfirmed",
    );
    expect(standing("crawl", "http://ORNEK-DENEME.EXAMPLE:8080/a", given)).toBe("given");
    expect(standing("crawl", SITE, null)).toBe("unconfirmed");
    for (const origin of ["upload", "typed", "import", "share_link"]) {
      expect(standing(origin, SITE, null)).toBe("own");
    }
    expect(hostOf("WWW.Ornek-Deneme.Example.")).toBe("ornek-deneme.example");
    expect(hostOf("bir site değil")).toBeNull();
  });

  it("(e) on a shared platform the given page and the pages under it are given, never the whole host (review, finding 3)", () => {
    expect(config.sharedHosts).toEqual(
      expect.arrayContaining([
        "linkedin.com",
        "instagram.com",
        "facebook.com",
        "x.com",
        "twitter.com",
        "youtube.com",
      ]),
    );
    const at = (value: string) => givenSite(cardWith(value, "ours"), config);
    const li = at("https://www.linkedin.com/company/Ornek-Deneme/");
    expect(li).toEqual({ host: "linkedin.com", path: "/company/ornek-deneme" });
    expect(standing("crawl", "https://linkedin.com/company/ornek-deneme", li)).toBe("given");
    expect(standing("crawl", "https://tr.linkedin.com/company/ornek-deneme/about", li)).toBe(
      "given",
    );
    expect(standing("crawl", "https://www.linkedin.com/company/ornek-yapi", li)).toBe(
      "unconfirmed",
    );
    expect(standing("crawl", "https://www.linkedin.com/company/ornek-deneme-2", li)).toBe(
      "unconfirmed",
    );
    expect(standing("crawl", "https://www.linkedin.com/", li)).toBe("unconfirmed");
    const ig = at("instagram.com/ornekdeneme");
    expect(standing("lookup", "https://www.instagram.com/ornekdeneme/", ig)).toBe("given");
    expect(standing("lookup", "https://www.instagram.com/ornekyapi", ig)).toBe("unconfirmed");
    const gs = at("https://sites.google.com/view/ornek");
    expect(standing("crawl", "https://sites.google.com/view/ornek/iletisim", gs)).toBe("given");
    expect(standing("crawl", "https://sites.google.com/view/ornekyapi", gs)).toBe("unconfirmed");
    expect(standing("crawl", "https://www.google.com/maps/place/ornek", gs)).toBe("unconfirmed");
    // A bare shared host names no company: nothing is given.
    expect(at("https://www.instagram.com/")).toBeNull();
    expect(at("linkedin.com")).toBeNull();
    // An own host keeps its whole site, a path or not.
    expect(at("https://ornek-deneme.example/hakkimizda")).toEqual({
      host: "ornek-deneme.example",
      path: null,
    });
  });

  it("(f) a namesake's numbers and names beside an unrelated file fact are dropped (review, finding 1)", () => {
    // The run-2 shape: the namesake page says when and where it was founded and how many work there.
    const f = closeFacts(
      [
        {
          id: "u",
          record_id: "up",
          grp: "org",
          label: "Kuruluş",
          body: "Örnek Deneme A.Ş. bir yapı firmasıdır.",
          sensitivity: 1,
        },
        {
          id: "w",
          record_id: "web",
          grp: "org",
          label: "Kuruluş",
          body: "Örnek Deneme 2007'de İstanbul'da kuruldu, 250 uzman çalışır.",
          sensitivity: 1,
        },
        {
          id: "u2",
          record_id: "up",
          grp: "org",
          label: "Kuruluş",
          body: "Örnek Deneme 2007'de İstanbul'da kuruldu.",
          sensitivity: 1,
        },
      ],
      400,
      sources,
      null,
    );
    const r = readClose(
      JSON.stringify({
        title: null,
        tags: [{ text: "İstanbul", refs: ["F2", "F1"] }],
        fields: [
          { group: "who", label: "Kuruluş", value: "2007, İstanbul", refs: ["F2", "F1"] },
          { group: "shape", label: "Çalışan", value: "250 uzman", refs: ["F2", "F1"] },
          { group: "what", label: "Ürün", value: "yapı işleri", refs: ["F2", "F1"] },
          // A file fact that says the same carries the same value.
          { group: "who", label: "Adres", value: "İstanbul, 2007", refs: ["F2", "F3"] },
        ],
        voice: { text: "250 uzman çalışır", refs: ["F2", "F1"] },
        pack: null,
      }),
      f,
      [],
      config,
    );
    expect(r?.fields.map((x) => x.label)).toEqual(["Ürün", "Adres"]);
    expect(r?.tags).toEqual([]);
    expect(r?.voice).toBeNull();
    expect(r?.droppedWhy.unconfirmed_site).toBe(4);
    expect(r?.dropped).toBe(4);
  });

  it("(g) a pack resting only on a site found by name is dropped; one a file fact holds is kept (review, finding 7)", () => {
    const f = closeFacts(rows, 400, sources, null);
    const pick = (refs: string[]) =>
      readClose(JSON.stringify({ pack: { name: "uretim", refs } }), f, ["uretim"], config);
    expect(pick(["F7", "F8"])?.pack).toBeNull();
    expect(pick(["F7", "F8"])?.droppedWhy.unconfirmed_site).toBe(1);
    expect(pick(["F1"])?.pack).toBe("uretim");
    expect(pick(["F7", "F8"].map(() => "F1"))?.pack).toBe("uretim");
    const request = closeRequest({
      brainName: "Örnek",
      card: null,
      facts: f,
      packs: [],
      config,
      draw: () => "kxq",
    });
    expect(request).toContain('Give the pack as {"name": "...", "refs": ["F5"]}');
  });

  it("(d) the request's fact lines carry the three tags, and one line says what the site tag means", () => {
    // The uploaded facts, the crawl facts at the given host, and one fact of a page at another host.
    const f = closeFacts(
      [...rows, { ...(rows[0] as (typeof rows)[number]), id: "o1", record_id: "other" }],
      400,
      [...sources, { id: "other", origin: "lookup", url: "https://ornek-deneme-insaat.example" }],
      { host: "ornek-deneme.example", path: null },
    );
    const text = closeRequest({
      brainName: "Örnek Deneme A.Ş.",
      card: null,
      facts: f,
      packs: [],
      config,
      draw: () => "kxq",
    });
    const start = text.indexOf("=== DATA kxq ===");
    expect(text).toContain("F1 [dosya] Örnek Deneme A.Ş. dosya bilgisi 1.");
    expect(text).toContain("F7 [verilen site] Örnek Deneme sitesi bilgisi 1.");
    expect(text).toContain(
      "F11 [ad ile bulunan site, doğrulanmadı] Örnek Deneme A.Ş. dosya bilgisi 1.",
    );
    const rule = text.indexOf(
      "Write a number or a name only when a fact of the company's own record or of the given site holds it.",
    );
    expect(text).not.toContain("alone");
    expect(rule).toBeGreaterThan(0);
    expect(rule).toBeLessThan(start);
  });

  it("a fact whose record is missing from the sources stands unconfirmed, never own (review, finding 4)", () => {
    const f = closeFacts(
      [
        { ...(rows[0] as (typeof rows)[number]), record_id: "gone" },
        { ...(rows[0] as (typeof rows)[number]), id: "h", record_id: null },
      ],
      400,
      sources,
      null,
    );
    expect(f.map((x) => x.standing)).toEqual(["unconfirmed", "own"]);
  });

  it("a site's fact a person confirmed counts as given (review, finding 6)", () => {
    const f = closeFacts(rows, 400, sources, null, new Set(["w1", "u1"]));
    expect(f.filter((x) => x.standing === "given").map((x) => x.id)).toEqual(["w1"]);
    expect(f.find((x) => x.id === "u1")?.standing).toBe("own");
    expect(f.filter((x) => x.standing === "unconfirmed")).toHaveLength(3);
  });

  it("at scale: 3,000 facts of 1,000 records sort and tag in one pass", () => {
    const many = Array.from({ length: 3000 }, (_, i) => ({
      id: `m${i}`,
      record_id: `r${i % 1000}`,
      grp: "org",
      label: "Kuruluş",
      body: "Örnek bilgi.",
      sensitivity: 1,
    }));
    const src = Array.from({ length: 1000 }, (_, i) => ({
      id: `r${i}`,
      origin: i % 2 === 0 ? "upload" : "crawl",
      url: i % 2 === 0 ? null : `https://s${i}.ornek-deneme.example`,
    }));
    const t0 = performance.now();
    const f = closeFacts(many, 400, src, null);
    expect(performance.now() - t0).toBeLessThan(500);
    expect(f.filter((x) => x.standing === "unconfirmed")).toHaveLength(1500);
    expect(
      closeFacts(many, 400, src, { host: "ornek-deneme.example", path: null }).every(
        (x) => x.standing !== "unconfirmed",
      ),
    ).toBe(true);
  });
});

describe("the drops by reason (brief R4, item 8)", () => {
  it("one part of each kind gives one of each count", () => {
    const f = closeFacts(
      [
        ...facts.map((x) => ({
          id: x.id,
          record_id: null,
          grp: x.grp,
          label: x.label,
          body: x.text,
          sensitivity: x.sensitivity,
        })),
        {
          id: "w",
          record_id: "web",
          grp: "org",
          label: "Kuruluş",
          body: "Örnek sitesi.",
          sensitivity: 1,
        },
      ],
      400,
      [{ id: "web", origin: "crawl", url: "https://ornek.example" }],
      null,
    );
    const r = readClose(
      JSON.stringify({
        title: null,
        tags: [],
        fields: [
          { group: "what", label: "Ürün", value: "masa", refs: ["F99"] },
          { group: "shape", label: "Çalışan", value: "9.999 kişi", refs: ["F2"] },
          { group: "shape", label: "Tesis", value: "köyde", refs: ["F5"] },
          { group: "what", label: "Hizmet", value: "site", refs: ["F7"] },
          { group: "nowhere", label: "Ürün", value: "masa", refs: ["F1"] },
        ],
        voice: null,
        pack: null,
      }),
      f,
      PACKS,
      config,
    );
    expect(r?.droppedWhy).toEqual({
      no_refs: 1,
      number_not_held: 1,
      private_word: 1,
      unconfirmed_site: 1,
      other: 1,
    });
    expect(r?.dropped).toBe(5);
  });
});

describe("closeHandover (brief R4, item 3)", () => {
  it("says set, kept or none of the pack, and names an edition only when one was asked", () => {
    const none = { edition: 0, asked: false, graded: false };
    expect(closeHandover(4, "none", 0, none)).toBe(
      "Closed: card 4 fields, pack none, 0 groups proposed, edition not asked, grade not queued.",
    );
    expect(closeHandover(4, "kept", 1, none)).toContain(
      "pack kept, 1 groups proposed, edition not asked,",
    );
    expect(closeHandover(4, "set", 0, { edition: 2, asked: true, graded: true })).toBe(
      "Closed: card 4 fields, pack set, 0 groups proposed, edition 2 asked, grade queued.",
    );
  });
});
