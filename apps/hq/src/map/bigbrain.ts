// A Brain of any size with unique ids, for the tests of the Map at scale (never shipped).

import type { MapReply } from "./types.js";

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

/** A big Brain with unique ids: a chain of ties inside each area, one tie across areas every 50. */
export function bigBrain(areas: number, perArea: number): MapReply {
  const sections = Array.from({ length: areas }, (_, a) => ({
    code: `S${a}`,
    name: `Örnek alan ${a + 1}`,
    color: "data",
    pos: a + 1,
    us_only: false,
    claims: 0,
    holes: 0,
  }));
  const things = sections.flatMap((s, a) =>
    Array.from({ length: perArea }, (_, j) => {
      const i = a * perArea + j;
      return {
        id: uuid(a * 1_000_000 + j),
        name: `Örnek şey ${a}-${j}`,
        section_code: s.code,
        kind: "thing",
        claims: i % 500 === 499 ? 5000 : (i * 37) % 200,
        latest_at: null,
      };
    }),
  );
  const ties: MapReply["ties"] = [];
  const pair = (x: string, y: string) => (x < y ? { a: x, b: y, n: 1 } : { a: y, b: x, n: 1 });
  for (let i = 1; i < things.length; i++) {
    const t = things[i] as (typeof things)[number];
    const p = things[i - 1] as (typeof things)[number];
    if (t.section_code === p.section_code) ties.push(pair(p.id, t.id));
    if (i % 50 === 0 && areas > 1) {
      const o = things[(i + perArea) % things.length] as (typeof things)[number];
      if (o.section_code !== t.section_code) ties.push(pair(t.id, o.id));
    }
  }
  const seen = new Set<string>();
  const unique = ties.filter((t) => !seen.has(`${t.a}${t.b}`) && seen.add(`${t.a}${t.b}`));
  return {
    brain: { slug: "ornek", name: "Örnek", kind: "company", phase: "P2" },
    sections,
    things,
    ties: unique,
    holes: [],
    total: { claims: 0, ties: unique.length, holes: 0 },
  };
}
