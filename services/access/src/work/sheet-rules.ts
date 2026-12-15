// The rules of a topic's sheet, as code (reports build R4; docs/contracts/data.md, "Reports and outputs"; the reports
// proposal, "The tone", "The sheet", "How a report is made"). Pure: no database, no model. It holds the facts' refs, the
// request text of the two calls, how their replies are read, the checks, the layout of the blocks and the assembled body.
//
// Facts and every model text reach the model only between the fence lines (report-rules.fenced). A ref is `F<n>`; it
// stands for one line of what the sheet is built from (a fact, a dated event, a link, an area's count, a passage, a count
// code read) and for the claim ids behind it. Code checks every line against what the call was given:
//   - a ref the call was not given drops the line or tile;
//   - a number (checkNumbers' rule, numbersHeld of report-rules.ts) that none of the cited lines holds drops it (a tile
//     becomes value null, shown "–");
//   - a word of value (BANNED) drops a line.
// Timeline, links, areas, the İş style's steps and the Yükleme figures are built here from the material, never by the model.

import { REPORT_BLOCK_MIN, type ReportSheet, reportSheet } from "@hq/contracts";
import type { LinkLine, ReportMaterial, SourceKind, ThingLine } from "../data/report-gather.js";
import { fenced, numbersHeld, unfenced } from "./report-rules.js";
import { type ReportTopic, SCOPE_CAP } from "./report-topics.js";

const collapse = (s: string): string => s.replace(/\s+/g, " ").trim();
const chars = (s: string): number => Array.from(s).length;
const DASH = "–";

export type Line = { text: string; claims: string[] };
type Block = ReportSheet["blocks"][number];
type BlockKind = Block["kind"];

// ---------- the tone ----------

/** Words of value (proposal, "The tone"): stems, matched at the start of a word, in Turkish lower case. */
export const BANNED = [
  "güçlü",
  "lider",
  "etkileyici",
  "önemli",
  "başarılı",
  "köklü",
  "öncü",
  "önde gelen",
  "mükemmel",
  "muhteşem",
  "harika",
  "eşsiz",
  "üstün",
  "kaliteli",
] as const;
const BANNED_RE = new RegExp(`(?<![\\p{L}])(?:${BANNED.join("|")})`, "u");

/** The word of value in a text, or null. */
export function bannedWord(text: string): string | null {
  const m = BANNED_RE.exec(text.toLocaleLowerCase("tr"));
  return m ? m[0] : null;
}

/** The longest a headline is (proposal, "The tone"), and the longest a line and a title are. */
export const HEADLINE_MAX = 90;
export const LINE_MAX = 240;
export const TITLE_MAX = 160;

// ---------- the refs ----------

/** What the model is given, as `F<n>` lines: the words it sees and the claim ids behind them (none for a count code read). */
export class Refs {
  private readonly byKey = new Map<string, string>();
  readonly entries = new Map<string, { text: string; claims: string[] }>();

  add(text: string, claims: string[]): string {
    const t = collapse(text);
    const key = `${[...claims].sort().join(",")}|${t}`;
    const had = this.byKey.get(key);
    if (had !== undefined) return had;
    const ref = `F${this.entries.size + 1}`;
    this.byKey.set(key, ref);
    this.entries.set(ref, { text: t, claims: [...claims] });
    return ref;
  }
  text(ref: string): string {
    return this.entries.get(ref)?.text ?? "";
  }
  claims(refs: string[]): string[] {
    return [...new Set(refs.flatMap((r) => this.entries.get(r)?.claims ?? []))];
  }
  /** Every claim id any ref stands for: what the writer saw. */
  allClaims(): string[] {
    return [...new Set([...this.entries.values()].flatMap((e) => e.claims))];
  }
}

export const dmy = (iso: string): string => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  return m ? `${m[3]}.${m[2]}.${m[1]}` : iso;
};

// ---------- the pool: what the calls are given ----------

export const POOL = {
  things: 20,
  factsPerThing: 4,
  events: 12,
  quotes: 10,
  factChars: 400,
  around: 8,
} as const;

export type PoolThing = { id: string; name: string; count: number; refs: string[] };
export type Pool = {
  refs: Refs;
  things: PoolThing[];
  /** The refs of facts (not events, links, areas), in order, once each. */
  facts: string[];
  thingOfRef: Map<string, string>;
  quotes: { ref: string; text: string; who: string | null; date: string | null; claim: string }[];
  events: { ref: string; date: string; label: string; claim: string }[];
  areas: { ref: string; name: string; count: number }[];
  total: number;
  links: LinkPlan | null;
};

export type LinkPlan = {
  center: { id: string; name: string; area: string };
  around: { id: string; name: string; area: string; rel: string; ref: string }[];
  total: number;
};

/** The centre of a link map is the thing most links touch; around it the things it is linked to, most links first. */
export function linkPlan(
  links: LinkLine[],
  refs: Refs,
  max: number = POOL.around,
): LinkPlan | null {
  const tally = new Map<string, { n: number; name: string; area: string | null }>();
  for (const l of links) {
    for (const e of [l.from, l.to]) {
      const t = tally.get(e.id) ?? { n: 0, name: e.name, area: e.area };
      t.n += 1;
      tally.set(e.id, t);
    }
  }
  const top = [...tally.entries()].sort(
    (a, b) =>
      b[1].n - a[1].n || a[1].name.localeCompare(b[1].name, "tr") || a[0].localeCompare(b[0]),
  )[0];
  if (!top) return null;
  const [id, c] = top;
  const center = { id, name: c.name, area: c.area ?? DASH };
  const seen = new Set<string>();
  const around: LinkPlan["around"] = [];
  let total = 0;
  for (const l of links) {
    if (l.from.id !== id && l.to.id !== id) continue;
    const out = l.from.id === id;
    const other = out ? l.to : l.from;
    if (seen.has(other.id)) continue;
    seen.add(other.id);
    total += 1;
    if (around.length >= max) continue;
    const text = out
      ? `${center.name} — ${l.relation} — ${other.name}`
      : `${other.name} — ${l.relation} — ${center.name}`;
    around.push({
      id: other.id,
      name: other.name,
      area: other.area ?? DASH,
      rel: l.relation,
      ref: refs.add(text, l.claims),
    });
  }
  return { center, around, total };
}

const thingsFor = (m: ReportMaterial, topic: ReportTopic, room: boolean): ThingLine[] =>
  !room && (topic.peopleOnShare !== null || topic.area === "İnsanlar") && m.people?.named
    ? m.people.named
    : m.things;

/** The pool of a material: every line the calls may cite, with its ref. Kinds of source come later (`kinds`). */
export function buildPool(m: ReportMaterial, topic: ReportTopic, room: boolean): Pool {
  const refs = new Refs();
  const things: PoolThing[] = [];
  const facts: string[] = [];
  const thingOfRef = new Map<string, string>();
  for (const t of thingsFor(m, topic, room).slice(0, POOL.things)) {
    const rs: string[] = [];
    for (const f of t.facts.slice(0, POOL.factsPerThing)) {
      const ref = refs.add(Array.from(collapse(f.text)).slice(0, POOL.factChars).join(""), [f.id]);
      rs.push(ref);
      if (!thingOfRef.has(ref)) {
        thingOfRef.set(ref, t.id);
        facts.push(ref);
      }
    }
    if (rs.length > 0) things.push({ id: t.id, name: collapse(t.name), count: t.count, refs: rs });
  }
  const ev = m.events;
  const picked =
    ev.length > POOL.events ? [...ev.slice(0, POOL.events / 2), ...ev.slice(-POOL.events / 2)] : ev;
  const events = picked.map((e) => ({
    ref: refs.add(`${dmy(e.date)} ${e.label}`, [e.claim]),
    date: dmy(e.date),
    label: collapse(e.label),
    claim: e.claim,
  }));
  const quotes = m.quotes.slice(0, POOL.quotes).map((q) => ({
    ref: refs.add(q.text, [q.claim]),
    text: collapse(q.text),
    who: q.who ? collapse(q.who) : null,
    date: q.date ? dmy(q.date) : null,
    claim: q.claim,
  }));
  const areas = m.counts.areas.map((a) => ({
    ref: refs.add(`${a.name}: ${a.count} bilgi`, a.claims),
    name: a.name,
    count: a.count,
  }));
  return {
    refs,
    things,
    facts,
    thingOfRef,
    quotes,
    events,
    areas,
    total: m.counts.total,
    links: linkPlan(m.links, refs),
  };
}

// ---------- the request text ----------

const tileLines = (tiles: { key: string; label: string }[]): string =>
  tiles.length === 0 ? "none" : tiles.map((t) => `${t.key} = ${t.label}`).join("; ");

export type Want = { share: boolean; ranked: boolean; quote: boolean };

/** Which of the pick's choices a topic asks for. */
export function wantOf(topic: ReportTopic): Want {
  const has = (k: string) => topic.blocks.some((b) => b.kind === k);
  return { share: has("share"), ranked: has("ranked"), quote: has("quote") };
}

/** Whether the pick call is needed at all: nothing to choose, no call. */
export const needsPick = (topic: ReportTopic, tiles: unknown[]): boolean => {
  const w = wantOf(topic);
  return tiles.length > 0 || w.share || w.ranked || w.quote;
};

/** The lines inside the fence of the pick call, and the refs they give. */
export function pickLines(pool: Pool, want: Want): { lines: string[]; given: Set<string> } {
  const lines: string[] = [];
  const given = new Set<string>();
  for (const t of pool.things) {
    lines.push(`THING ${collapse(t.name)} (${t.count} bilgi)`);
    for (const r of t.refs) {
      lines.push(`${r} ${pool.refs.text(r)}`);
      given.add(r);
    }
  }
  if (want.quote) {
    for (const q of pool.quotes) {
      lines.push(`PASSAGE ${q.ref} ${q.text}`);
      given.add(q.ref);
    }
  }
  return { lines, given };
}

export function pickRequest(
  topic: ReportTopic,
  tiles: { key: string; label: string }[],
  want: Want,
  lines: string[],
  fence: string,
): string {
  return (
    `STEP pick\n\nTOPIC ${topic.name}\nQUESTION ${topic.question}\n` +
    `TILES ${tileLines(tiles)}\n` +
    `SHARE ${want.share ? "asked" : "not asked"}; RANKED ${want.ranked ? "asked" : "not asked"}; QUOTE ${want.quote ? "asked" : "not asked"}\n\n` +
    fenced(fence, lines)
  );
}

// ---------- reading a reply ----------

function parseObject(text: string): Record<string, unknown> | null {
  try {
    const v = JSON.parse(unfenced(text)) as unknown;
    return typeof v === "object" && v !== null && !Array.isArray(v)
      ? (v as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}
const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown): string | null =>
  typeof v === "string" && v.trim() !== "" ? collapse(v) : null;
const strs = (v: unknown): string[] | null =>
  Array.isArray(v) && v.every((x) => typeof x === "string") ? (v as string[]) : null;

export type Drops = { refs: number; numbers: number; words: number; shape: number; blocks: number };
export const noDrops = (): Drops => ({ refs: 0, numbers: 0, words: 0, shape: 0, blocks: 0 });
export const addDrops = (a: Drops, b: Partial<Drops>): void => {
  for (const k of Object.keys(a) as (keyof Drops)[]) a[k] += b[k] ?? 0;
};

export type PickTile = {
  key: string;
  ref: string | null;
  value: string | null;
  unit: string | null;
  date: string | null;
};
export type Pick = {
  figures: PickTile[];
  share: { of: string; parts: { label: string; pct: number; ref: string }[] } | null;
  ranked: { columns: string[]; rows: { cells: (string | null)[]; refs: string[] }[] } | null;
  quote: string | null;
};

/**
 * The pick call's reply. Null when it is not JSON of the fixed form (an object). A ref the call was not given drops its tile
 * (the tile stays, empty), its share part, its ranked row, or the quote; the count of those is `drops.refs`.
 */
export function readPick(
  text: string,
  given: ReadonlySet<string>,
  tileKeys: readonly string[],
): { pick: Pick; drops: Drops } | null {
  const o = parseObject(text);
  if (o === null) return null;
  const drops = noDrops();
  const figures: PickTile[] = [];
  for (const f of Array.isArray(o.figures) ? o.figures : []) {
    if (!isObj(f)) continue;
    const key = str(f.key);
    if (key === null || !tileKeys.includes(key) || figures.some((x) => x.key === key)) continue;
    const ref = f.ref === null || f.ref === undefined ? null : str(f.ref);
    if (ref !== null && !given.has(ref)) {
      drops.refs += 1;
      figures.push({ key, ref: null, value: null, unit: null, date: null });
      continue;
    }
    const value = str(f.value);
    figures.push(
      ref === null || value === null
        ? { key, ref: null, value: null, unit: null, date: null }
        : { key, ref, value, unit: str(f.unit), date: str(f.date) },
    );
  }

  let share: Pick["share"] = null;
  if (isObj(o.share)) {
    const of = str(o.share.of);
    const parts: { label: string; pct: number; ref: string }[] = [];
    for (const p of Array.isArray(o.share.parts) ? o.share.parts : []) {
      if (!isObj(p)) continue;
      const label = str(p.label);
      const ref = str(p.ref);
      if (
        label === null ||
        ref === null ||
        typeof p.pct !== "number" ||
        !Number.isFinite(p.pct) ||
        p.pct < 0 ||
        p.pct > 100
      ) {
        drops.shape += 1;
        continue;
      }
      if (!given.has(ref)) {
        drops.refs += 1;
        continue;
      }
      parts.push({ label, pct: p.pct, ref });
    }
    if (of !== null) share = { of, parts: parts.slice(0, 5) };
  }

  let ranked: Pick["ranked"] = null;
  if (isObj(o.ranked)) {
    const columns =
      strs(o.ranked.columns)
        ?.map(collapse)
        .filter((c) => c !== "") ?? null;
    if (columns !== null && columns.length >= 2 && columns.length <= 3) {
      const rows: { cells: (string | null)[]; refs: string[] }[] = [];
      for (const r of Array.isArray(o.ranked.rows) ? o.ranked.rows : []) {
        if (!isObj(r)) continue;
        const refs = strs(r.refs);
        const cells = Array.isArray(r.cells) ? r.cells : null;
        if (
          refs === null ||
          refs.length === 0 ||
          cells === null ||
          cells.length !== columns.length ||
          !cells.every((c) => c === null || typeof c === "string")
        ) {
          drops.shape += 1;
          continue;
        }
        if (!refs.every((x) => given.has(x))) {
          drops.refs += 1;
          continue;
        }
        rows.push({ cells: cells.map((c) => (c === null ? null : str(c))), refs });
      }
      ranked = { columns, rows: rows.slice(0, 7) };
    }
  }

  let quote: string | null = null;
  if (typeof o.quote === "string") {
    if (given.has(o.quote)) quote = o.quote;
    else drops.refs += 1;
  }
  return { pick: { figures, share, ranked, quote }, drops };
}

// ---------- checking the pick ----------

const SHARE_EPS = 1e-9;

export type Checked = {
  figures: ReportSheet["figures"];
  share: {
    of: string;
    parts: { label: string; pct: number; claims: string[]; refs: string[] }[];
  } | null;
  ranked: {
    columns: string[];
    rows: {
      cells: (string | null)[];
      claims: string[];
      refs: string[];
      thing?: string;
      bar?: number;
    }[];
  } | null;
  quote: { ref: string } | null;
  drops: Drops;
};

const heldBy = (text: string, refs: string[], pool: Pool): boolean =>
  numbersHeld(
    text,
    refs.map((r) => pool.refs.text(r)),
  );

/** The first number of a ranked cell, read the Turkish way, or null. */
function cellNumber(cell: string | null): number | null {
  if (cell === null) return null;
  const m = /\d+(?:\.\d{3})*(?:,\d+)?|\d+(?:\.\d+)?/.exec(cell);
  if (!m) return null;
  const n = Number(
    /^\d+(?:\.\d{3})+(?:,\d+)?$/.test(m[0])
      ? m[0].replaceAll(".", "").replace(",", ".")
      : m[0].replace(",", "."),
  );
  return Number.isFinite(n) ? n : null;
}

/** The pick after the code's checks (the number check and the share's sum); a tile that fails keeps its place with value null. */
export function checkPick(
  pick: Pick | null,
  pool: Pool,
  tiles: { key: string; label: string }[],
  minOf: { share: number; ranked: number },
): Checked {
  const drops = noDrops();
  const figures: ReportSheet["figures"] = tiles.map((t) => {
    const p = pick?.figures.find((f) => f.key === t.key);
    const empty = { key: t.key, label: t.label, value: null, claims: [] as string[] };
    if (!p || p.ref === null || p.value === null) return empty;
    const ok =
      heldBy(p.value, [p.ref], pool) &&
      heldBy(p.date ?? "", [p.ref], pool) &&
      heldBy(p.unit ?? "", [p.ref], pool) &&
      (/\d/.test(p.value) ||
        pool.refs.text(p.ref).toLocaleLowerCase("tr").includes(p.value.toLocaleLowerCase("tr")));
    if (!ok) {
      drops.numbers += 1;
      return empty;
    }
    return {
      key: t.key,
      label: t.label,
      value: p.value,
      ...(p.unit ? { unit: p.unit } : {}),
      ...(p.date ? { date: p.date } : {}),
      claims: pool.refs.claims([p.ref]),
    };
  });

  let share: Checked["share"] = null;
  if (pick?.share) {
    const parts = pick.share.parts.filter((p) => {
      const ok = heldBy(String(p.pct), [p.ref], pool) && heldBy(p.label, [p.ref], pool);
      if (!ok) drops.numbers += 1;
      return ok;
    });
    const sum = parts.reduce((n, p) => n + p.pct, 0);
    const ofOk = heldBy(
      pick.share.of,
      parts.map((p) => p.ref),
      pool,
    );
    if (!ofOk) drops.numbers += 1;
    if (sum > 100 + SHARE_EPS || parts.length < minOf.share || !ofOk) {
      if (sum > 100 + SHARE_EPS) drops.blocks += 1;
    } else {
      share = {
        of: pick.share.of,
        parts: parts.map((p) => ({
          label: p.label,
          pct: p.pct,
          claims: pool.refs.claims([p.ref]),
          refs: [p.ref],
        })),
      };
    }
  }

  let ranked: Checked["ranked"] = null;
  if (pick?.ranked) {
    const rows: NonNullable<Checked["ranked"]>["rows"] = [];
    for (const r of pick.ranked.rows) {
      const cells = r.cells.map((c) => {
        if (c === null) return null;
        if (heldBy(c, r.refs, pool)) return c;
        drops.numbers += 1;
        return null;
      });
      if (cells[0] === null) continue;
      const things = new Set(r.refs.map((x) => pool.thingOfRef.get(x)));
      const thing = things.size === 1 ? [...things][0] : undefined;
      rows.push({
        cells,
        claims: pool.refs.claims(r.refs),
        refs: r.refs,
        ...(thing ? { thing } : {}),
      });
    }
    if (rows.length >= minOf.ranked) {
      const last = rows.map((r) => cellNumber(r.cells[r.cells.length - 1] ?? null));
      const max = Math.max(...last.map((n) => n ?? 0));
      if (last.filter((n) => n !== null).length >= 2 && max > 0) {
        rows.forEach((r, i) => {
          const n = last[i];
          if (n !== null && n !== undefined) r.bar = Math.round((n / max) * 1000) / 1000;
        });
      }
      ranked = { columns: pick.ranked.columns, rows };
    }
  }

  const q = pick?.quote ? pool.quotes.find((x) => x.ref === pick.quote) : undefined;
  return { figures, share, ranked, quote: q ? { ref: q.ref } : null, drops };
}

// ---------- the layout (code) ----------

export type Laid = { kind: BlockKind; data: unknown; lines: string[]; refs: string[] };

const line = (ref: string, pool: Pool) => `${ref} ${pool.refs.text(ref)}`;

/**
 * The topic's blocks in the topic file's order, each with what it shows and the lines the write call gets. A block under its
 * least (the topic's, never below the contract's) is left out; the scope's count cap holds. `figures` is no block.
 */
export function layoutBlocks(
  topic: ReportTopic,
  capKey: keyof typeof SCOPE_CAP | null,
  pool: Pool,
  checked: Checked,
  extra: { shareOverride?: Checked["share"] } = {},
): { laid: Laid[]; dropped: number } {
  const out: Laid[] = [];
  let dropped = 0;
  const share = extra.shareOverride ?? checked.share;
  for (const b of topic.blocks) {
    const least = Math.max(b.min, REPORT_BLOCK_MIN[b.kind as BlockKind] ?? 0);
    let laid: Laid | null = null;
    if (b.kind === "areas") {
      if (pool.areas.length > 0 && pool.areas.length >= least) {
        laid = {
          kind: "areas",
          data: {
            rows: pool.areas.map((a) => ({ area: a.name, count: a.count })),
            total: pool.total,
          },
          lines: pool.areas.map((a) => line(a.ref, pool)),
          refs: pool.areas.map((a) => a.ref),
        };
      }
    } else if (b.kind === "timeline") {
      if (pool.events.length >= least) {
        laid = {
          kind: "timeline",
          data: {
            events: pool.events.map((e) => ({ date: e.date, label: e.label, claims: [e.claim] })),
          },
          lines: pool.events.map((e) => line(e.ref, pool)),
          refs: pool.events.map((e) => e.ref),
        };
      }
    } else if (b.kind === "links") {
      const p = pool.links;
      if (p && p.around.length >= least) {
        laid = {
          kind: "links",
          data: {
            center: p.center,
            around: p.around.map((a) => ({ id: a.id, name: a.name, area: a.area, rel: a.rel })),
            total: p.total,
          },
          lines: p.around.map((a) => line(a.ref, pool)),
          refs: p.around.map((a) => a.ref),
        };
      }
    } else if (b.kind === "share") {
      if (share && share.parts.length >= least) {
        laid = {
          kind: "share",
          data: {
            of: share.of,
            parts: share.parts.map((p) => ({ label: p.label, pct: p.pct, claims: p.claims })),
          },
          lines: [
            `OF ${share.of}`,
            ...share.parts.map(
              (p) => `${p.refs[0] ?? ""} ${p.label}: %${String(p.pct).replace(".", ",")}`,
            ),
          ],
          refs: share.parts.flatMap((p) => p.refs),
        };
      }
    } else if (b.kind === "ranked") {
      const r = checked.ranked;
      if (r && r.rows.length >= least) {
        laid = {
          kind: "ranked",
          data: {
            columns: r.columns,
            rows: r.rows.map((x) => ({
              cells: x.cells,
              ...(x.bar !== undefined ? { bar: x.bar } : {}),
              ...(x.thing ? { thing: x.thing } : {}),
              claims: x.claims,
            })),
          },
          lines: [
            `COLUMNS ${r.columns.join(" | ")}`,
            ...r.rows.map(
              (x) => `[${x.refs.join(", ")}] ${x.cells.map((c) => c ?? DASH).join(" | ")}`,
            ),
          ],
          refs: r.rows.flatMap((x) => x.refs),
        };
      }
    } else if (b.kind === "quote") {
      const q = checked.quote ? pool.quotes.find((x) => x.ref === checked.quote?.ref) : undefined;
      if (q && least <= 1) {
        laid = {
          kind: "quote",
          data: { text: q.text, who: q.who ?? DASH, date: q.date ?? DASH, claims: [q.claim] },
          lines: [line(q.ref, pool)],
          refs: [q.ref],
        };
      }
    }
    if (laid === null) {
      if (b.kind !== "figures") dropped += 1;
      continue;
    }
    out.push(laid);
  }
  const cap = capKey === null ? Number.POSITIVE_INFINITY : SCOPE_CAP[capKey];
  if (out.length > cap) dropped += out.length - cap;
  return { laid: out.slice(0, cap), dropped };
}

/** The cap of a Profil sheet's blocks by the scope the task writes (an area topic on the whole Brain is an area). */
export function capKeyOf(topic: ReportTopic, scope: string): keyof typeof SCOPE_CAP | null {
  if (topic.style !== "profil" || scope === "batch") return null;
  if (scope === "brain" && topic.area !== null) return "area";
  return scope as keyof typeof SCOPE_CAP;
}

// ---------- the write call ----------

/** Whether the sheet carries "Bizim görüşümüz": the topic `bizim-gorusumuz`, and `sirket-ozeti` unless it is a guest edition. */
export const viewAsked = (topic: ReportTopic, room: boolean): boolean =>
  !room && (topic.key === "bizim-gorusumuz" || topic.key === "sirket-ozeti");

export type ByKind = Partial<Record<SourceKind, string[]>>;

/** Per source kind, the refs of up to `n` facts that stand on it (for the readings of a Profil sheet). */
export function factsByKind(
  pool: Pool,
  kindOfClaim: Readonly<Record<string, SourceKind>>,
  n = 5,
): ByKind {
  const out: ByKind = {};
  for (const ref of pool.facts) {
    const claim = pool.refs.entries.get(ref)?.claims[0];
    const kind = claim === undefined ? undefined : kindOfClaim[claim];
    if (kind === undefined) continue;
    const list = out[kind] ?? [];
    out[kind] = list;
    if (list.length < n) list.push(ref);
  }
  return out;
}

export type WriteInput = {
  topic: ReportTopic;
  pool: Pool;
  laid: Laid[];
  figures: ReportSheet["figures"];
  figureRefs: Map<string, string>;
  byKind: ByKind | null;
  view: boolean;
  retry: string | null;
};

/** The lines inside the fence of the write call and the refs they give. */
export function writeLines(w: WriteInput): { lines: string[]; given: Set<string> } {
  const lines: string[] = [];
  const given = new Set<string>();
  const give = (ref: string) => {
    given.add(ref);
    return `${ref} ${w.pool.refs.text(ref)}`;
  };
  w.laid.forEach((b, i) => {
    lines.push(`BLOCK ${i + 1} ${b.kind}`);
    for (const l of b.lines) {
      const m = /^(F\d+) /.exec(l);
      if (m) given.add(m[1] as string);
      for (const r of /^\[([^\]]+)\]/.exec(l)?.[1]?.split(", ") ?? []) given.add(r);
      lines.push(l);
    }
    for (const r of b.refs) given.add(r);
  });
  for (const f of w.figures) {
    const ref = w.figureRefs.get(f.key);
    lines.push(
      f.value === null
        ? `FIGURE ${f.label} = ${DASH}`
        : `FIGURE ${f.label} = ${f.value}${f.unit ? ` ${f.unit}` : ""}${f.date ? ` (${f.date})` : ""}${ref ? ` [${ref}]` : ""}`,
    );
    if (ref) given.add(ref);
  }
  if (w.byKind) {
    for (const [kind, refs] of Object.entries(w.byKind)) {
      lines.push(`KIND ${kind}`);
      for (const r of refs ?? []) lines.push(give(r));
    }
  }
  return { lines, given };
}

export function writeRequest(w: WriteInput, lines: string[], fence: string): string {
  const readings = w.byKind !== null && w.topic.style === "profil";
  return (
    `STEP write\n\nTOPIC ${w.topic.name}\nQUESTION ${w.topic.question}\n` +
    `BLOCKS ${w.laid.length}\nREADINGS ${readings ? "asked" : "not asked"}\nVIEW ${w.view ? "asked" : "not asked"}\n` +
    (w.retry === null
      ? ""
      : `RETRY The headline of your last answer was refused: ${w.retry}. Write a new one.\n`) +
    `\n${fenced(fence, lines)}`
  );
}

// ---------- reading the write reply ----------

export type RawLine = { text: string; refs: string[] };
export type Written = {
  headline: RawLine | null;
  under: RawLine[];
  titles: Map<number, RawLine>;
  readings: { text: string; chain: { kind: string; label: string }[]; refs: string[] }[];
  view: { lines: RawLine[]; next: RawLine[] } | null;
};

const rawLine = (v: unknown): RawLine | null => {
  if (!isObj(v)) return null;
  const text = str(v.text);
  const refs = strs(v.refs);
  return text === null || refs === null ? null : { text, refs };
};
const rawLines = (v: unknown): RawLine[] =>
  Array.isArray(v) ? v.flatMap((x) => rawLine(x) ?? []) : [];

/** The write call's reply, in shape only (the refs and the words are checked by `checkWritten`). Null when it is not JSON of the fixed form. */
export function readWritten(text: string, blocks: number): Written | null {
  const o = parseObject(text);
  if (o === null) return null;
  const titles = new Map<number, RawLine>();
  if (isObj(o.titles)) {
    for (const [k, v] of Object.entries(o.titles)) {
      const i = Number(k);
      const l = rawLine(v);
      if (Number.isInteger(i) && i >= 1 && i <= blocks && l) titles.set(i - 1, l);
    }
  }
  const readings: Written["readings"] = [];
  for (const r of Array.isArray(o.readings) ? o.readings : []) {
    if (!isObj(r)) continue;
    const t = str(r.text);
    const refs = strs(r.refs);
    const chain = Array.isArray(r.chain)
      ? r.chain.flatMap((c) =>
          isObj(c) && str(c.kind) && str(c.label)
            ? [{ kind: str(c.kind) as string, label: str(c.label) as string }]
            : [],
        )
      : [];
    if (t !== null && refs !== null) readings.push({ text: t, chain, refs });
  }
  const view = isObj(o.view)
    ? { lines: rawLines(o.view.lines), next: rawLines(o.view.next) }
    : null;
  return { headline: rawLine(o.headline), under: rawLines(o.under), titles, readings, view };
}

// ---------- checking the write ----------

type Why = "ref" | "number" | "word" | "long" | "empty";

/** One line against what the call was given: a Why when it is dropped, else the line with the claims behind its refs. */
export function checkLine(
  l: RawLine,
  pool: Pool,
  given: ReadonlySet<string>,
  max: number,
): { line: Line; refs: string[] } | Why {
  if (l.refs.length === 0 || !l.refs.every((r) => given.has(r))) return "ref";
  if (chars(l.text) > max) return "long";
  if (bannedWord(l.text) !== null) return "word";
  if (!heldBy(l.text, l.refs, pool)) return "number";
  return { line: { text: l.text, claims: pool.refs.claims(l.refs) }, refs: l.refs };
}

const count = (d: Drops, why: Why) => {
  if (why === "ref") d.refs += 1;
  else if (why === "number") d.numbers += 1;
  else if (why === "word") d.words += 1;
  else d.shape += 1;
};

const WHY_TEXT: Record<Why, string> = {
  ref: "it names a ref that was not given, or none",
  number: "it states a number that no fact it cites holds",
  word: "it uses a word of value",
  long: "it is too long",
  empty: "it is empty",
};

/** The headline against the rules: at most 90 characters, not the topic's name, no word of value, a ref, its numbers held. A reason in English, or the line. */
export function checkHeadline(
  l: RawLine | null,
  pool: Pool,
  given: ReadonlySet<string>,
  topic: ReportTopic,
): { ok: Line } | { reason: string } {
  if (l === null) return { reason: "there was no headline" };
  if (chars(l.text) > HEADLINE_MAX)
    return { reason: `it has ${chars(l.text)} characters, at most ${HEADLINE_MAX}` };
  if (collapse(l.text).toLocaleLowerCase("tr") === topic.name.toLocaleLowerCase("tr"))
    return { reason: "it is the name of the topic, not a finding" };
  const r = checkLine(l, pool, given, HEADLINE_MAX);
  if (typeof r === "string") return { reason: WHY_TEXT[r] };
  return { ok: r.line };
}

export type CheckedWrite = {
  headline: { ok: Line } | { reason: string };
  under: Line[];
  titles: Map<number, Line>;
  readings: ReportSheet["readings"];
  view: { lines: Line[]; next: Line[] } | null;
  drops: Drops;
};

/** What the model wrote, line by line, against the refs it was given. A line that fails is dropped and counted. */
export function checkWritten(
  w: Written,
  pool: Pool,
  given: ReadonlySet<string>,
  topic: ReportTopic,
  o: { readings: boolean; view: boolean; kindOfClaim: Readonly<Record<string, SourceKind>> },
): CheckedWrite {
  const drops = noDrops();
  const keep = (l: RawLine, max = LINE_MAX): Line | null => {
    const r = checkLine(l, pool, given, max);
    if (typeof r === "string") {
      count(drops, r);
      return null;
    }
    return r.line;
  };
  const headline = checkHeadline(w.headline, pool, given, topic);
  const under = w.under.flatMap((l) => keep(l) ?? []).slice(0, 2);
  const titles = new Map<number, Line>();
  for (const [i, l] of w.titles) {
    const t = keep(l, TITLE_MAX);
    if (t) titles.set(i, t);
  }
  const readings: ReportSheet["readings"] = [];
  if (o.readings) {
    for (const r of w.readings) {
      const t = keep({ text: r.text, refs: r.refs });
      if (t === null) continue;
      const kinds = new Set(
        r.refs.flatMap((ref) =>
          (pool.refs.entries.get(ref)?.claims ?? []).flatMap((c) =>
            kindOfClaimOf(o.kindOfClaim, c),
          ),
        ),
      );
      const chainOk = r.chain.length >= 2 && r.chain.every((c) => kinds.has(c.kind as SourceKind));
      if (kinds.size < 2 || !chainOk) {
        drops.shape += 1;
        continue;
      }
      readings.push({ text: t.text, chain: r.chain, claims: t.claims });
    }
  }
  let view: CheckedWrite["view"] = null;
  if (o.view && w.view) {
    const lines = w.view.lines.flatMap((l) => keep(l) ?? []);
    const next = w.view.next.flatMap((l) => keep(l) ?? []);
    if (lines.length + next.length > 0) view = { lines, next };
  }
  return { headline, under, titles, readings: readings.slice(0, 3), view, drops };
}

const kindOfClaimOf = (m: Readonly<Record<string, SourceKind>>, c: string): SourceKind[] => {
  const k = m[c];
  return k === undefined ? [] : [k];
};

// ---------- the body ----------

export type Assembled = { body: ReportSheet; blocks: number; dropped: number };

/**
 * The sheet's body: the headline, the lines, the figures, the readings, the blocks that kept a title (a block with no
 * title is left out: a title is a finding, never a label), then what code builds (`changed`, `steps`, `sources`) and,
 * when asked for, `view`. Parsed with `reportSheet`; its error is a bug, not a model fault.
 */
export function assemble(a: {
  topic: ReportTopic;
  headline: Line;
  under: Line[];
  figures: ReportSheet["figures"];
  readings: ReportSheet["readings"];
  laid: Laid[];
  titles: Map<number, Line>;
  changed: Line[];
  steps?: { label: string; count: number }[];
  view: { lines: Line[]; next: Line[] } | null;
  sources: { kind: string; count: number }[];
}): Assembled {
  const blocks: Block[] = [];
  let dropped = 0;
  a.laid.forEach((b, i) => {
    const title = a.titles.get(i);
    if (!title) {
      dropped += 1;
      return;
    }
    blocks.push({ kind: b.kind, title, data: b.data } as Block);
  });
  const body = {
    form: "sheet" as const,
    style: a.topic.style,
    topic: a.topic.key,
    headline: a.headline,
    under: a.under,
    figures: a.figures,
    readings: a.readings,
    blocks,
    ...(a.changed.length > 0 ? { changed: a.changed } : {}),
    ...(a.view ? { view: a.view } : {}),
    ...(a.steps ? { steps: a.steps } : {}),
    sources: a.sources,
  };
  const parsed = reportSheet.safeParse(body);
  if (!parsed.success)
    throw new Error(
      `the sheet does not parse: ${JSON.stringify(parsed.error.issues).slice(0, 600)}`,
    );
  return { body: parsed.data, blocks: blocks.length, dropped };
}

// ---------- the links and the prune ----------

/** Every claim id any "claims" list of the body holds. */
export function claimsIn(body: unknown): string[] {
  const out = new Set<string>();
  const walk = (v: unknown): void => {
    if (Array.isArray(v)) {
      for (const x of v) walk(x);
    } else if (isObj(v)) {
      for (const [k, x] of Object.entries(v)) {
        if (k === "claims" && Array.isArray(x)) {
          for (const c of x) if (typeof c === "string") out.add(c);
        } else {
          walk(x);
        }
      }
    }
  };
  walk(body);
  return [...out];
}

/** Every fact the writer saw, `used` for the ones a line of the body cites: the rows of report_claim. */
export function sheetLinks(seen: string[], body: unknown): { id: string; used: boolean }[] {
  const cited = new Set(claimsIn(body));
  const done = new Set<string>();
  const out: { id: string; used: boolean }[] = [];
  for (const id of [...seen, ...cited]) {
    if (done.has(id)) continue;
    done.add(id);
    out.push({ id, used: cited.has(id) });
  }
  return out;
}

/**
 * The body again without the facts that are no longer usable (`live` holds the ones that are). A line, event, part, row or
 * reading that had facts and has none left is dropped; a tile loses its value; a block loses its title's line or falls under
 * its least and goes. Null when the headline is gone or the rest does not parse. Used inside the write, under the lock.
 */
export function pruneSheet(
  body: ReportSheet,
  seen: string[],
  live: ReadonlySet<string>,
): { body: ReportSheet; links: { id: string; used: boolean }[] } | null {
  const alive = (cs: string[]) => cs.filter((c) => live.has(c));
  const lineOk = (l: Line): Line | null => {
    const claims = alive(l.claims);
    return l.claims.length > 0 && claims.length === 0 ? null : { ...l, claims };
  };
  const headline = lineOk(body.headline);
  if (headline === null) return null;
  const blocks: Block[] = [];
  for (const b of body.blocks) {
    const title = lineOk(b.title);
    if (title === null) continue;
    let next: Block | null = null;
    if (b.kind === "timeline") {
      const events = b.data.events.flatMap((e) =>
        alive(e.claims).length > 0 ? [{ ...e, claims: alive(e.claims) }] : [],
      );
      if (events.length >= REPORT_BLOCK_MIN.timeline)
        next = { kind: "timeline", title, data: { events } };
    } else if (b.kind === "share") {
      const parts = b.data.parts.flatMap((p) =>
        alive(p.claims).length > 0 ? [{ ...p, claims: alive(p.claims) }] : [],
      );
      if (parts.length >= REPORT_BLOCK_MIN.share)
        next = { kind: "share", title, data: { ...b.data, parts } };
    } else if (b.kind === "ranked") {
      const rows = b.data.rows.flatMap((r) =>
        alive(r.claims).length > 0 ? [{ ...r, claims: alive(r.claims) }] : [],
      );
      if (rows.length >= REPORT_BLOCK_MIN.ranked)
        next = { kind: "ranked", title, data: { ...b.data, rows } };
    } else if (b.kind === "quote") {
      const claims = alive(b.data.claims);
      if (claims.length > 0) next = { kind: "quote", title, data: { ...b.data, claims } };
    } else {
      next = { ...b, title } as Block;
    }
    if (next) blocks.push(next);
  }
  const keepAll = (ls: Line[]) => ls.flatMap((l) => lineOk(l) ?? []);
  const pruned = {
    ...body,
    headline,
    under: keepAll(body.under),
    figures: body.figures.map((f) => {
      const claims = alive(f.claims);
      return f.claims.length > 0 && claims.length === 0
        ? { key: f.key, label: f.label, value: null, claims: [] }
        : { ...f, claims };
    }),
    readings: body.readings.flatMap((r) => {
      const claims = alive(r.claims);
      return claims.length > 0 || r.claims.length === 0 ? [{ ...r, claims }] : [];
    }),
    blocks,
    ...(body.changed ? { changed: keepAll(body.changed) } : {}),
    ...(body.view
      ? { view: { lines: keepAll(body.view.lines), next: keepAll(body.view.next) } }
      : {}),
  };
  if (pruned.changed?.length === 0) delete pruned.changed;
  const parsed = reportSheet.safeParse(pruned);
  if (!parsed.success) return null;
  return {
    body: parsed.data,
    links: sheetLinks(
      seen.filter((id) => live.has(id)),
      parsed.data,
    ),
  };
}

// ---------- what code builds for the İş style (the upload) ----------

/** The Yükleme figures and steps, from the counts code read; `claims` are none: a count is not a fact of the Brain. */
export function batchFigures(
  topic: ReportTopic,
  b: NonNullable<ReportMaterial["batch"]>,
): { figures: ReportSheet["figures"]; steps: { label: string; count: number }[] } {
  const by: Record<string, number> = {
    read: b.read,
    added: b.added,
    changed: b.changed,
    clashing: b.clashing,
    waiting_for_you: b.waiting,
    unreadable: b.unreadable,
  };
  return {
    figures: topic.figures.map((t) => ({
      key: t.key,
      label: t.label,
      value: t.key in by ? String(by[t.key]) : null,
      claims: [],
    })),
    steps: [
      { label: "Geldi", count: b.files },
      { label: "Okundu", count: b.read },
      { label: "Ayrıldı", count: b.sorted },
      { label: "Anlaşıldı", count: b.understood },
    ],
  };
}

/** The upload's share by area, from the counts of its facts by area, never from the model: the part is the area's own count over the total, cut down to one decimal so the parts never pass 100. */
export function batchShare(m: ReportMaterial, pool: Pool, of: string): Checked["share"] {
  const total = m.counts.total;
  const parts = m.counts.areas.slice(0, 5);
  if (total <= 0 || parts.length < REPORT_BLOCK_MIN.share) return null;
  return {
    of,
    parts: parts.map((a, i) => ({
      label: a.name,
      pct: Math.floor((a.count / total) * 1000) / 10,
      claims: a.claims,
      refs: pool.areas[i] ? [pool.areas[i].ref] : [],
    })),
  };
}
