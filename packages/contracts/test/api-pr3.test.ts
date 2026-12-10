// Contract PR 3 (task G6): the shapes this contract adds. One block for each change that has a shape.
import { describe, expect, it } from "vitest";
import {
  brainCard,
  claimSheet,
  countsReply,
  fileLine,
  MAP_PER_AREA_DEFAULT,
  MAP_PER_AREA_MAX,
  mapQuery,
  mapReply,
  PII_KINDS,
  PII_PLACEHOLDER,
  piiPlaceholder,
  piiSpan,
  piiSpans,
  privacyBody,
  privacyReply,
  queueLine,
  queueReply,
  REASON_CODES,
  RECORD_SHEET_FIRST,
  recordPagesQuery,
  recordPagesReply,
  recordSheet,
  STORAGE_ALLOWANCE_BYTES,
  STORAGE_LEVELS,
  STORAGE_WARN_SHARE,
  storageLevel,
  storageReply,
  TALLY_KEYS,
  THING_SHEET_CLAIMS,
  teamLine,
  thingClaimsQuery,
  thingClaimsReply,
  thingSheet,
} from "../src/index.js";

const id = (n: number) => `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`;

describe("the sheets (change 5)", () => {
  const claim = {
    id: id(1),
    kind: "fact",
    short: "Örnek kısa",
    body: "Örnek metin",
    state: "live",
    trust: "checked",
    section_code: "B",
    true_from: null,
    true_to: null,
    quote: null,
    passage: null,
    source: null,
    check_verdict: null,
    marks: 0,
  };
  it("a fact sheet of before the change still parses, and one with the new fields too", () => {
    expect(claimSheet.safeParse({ claim }).success).toBe(true);
    const more = {
      ...claim,
      origin: "hand",
      replaces: id(2),
      replaced_by: null,
      about: { id: id(3), name: "Örnek Ltd" },
      passage: {
        id: id(4),
        page: 1,
        body: "Örnek: 0212 000 00 00",
        context: null,
        pii: [{ kind: "phone", start: 7, end: 21 }],
      },
    };
    expect(claimSheet.safeParse({ claim: more }).success).toBe(true);
    expect(claimSheet.safeParse({ claim: { ...more, origin: "robot" } }).success).toBe(false);
    expect(
      claimSheet.safeParse({ claim: { ...more, about: { id: "x", name: "y" } } }).success,
    ).toBe(false);
    expect(
      claimSheet.safeParse({
        claim: { ...more, passage: { ...more.passage, pii: [{ kind: "name", start: 0, end: 1 }] } },
      }).success,
    ).toBe(false);
  });
  it("a source sheet carries the spans of each page", () => {
    const record = {
      id: id(5),
      title: "Örnek teklif",
      kind: "file",
      state: "read",
      url: null,
      path: null,
      doc_date: null,
      claims: [],
      pages: [{ page: 1, text: "Örnek" }],
    };
    expect(recordSheet.safeParse({ record }).success).toBe(true);
    const spans = [{ kind: "email", start: 0, end: 5 }];
    expect(
      recordSheet.safeParse({
        record: { ...record, pages: [{ page: 1, text: "Örnek", pii: spans }] },
      }).success,
    ).toBe(true);
    expect(
      recordSheet.safeParse({
        record: {
          ...record,
          pages: [{ page: 1, text: "Örnek", pii: [{ kind: "email", start: 3, end: 3 }] }],
        },
      }).success,
    ).toBe(false);
  });
});

describe("bounded reads of the sheets and the queue (change 6)", () => {
  it("has the two first-page sizes", () => {
    expect(THING_SHEET_CLAIMS).toBe(200);
    expect(RECORD_SHEET_FIRST).toBe(500);
  });
  it("the rest of a thing's facts: a cursor and a limit of 1 to 200", () => {
    expect(thingClaimsQuery.parse({})).toEqual({ limit: 200 });
    expect(thingClaimsQuery.safeParse({ after: "abc.def", limit: "200" }).success).toBe(true);
    expect(thingClaimsQuery.safeParse({ limit: "0" }).success).toBe(false);
    expect(thingClaimsQuery.safeParse({ limit: "201" }).success).toBe(false);
    expect(thingClaimsQuery.safeParse({ after: "has space" }).success).toBe(false);
    expect(thingClaimsQuery.safeParse({ after: "x".repeat(201) }).success).toBe(false);
    const one = { id: id(1), kind: "fact", short: "Örnek", trust: "checked" };
    expect(thingClaimsReply.safeParse({ claims: [one], next: null }).success).toBe(true);
    expect(thingClaimsReply.safeParse({ claims: Array(201).fill(one), next: null }).success).toBe(
      false,
    );
  });
  it("the rest of a source's text: a cursor and a limit of 1 to 500", () => {
    expect(recordPagesQuery.parse({})).toEqual({ limit: 500 });
    expect(recordPagesQuery.safeParse({ limit: "500" }).success).toBe(true);
    expect(recordPagesQuery.safeParse({ limit: "0" }).success).toBe(false);
    expect(recordPagesQuery.safeParse({ limit: "501" }).success).toBe(false);
    expect(
      recordPagesReply.safeParse({ pages: [{ page: 1, text: "Örnek" }], next: "a1" }).success,
    ).toBe(true);
    expect(recordPagesReply.safeParse({ pages: [], next: "bad cursor" }).success).toBe(false);
  });
  it("the sheets take their cursors as optional fields", () => {
    const thing = {
      thing: {
        id: id(2),
        name: "Örnek",
        type_key: null,
        type_label: null,
        section_code: "B",
        kind: "company",
      },
      claims: [],
      ties: [],
      open_questions: [],
      report: null,
    };
    expect(thingSheet.safeParse(thing).success).toBe(true);
    expect(thingSheet.safeParse({ ...thing, claims_next: "abc" }).success).toBe(true);
    expect(thingSheet.safeParse({ ...thing, claims_next: null }).success).toBe(true);
    expect(thingSheet.safeParse({ ...thing, claims_next: "bad cursor" }).success).toBe(false);
    const rec = {
      id: id(3),
      title: "Örnek",
      kind: "file",
      state: "read",
      url: null,
      path: null,
      doc_date: null,
      claims: [],
      pages: [],
    };
    expect(recordSheet.safeParse({ record: { ...rec, pages_next: "p9" } }).success).toBe(true);
  });
  it("the queue has a total, and a line may name the older facts of a clash", () => {
    const line = {
      id: id(4),
      kind: "clash",
      title: "Çelişki",
      state: "open",
      created_at: "2026-12-06T10:00:00.000Z",
      brain: null,
      points_at: null,
    };
    expect(queueLine.safeParse(line).success).toBe(true);
    expect(queueLine.safeParse({ ...line, other_claim_ids: [id(5), id(6)] }).success).toBe(true);
    expect(queueLine.safeParse({ ...line, other_claim_ids: Array(6).fill(id(5)) }).success).toBe(
      false,
    );
    expect(queueReply.safeParse({ items: [line], next: null }).success).toBe(true);
    expect(queueReply.safeParse({ items: [line], next: null, total: 53 }).success).toBe(true);
    expect(queueReply.safeParse({ items: [], next: null, total: -1 }).success).toBe(false);
  });
});

describe("spot checks on the count line (change 7)", () => {
  const line = { facts: 3, checked: 2, in_clash: 0, latest_at: null };
  it("a count line of before still parses, and one with the spot checks too", () => {
    expect(countsReply.safeParse(line).success).toBe(true);
    expect(countsReply.safeParse({ ...line, spot_right: 4, spot_wrong: 1 }).success).toBe(true);
    expect(countsReply.safeParse({ ...line, spot_right: -1 }).success).toBe(false);
  });
});

describe("a payment card in personal data (change 16)", () => {
  it("a span may be a card, and nothing else is a kind", () => {
    expect(PII_KINDS).toContain("card");
    expect(piiSpan.safeParse({ kind: "card", start: 0, end: 19 }).success).toBe(true);
    expect(piiSpans.safeParse([{ kind: "card", start: 4, end: 23 }]).success).toBe(true);
    expect(piiSpan.safeParse({ kind: "cards", start: 0, end: 19 }).success).toBe(false);
  });
});

describe("the switch that holds back level 3 (change 17)", () => {
  it("the reason held_back stands after brain_archived", () => {
    const at = REASON_CODES.indexOf("brain_archived");
    expect(REASON_CODES[at + 1]).toBe("held_back");
    expect(new Set(REASON_CODES).size).toBe(REASON_CODES.length);
  });
  it("the call takes a boolean and answers it", () => {
    expect(privacyBody.safeParse({ hold_level3: true }).success).toBe(true);
    expect(privacyBody.safeParse({ hold_level3: "yes" }).success).toBe(false);
    expect(privacyBody.safeParse({}).success).toBe(false);
    expect(privacyReply.safeParse({ hold_level3: false }).success).toBe(true);
  });
  it("a Brain card may carry the switch", () => {
    const card = {
      id: id(1),
      kind: "company",
      slug: "ornek-a",
      name: "Örnek A",
      state: "target",
      life: "active",
      sector: null,
      phase: "P0",
      next_meeting: null,
      claims: 0,
      gaps: 0,
      updated_at: "2026-12-06T10:00:00.000Z",
    };
    expect(brainCard.safeParse(card).success).toBe(true);
    expect(brainCard.safeParse({ ...card, hold_level3: true }).success).toBe(true);
    expect(brainCard.safeParse({ ...card, hold_level3: "no" }).success).toBe(false);
  });
});

describe("masking identifiers before a send (change 18)", () => {
  it("a placeholder of every kind reads back as the kind and the number it was made from", () => {
    for (const kind of PII_KINDS) {
      for (const n of [1, 9, 10, 99, 1234, 9999]) {
        const text = `Örnek ${piiPlaceholder(kind, n)} sonu`;
        const found = [...text.matchAll(PII_PLACEHOLDER)];
        expect(found).toHaveLength(1);
        expect(found[0]?.[1]).toBe(kind);
        expect(found[0]?.[2]).toBe(String(n));
      }
    }
  });
  it("n 0 and n 10000 are refused, and so is a kind that does not exist", () => {
    expect(() => piiPlaceholder("phone", 0)).toThrow();
    expect(() => piiPlaceholder("phone", 10000)).toThrow();
    expect(() => piiPlaceholder("phone", 1.5)).toThrow();
    expect(() => piiPlaceholder("name" as never, 1)).toThrow();
    expect("[[phone-0]] [[phone-10000]] [[phone-01]] [[name-1]]".match(PII_PLACEHOLDER)).toBeNull();
  });
  it("finds many in one text, and a placeholder that was not sent is still plain text", () => {
    const text = "[[iban-1]] ve [[iban-2]], [[card-1]] ile [[phone-1]]";
    expect(text.match(PII_PLACEHOLDER)).toEqual([
      "[[iban-1]]",
      "[[iban-2]]",
      "[[card-1]]",
      "[[phone-1]]",
    ]);
    expect(text.replace(PII_PLACEHOLDER, (_all, kind, n) => `<${kind}:${n}>`)).toBe(
      "<iban:1> ve <iban:2>, <card:1> ile <phone:1>",
    );
  });
});

describe("storage (change 20)", () => {
  it("the allowance is 50 GB, the warning 80%, and the key is counted in the Brain", () => {
    expect(STORAGE_ALLOWANCE_BYTES).toBe(50_000_000_000);
    expect(STORAGE_WARN_SHARE).toBe(0.8);
    expect(STORAGE_LEVELS).toEqual(["ok", "warn", "full"]);
    expect(TALLY_KEYS.find((k) => k.key === "storage:bytes")?.scope).toBe("brain");
  });
  it("the level is ok below 40 GB, warn from 40 GB, full from 50 GB", () => {
    expect(storageLevel(0)).toBe("ok");
    expect(storageLevel(39_999_999_999)).toBe("ok");
    expect(storageLevel(40_000_000_000)).toBe("warn");
    expect(storageLevel(49_999_999_999)).toBe("warn");
    expect(storageLevel(50_000_000_000)).toBe("full");
    expect(storageLevel(60_000_000_000)).toBe("full");
  });
  it("the reply holds the bytes, the allowance and the level", () => {
    const ok = { used_bytes: 1000, allowance_bytes: STORAGE_ALLOWANCE_BYTES, level: "ok" };
    expect(storageReply.safeParse(ok).success).toBe(true);
    expect(storageReply.safeParse({ ...ok, level: "almost" }).success).toBe(false);
    expect(storageReply.safeParse({ ...ok, used_bytes: -1 }).success).toBe(false);
    expect(storageReply.safeParse({ used_bytes: 1 }).success).toBe(false);
  });
});

describe("the Map at scale (A1)", () => {
  const map = {
    brain: { slug: "ornek-a", name: "Örnek A", kind: "company", phase: "P2" },
    sections: [
      {
        code: "B",
        name: "Business",
        color: "#C097E6",
        pos: 1,
        us_only: false,
        claims: 5,
        holes: 1,
      },
    ],
    things: [],
    ties: [],
    holes: [],
    total: { claims: 5, ties: 0, holes: 1 },
  };
  it("per_area is 1 to 200, 100 when left out", () => {
    expect(MAP_PER_AREA_MAX).toBe(200);
    expect(MAP_PER_AREA_DEFAULT).toBe(100);
    expect(mapQuery.parse({})).toEqual({ per_area: 100 });
    expect(mapQuery.parse({ per_area: "200" })).toEqual({ per_area: 200 });
    expect(mapQuery.safeParse({ per_area: "0" }).success).toBe(false);
    expect(mapQuery.safeParse({ per_area: "201" }).success).toBe(false);
    expect(mapQuery.safeParse({ per_area: "x" }).success).toBe(false);
  });
  it("a Map of before still parses, and one with what was left out too", () => {
    expect(mapReply.safeParse(map).success).toBe(true);
    const more = {
      ...map,
      sections: [{ ...map.sections[0], things: 100000, rest: { things: 99900, claims: 4000 } }],
      rest_ties: [
        { a: id(1), section_code: "B", n: 12 },
        { a: "rest:B", section_code: "P", n: 3 },
      ],
    };
    expect(mapReply.safeParse(more).success).toBe(true);
    expect(
      mapReply.safeParse({ ...more, rest_ties: [{ a: "somewhere", section_code: "B", n: 1 }] })
        .success,
    ).toBe(false);
    expect(
      mapReply.safeParse({ ...more, rest_ties: [{ a: id(1), section_code: "B", n: 0 }] }).success,
    ).toBe(false);
  });
});

describe("the waiting state (A3)", () => {
  it("a team line may say how many run and how many wait their turn", () => {
    const team = {
      key: "intake",
      mark: "IN",
      name: "Örnek ekip",
      working: 3,
      waiting_for_person: 1,
      stopped: 0,
    };
    expect(teamLine.safeParse(team).success).toBe(true);
    expect(teamLine.safeParse({ ...team, running: 1, queued: 2 }).success).toBe(true);
    expect(teamLine.safeParse({ ...team, running: -1 }).success).toBe(false);
  });
  it("a Brain card may carry its holes", () => {
    const card = {
      id: id(1),
      kind: "company",
      slug: "ornek-a",
      name: "Örnek A",
      state: "target",
      life: "active",
      sector: null,
      phase: "P0",
      next_meeting: null,
      claims: 0,
      gaps: 0,
      updated_at: "2026-12-06T10:00:00.000Z",
    };
    expect(brainCard.safeParse({ ...card, holes: 12 }).success).toBe(true);
    expect(brainCard.safeParse({ ...card, holes: -1 }).success).toBe(false);
  });
  it("a duplicate file line says seen", () => {
    const line = {
      id: id(2),
      name: "Örnek.pdf",
      state: "read",
      doc_kind: null,
      claims: 0,
      needs_you: false,
    };
    expect(fileLine.safeParse({ ...line, reason: "seen" }).success).toBe(true);
  });
});
