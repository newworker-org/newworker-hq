// The pure parts of the review: the eleven counts, the rank of Seni bekleyen, the Sorter's fixed titles.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { queueLine } from "@hq/contracts";
import { describe, expect, it } from "vitest";
import { areasOf, eleven, unreadOf } from "./counts.js";
import { rank, WAITING_MAX } from "./rank.js";
import { APPROVE_ORDER, SORTER_TITLES } from "./words.js";

const guid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const MADE = "2026-12-06T09:00:00Z";
const at = (min: number) =>
  new Date(Date.parse(MADE) + min * 60_000).toISOString().replace(/\.\d+Z$/, "Z");
const BRAIN = { slug: "ornek-lojistik", name: "Örnek Lojistik" };

function line(n: number, rest: Record<string, unknown> = {}) {
  return queueLine.parse({
    id: guid(1000 + n),
    kind: "approve",
    title: SORTER_TITLES.low_confidence,
    state: "open",
    created_at: at(n),
    brain: BRAIN,
    points_at: { type: "claim", id: guid(5000 + n) },
    ...rest,
  });
}

describe("the eleven counts", () => {
  it("reads each kind from its key, a missing key is zero, Okunamayan is a sum", () => {
    const counts = {
      "change:clash": 3,
      "change:new_fact": 40,
      "upload:seen": 7,
      "upload:refused:never_load": 2,
      "upload:refused:too_large": 1,
      "upload:refused:unsupported": 4,
      "file:skipped": 5,
      "file:failed": 1,
      "file:needs_ocr": 2,
      "file:read": 99,
    };
    const got = eleven(counts);
    expect(got.map((k) => k.word)).toEqual([
      "Çelişki",
      "Onaylı bilgiye dokunuyor",
      "Riskli alan",
      "Düşük güven",
      "Güncellenen",
      "Doğrulayan",
      "Kapanan boşluk",
      "Yeni şey",
      "Yeni bilgi",
      "Tekrar",
      "Okunamayan",
    ]);
    expect(got.map((k) => k.n)).toEqual([3, 0, 0, 0, 0, 0, 0, 0, 40, 7, 15]);
    expect(unreadOf(counts)).toBe(15);
    expect(unreadOf({})).toBe(0);
  });

  it("lists the areas that hold live facts, largest first", () => {
    expect(areasOf({ "area:B": 5, "area:I": 9, "area:M": 0, facts: 14 })).toEqual([
      { code: "I", n: 9 },
      { code: "B", n: 5 },
    ]);
  });
});

describe("the Sorter's fixed titles", () => {
  it("are the ones work/sorter-rules.ts writes", () => {
    const source = readFileSync(
      join(__dirname, "../../../../services/access/src/work/sorter-rules.ts"),
      "utf8",
    );
    for (const title of Object.values(SORTER_TITLES)) expect(source).toContain(`"${title}"`);
    expect(Object.values(SORTER_TITLES)).toHaveLength(5);
    expect(APPROVE_ORDER).toEqual([
      "Riskli alan: Para ve kurallar",
      "Riskli alan: İnsanlar",
      "Onaylı bilgiye dokunuyor",
      "Düşük güven",
    ]);
  });
});

describe("rank", () => {
  const G = guid(900);
  const clashes = Array.from({ length: 300 }, (_, i) =>
    line(100 + i, { kind: "clash", title: SORTER_TITLES.clash, group_id: G }),
  );
  const singles = Array.from({ length: 4 }, (_, i) =>
    line(500 + i, { kind: "clash", title: SORTER_TITLES.clash }),
  );
  const titles = [
    SORTER_TITLES.low_confidence,
    SORTER_TITLES.touches_confirmed,
    SORTER_TITLES.area_people,
    SORTER_TITLES.area_money,
  ];
  const approves = Array.from({ length: 30 }, (_, i) => line(600 + i, { title: titles[i % 4] }));

  it("gives the group as one line first, then the single clashes, then the rest by title", () => {
    const rows = rank([...clashes, ...singles], approves, MADE);
    // 1 group + 4 single clashes + 30 approve items, before the cut
    expect(rows).toHaveLength(35);
    const shown = rows.slice(0, WAITING_MAX);
    expect(shown).toHaveLength(10);
    expect(shown[0]).toMatchObject({ type: "group", id: G });
    expect((shown[0] as { lines: unknown[] }).lines).toHaveLength(300);
    expect(shown.slice(1, 5).every((r) => r.type === "line" && r.line.kind === "clash")).toBe(true);
    const titlesShown = shown.slice(5).map((r) => (r.type === "line" ? r.line.title : ""));
    expect(titlesShown).toEqual(Array(5).fill(SORTER_TITLES.area_money));
  });

  it("ranks the approve items by title, then newest first", () => {
    const rows = rank(
      [],
      [
        line(1, { title: SORTER_TITLES.low_confidence }),
        line(2, { title: "Başka bir başlık" }),
        line(3, { title: SORTER_TITLES.touches_confirmed }),
        line(4, { title: SORTER_TITLES.area_people }),
        line(5, { title: SORTER_TITLES.area_money }),
        line(6, { title: SORTER_TITLES.area_money }),
      ],
      MADE,
    );
    expect(rows.map((r) => (r.type === "line" ? Number(r.line.id.slice(-4)) - 1000 : 0))).toEqual([
      6, 5, 4, 3, 1, 2,
    ]);
  });

  it("ranks packed titles (a fact's short line, then its area) by their area: money first", () => {
    const pack = (short: string, area: string) => `${short}\u001f${area}`;
    const rows = rank(
      [],
      [
        line(1, { title: pack("Örnek düşük", SORTER_TITLES.low_confidence) }),
        line(2, { title: pack("Örnek başka", "Başka bir başlık") }),
        line(3, { title: pack("Örnek onaylı", SORTER_TITLES.touches_confirmed) }),
        line(4, { title: pack("Örnek kişi", SORTER_TITLES.area_people) }),
        line(5, { title: pack("Örnek para", SORTER_TITLES.area_money) }),
        line(6, { title: SORTER_TITLES.area_money }),
      ],
      MADE,
    );
    expect(rows.map((r) => (r.type === "line" ? Number(r.line.id.slice(-4)) - 1000 : 0))).toEqual([
      6, 5, 4, 3, 1, 2,
    ]);
  });

  it("leaves out an item older than the drop, and an item that points at a change set", () => {
    const rows = rank(
      [line(-5, { kind: "clash", title: SORTER_TITLES.clash })],
      [line(1), line(2, { points_at: { type: "change_set", id: guid(77) } }), line(-1)],
      MADE,
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ type: "line" });
  });

  it("puts the group with the most loaded items first", () => {
    const H = guid(901);
    const rows = rank(
      [
        ...Array.from({ length: 3 }, (_, i) => line(10 + i, { kind: "clash", group_id: H })),
        ...Array.from({ length: 5 }, (_, i) => line(20 + i, { kind: "clash", group_id: G })),
      ],
      [],
      MADE,
    );
    expect(rows.map((r) => (r.type === "group" ? r.id : ""))).toEqual([G, H]);
  });
});
