// The summed view of a Brain: each area draws at most HUBS_PER_AREA things, most bilgi first, and
// one rest ball stands for all the others (design rule 7: count first, top things, the rest as a
// count). Pure, no chance. It runs in the client on the reply as it is, so the contract is the same.

import type { MapReply, MapThing } from "./types.js";

/** The most things one area draws. (call) */
export const HUBS_PER_AREA = 50;

export type SummedThing = MapThing & { rest?: number };
export type SummedMap = Omit<MapReply, "things"> & { things: SummedThing[] };
const order = (a: MapThing, b: MapThing) =>
  b.claims - a.claims ||
  (a.name < b.name ? -1 : a.name > b.name ? 1 : 0) ||
  (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/**
 * T8-4 (page 8): the things the read only counts and does not list, "aday" (candidates) on the screen. 0 when the read
 * sends no count per area.
 */
export function candidatesOf(map: MapReply): number {
  if (!map.sections.every((s) => s.things !== undefined)) return 0;
  return Math.max(0, map.sections.reduce((n, s) => n + (s.things ?? 0), 0) - map.things.length);
}

/** What a rest ball stands for, by its name: "aday" for the server's rest (T8-4), "konu" for the client's own cut. */
export const restWord = (name: string) => (name.endsWith(" aday") ? "aday" : "konu");

/** The id of the ball that stands for the rest of an area. */
export const restId = (code: string) => `rest:${code}`;

/** A reply that carries the server's rest: the rest balls and ties are built from it, nothing is summed again. */
function fromServer(map: MapReply): SummedMap {
  const known = new Set(map.sections.map((s) => s.code));
  const things: SummedThing[] = [];
  const listed = new Map<string, MapThing[]>();
  for (const t of map.things) {
    if (!known.has(t.section_code)) continue;
    const list = listed.get(t.section_code);
    if (list) list.push(t);
    else listed.set(t.section_code, [t]);
  }
  const balls = new Set<string>();
  for (const code of [...known].sort()) {
    for (const t of listed.get(code) ?? []) things.push(t);
    const rest = map.sections.find((s) => s.code === code)?.rest;
    if (!rest || rest.things <= 0) continue;
    balls.add(restId(code));
    things.push({
      id: restId(code),
      // T8-4 (page 8): what the read only counts is mostly candidates, things with too few signs for a ball.
      name: `+${rest.things.toLocaleString("tr-TR")} aday`,
      section_code: code,
      kind: "rest",
      claims: rest.claims,
      latest_at: null,
      rest: rest.things,
    });
  }
  const sum = new Map<string, { a: string; b: string; n: number }>();
  const drawn = new Set(things.map((t) => t.id));
  const add = (x: string, y: string, n: number) => {
    if (x === y || !drawn.has(x) || !drawn.has(y)) return;
    const a = x < y ? x : y;
    const b = x < y ? y : x;
    const key = `${a}\u0000${b}`;
    const had = sum.get(key);
    if (had) had.n += n;
    else sum.set(key, { a, b, n });
  };
  for (const t of map.ties) add(t.a, t.b, t.n);
  for (const t of map.rest_ties ?? []) add(t.a, restId(t.section_code), t.n);
  const ties = [...sum.values()].sort((p, q) =>
    p.a < q.a ? -1 : p.a > q.a ? 1 : p.b < q.b ? -1 : p.b > q.b ? 1 : 0,
  );
  return { ...map, things, ties };
}

export function summarise(input: MapReply): SummedMap {
  const map = input;
  if (map.rest_ties !== undefined || map.sections.some((s) => s.rest !== undefined)) {
    return fromServer(map);
  }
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
    // Güven: the rest's checked facts, summed only when every one of them carries its count.
    let checked: number | undefined = 0;
    // Dikkat: the rest's waiting counts, summed only when every one of them carries its numbers.
    let attention: MapThing["attention"] | undefined = { open: 0, clash: 0, unconfirmed: 0 };
    for (const t of left) {
      claims += t.claims;
      attention =
        attention && t.attention
          ? {
              open: attention.open + t.attention.open,
              clash: attention.clash + t.attention.clash,
              unconfirmed: attention.unconfirmed + t.attention.unconfirmed,
            }
          : undefined;
      checked = checked === undefined || t.checked === undefined ? undefined : checked + t.checked;
      if (t.latest_at && (latest === null || t.latest_at > latest)) latest = t.latest_at;
      endOf.set(t.id, rid);
    }
    for (const t of kept) {
      things.push(t);
      endOf.set(t.id, t.id);
    }
    things.push({
      id: rid,
      name: `+${left.length.toLocaleString("tr-TR")} konu`,
      section_code: code,
      kind: "rest",
      claims,
      latest_at: latest,
      ...(checked === undefined ? {} : { checked }),
      ...(attention === undefined ? {} : { attention }),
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
