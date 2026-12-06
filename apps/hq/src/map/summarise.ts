// The summed view of a Brain: each area draws at most HUBS_PER_AREA things, most bilgi first, and
// one rest ball stands for all the others (design rule 7: count first, top things, the rest as a
// count). Pure, no chance. It runs in the client on the reply as it is, so the contract is the same.

import type { MapReply, MapThing } from "./types.js";

/** The most things one area draws. (call) */
export const HUBS_PER_AREA = 100;

export type SummedThing = MapThing & { rest?: number };
export type SummedMap = Omit<MapReply, "things"> & { things: SummedThing[] };

const order = (a: MapThing, b: MapThing) =>
  b.claims - a.claims ||
  (a.name < b.name ? -1 : a.name > b.name ? 1 : 0) ||
  (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** The id of the ball that stands for the rest of an area. */
export const restId = (code: string) => `rest:${code}`;

export function summarise(map: MapReply): SummedMap {
  const known = new Set(map.sections.map((s) => s.code));
  const byArea = new Map<string, MapThing[]>();
  for (const t of map.things) {
    if (!known.has(t.section_code)) continue;
    const list = byArea.get(t.section_code);
    if (list) list.push(t);
    else byArea.set(t.section_code, [t]);
  }
  let over = false;
  for (const list of byArea.values()) if (list.length > HUBS_PER_AREA) over = true;
  if (!over) return map;

  const things: SummedThing[] = [];
  const endOf = new Map<string, string>();
  for (const code of [...byArea.keys()].sort()) {
    const list = byArea.get(code) as MapThing[];
    if (list.length <= HUBS_PER_AREA) {
      for (const t of [...list].sort(order)) {
        things.push(t);
        endOf.set(t.id, t.id);
      }
      continue;
    }
    const sorted = [...list].sort(order);
    const kept = sorted.slice(0, HUBS_PER_AREA);
    const left = sorted.slice(HUBS_PER_AREA);
    const rid = restId(code);
    let claims = 0;
    let latest: string | null = null;
    for (const t of left) {
      claims += t.claims;
      if (t.latest_at && (latest === null || t.latest_at > latest)) latest = t.latest_at;
      endOf.set(t.id, rid);
    }
    for (const t of kept) {
      things.push(t);
      endOf.set(t.id, t.id);
    }
    things.push({
      id: rid,
      name: `${left.length.toLocaleString("tr-TR")} alt grup daha`,
      section_code: code,
      kind: "rest",
      claims,
      latest_at: latest,
      rest: left.length,
    });
  }

  const sum = new Map<string, { a: string; b: string; n: number }>();
  for (const t of map.ties) {
    const x = endOf.get(t.a);
    const y = endOf.get(t.b);
    if (x === undefined || y === undefined || x === y) continue;
    const a = x < y ? x : y;
    const b = x < y ? y : x;
    const key = `${a}\u0000${b}`;
    const had = sum.get(key);
    if (had) had.n += t.n;
    else sum.set(key, { a, b, n: t.n });
  }
  const ties = [...sum.values()].sort((p, q) =>
    p.a < q.a ? -1 : p.a > q.a ? 1 : p.b < q.b ? -1 : p.b > q.b ? 1 : 0,
  );

  return { ...map, things, ties };
}
