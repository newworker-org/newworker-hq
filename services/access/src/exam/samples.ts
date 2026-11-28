// The three samples as files (E6): drawn by code from a fixed seed, written as sheets for a person
// to fill in, and read back. Nothing is written to a table: wave 1 has no table for these marks
// (call), so the marks are kept as files in one folder, and the results page reads that folder.
//
// The folder, `<marks>/`:
//   facts.manifest.yaml     which fact each item is, its set, and whether it was Checked or Broken. NOT for the markers.
//   facts.marker-1.yaml     the sheet for the first marker. facts.marker-2.yaml: the second.
//   pairs.manifest.yaml     which two things each pair is, and the engine's call. NOT for the marker.
//   pairs.sheet.yaml        the sheet for the pairs.
//   pieces.manifest.yaml    which passage each piece is.
//   pieces.sheet.yaml       the sheet for the pieces.
// A person fills in the sheets and the same files are read back: `pnpm engine:samples read`.

import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { CORE_SCHEMA, dump, load } from "js-yaml";
import { z } from "zod";
import type { ExamData } from "../data/exam.js";
import type { SampleData } from "../data/exam-samples.js";
import { findAll } from "../work/quote.js";
import { FIXED_SEED } from "./random.js";
import { drawFacts, type FactItem } from "./sample-facts.js";
import {
  type Call,
  drawPairs,
  type PairAnswer,
  type PairItem,
  scorePairs,
} from "./sample-pairs.js";
import { drawPieces, type PieceItem, scorePieces } from "./sample-pieces.js";
import { readSetMap, type SetName } from "./sets.js";

export const FILES = {
  factsManifest: "facts.manifest.yaml",
  marker: (n: 1 | 2) => `facts.marker-${n}.yaml`,
  pairsManifest: "pairs.manifest.yaml",
  pairsSheet: "pairs.sheet.yaml",
  piecesManifest: "pieces.manifest.yaml",
  piecesSheet: "pieces.sheet.yaml",
} as const;

const yaml = (head: string[], value: unknown) =>
  `${head.map((l) => `# ${l}`).join("\n")}\n${dump(value, { lineWidth: -1, noRefs: true })}`;

const WINDOW = 300;

/** The words around a quote, about 600 characters, with the quote between ⟦ and ⟧. The marker sees the source, not a verdict. */
export function windowAround(passage: string, quote: string): string {
  const hit = findAll(passage, quote);
  const body = passage.normalize("NFC");
  const at = hit.length === 1 ? hit[0] : undefined;
  if (!at) return body.slice(0, WINDOW * 2);
  const from = Math.max(0, at.start - WINDOW);
  const to = Math.min(body.length, at.end + WINDOW);
  return `${from > 0 ? "…" : ""}${body.slice(from, at.start)}⟦${body.slice(at.start, at.end)}⟧${body.slice(at.end, to)}${to < body.length ? "…" : ""}`;
}

export type DrawParts = { exam: ExamData; samples: SampleData };

export type DrawSummary = {
  facts: {
    checked: number;
    broken: number;
    outsideMap: number;
    quotas: Record<SetName, { asked: number; got: number }>;
  };
  pairs: Record<Call, number>;
  pieces: number;
};

/**
 * Draws the three samples of one Brain and writes the files into `out`. The same seed, the same
 * Brain and the same map always give the same files.
 */
export async function drawSamples(
  parts: DrawParts,
  input: {
    brainId: string;
    setMapText: string;
    seed?: number;
    out: string;
    shared: ReadonlySet<string>;
  },
): Promise<{ ok: true; summary: DrawSummary } | { ok: false; problems: string[] }> {
  const map = readSetMap(input.setMapText);
  if (!map.ok) return map;
  const seed = input.seed ?? FIXED_SEED;
  const { brainId, out } = input;
  // A sheet a person has filled in is the only record of their work: never written over.
  const there = [
    FILES.factsManifest,
    FILES.marker(1),
    FILES.marker(2),
    FILES.pairsManifest,
    FILES.pairsSheet,
    FILES.piecesManifest,
    FILES.piecesSheet,
  ].filter((f) => existsSync(join(out, f)));
  if (there.length > 0) {
    return {
      ok: false,
      problems: [
        `${out} already holds ${there.join(", ")}. Nothing was written. Use an empty folder.`,
      ],
    };
  }
  await mkdir(out, { recursive: true });

  // ----- facts -----
  const checked = await parts.samples.factCandidates(brainId, "checked");
  const broken = await parts.samples.factCandidates(brainId, "broken");
  const draw = drawFacts({ checked, broken, setOf: map.sets }, seed);
  const details = new Map(
    (
      await parts.samples.factDetails(
        brainId,
        draw.items.map((i) => i.claim),
      )
    ).map((d) => [d.id, d]),
  );
  await writeFile(
    join(out, FILES.factsManifest),
    yaml(["Which fact each item is. Do not give this file to the markers.", `Seed ${seed}.`], {
      seed,
      checked: draw.checkedGot,
      broken: draw.brokenGot,
      outside_map: draw.outsideMap,
      quotas: draw.quotas,
      items: draw.items.map((i) => ({
        item: i.item,
        claim: i.claim,
        record: i.record,
        set: i.set,
        kind: i.kind,
        markers: i.markers,
      })),
    }),
  );
  for (const n of [1, 2] as const) {
    const items = draw.items
      .filter((i) => i.markers.includes(n))
      .map((i) => {
        const d = details.get(i.claim);
        return {
          item: i.item,
          thing: d?.thing ?? null,
          statement: d?.statement ?? "",
          quote: d?.quote ?? "",
          true_from: d?.true_from ?? null,
          true_to: d?.true_to ?? null,
          source: d ? `${d.record}${d.record_date ? ` (${d.record_date})` : ""}` : "",
          window: d ? windowAround(d.passage, d.quote) : "",
          mark: "",
          wrong_in: "",
        };
      });
    await writeFile(
      join(out, FILES.marker(n)),
      yaml(
        [
          `Marker ${n}. For each item, read the window and decide: is the statement true to the source?`,
          "  mark: right or wrong. Right means the statement, the quote, the thing and the dates are all true to the source.",
          "  wrong_in: optional. statement, quote, thing or dates.",
          "The quote is between ⟦ and ⟧. You are not told what any checker said.",
        ],
        { marker: n, items },
      ),
    );
  }

  // ----- pairs -----
  const pools = await parts.samples.pairPools(brainId, input.shared);
  const pairs = drawPairs(pools, seed);
  const ids = [...new Set(pairs.flatMap((p) => [p.a, p.b]))];
  const things = new Map(
    (ids.length > 0 ? await parts.samples.thingViews(brainId, ids) : []).map((t) => [t.id, t]),
  );
  await writeFile(
    join(out, FILES.pairsManifest),
    yaml(
      [
        "Which two things each pair is, and what the engine did. Do not give this file to the marker.",
        `Seed ${seed}.`,
      ],
      {
        seed,
        items: pairs.map((p) => ({ item: p.item, a: p.a, b: p.b, call: p.call })),
      },
    ),
  );
  const view = (id: string) => {
    const t = things.get(id);
    return t ? { name: t.name, kind: t.kind, other_names: t.aliases, facts: t.facts } : null;
  };
  await writeFile(
    join(out, FILES.pairsSheet),
    yaml(
      [
        "For each pair: are the two things the same person, company or project?",
        "  answer: same, different or not_sure.",
        "You are not told what the engine did with the pair.",
      ],
      { items: pairs.map((p) => ({ item: p.item, a: view(p.a), b: view(p.b), answer: "" })) },
    ),
  );

  // ----- pieces -----
  const candidates = await parts.samples.pieceCandidates(brainId);
  const pieces = drawPieces(candidates, seed);
  const pieceData =
    pieces.length > 0
      ? await parts.samples.pieceDetails(
          brainId,
          pieces.map((p) => p.passage),
        )
      : { pieces: [], facts: [] };
  await writeFile(
    join(out, FILES.piecesManifest),
    yaml(["Which passage each piece is.", `Seed ${seed}.`], {
      seed,
      items: pieces.map((p) => ({ item: p.item, passage: p.passage, record: p.record })),
    }),
  );
  await writeFile(
    join(out, FILES.piecesSheet),
    yaml(
      [
        "For each piece: read the text and list the facts that should be there, one line each, in the facts list.",
        "Only after that, look at engine_facts and write caught: yes or no for each fact you listed.",
        "Set done: true when you finished the piece, also when you listed no facts.",
      ],
      {
        items: pieces.map((p) => {
          const d = pieceData.pieces.find((x) => x.passage === p.passage);
          return {
            item: p.item,
            source: d ? `${d.title}${d.date ? ` (${d.date})` : ""}` : "",
            text: d?.body ?? "",
            facts: [{ fact: "", caught: "" }],
            engine_facts: pieceData.facts
              .filter((f) => f.passage === p.passage)
              .map((f) => f.statement),
            done: false,
          };
        }),
      },
    ),
  );

  return {
    ok: true,
    summary: {
      facts: {
        checked: draw.checkedGot,
        broken: draw.brokenGot,
        outsideMap: draw.outsideMap,
        quotas: draw.quotas,
      },
      pairs: {
        merged: pairs.filter((p) => p.call === "merged").length,
        suggested: pairs.filter((p) => p.call === "suggested").length,
        apart: pairs.filter((p) => p.call === "apart").length,
      },
      pieces: pieces.length,
    },
  };
}

// ---------------------------------------------------------------- reading the marks back

const readYaml = async (file: string) =>
  load(await readFile(file, "utf8"), { schema: CORE_SCHEMA });
const maybe = async (file: string) => {
  try {
    return await readYaml(file);
  } catch (cause) {
    if ((cause as { code?: string }).code === "ENOENT") return null;
    throw cause;
  }
};

const factManifest = z.object({
  seed: z.number(),
  items: z.array(
    z.object({
      item: z.string(),
      claim: z.string(),
      record: z.string(),
      set: z.enum(["A", "B", "C"]).nullable(),
      kind: z.enum(["checked", "broken"]),
      markers: z.array(z.union([z.literal(1), z.literal(2)])),
    }),
  ),
});
const markerSheet = z.object({
  items: z.array(
    z.object({
      item: z.string(),
      mark: z.union([z.literal(""), z.null(), z.enum(["right", "wrong"])]),
    }),
  ),
});

export type FactsResult = {
  /** Items in the sample that every one of their markers has marked. */
  checked: {
    items: number;
    marked: number;
    right: number;
    bySet: Record<SetName, { marked: number; right: number }>;
  };
  broken: { items: number; marked: number; wrongly: number };
  /** Items marked by both markers, and how many of those the two marked alike. */
  both: { items: number; same: number };
};

/** Facts right from the manifest and the marker sheets. An item with a missing mark is not marked. A fact is Right only when every marker who saw it says right. */
export async function readFacts(folder: string): Promise<FactsResult | null> {
  const raw = await maybe(join(folder, FILES.factsManifest));
  if (raw === null) return null;
  const manifest = factManifest.parse(raw);
  const marks = new Map<string, Map<number, string>>();
  for (const n of [1, 2] as const) {
    const sheet = await maybe(join(folder, FILES.marker(n)));
    if (sheet === null) continue;
    for (const it of markerSheet.parse(sheet).items) {
      if (it.mark) marks.set(it.item, (marks.get(it.item) ?? new Map()).set(n, it.mark));
    }
  }
  const out: FactsResult = {
    checked: {
      items: 0,
      marked: 0,
      right: 0,
      bySet: { A: { marked: 0, right: 0 }, B: { marked: 0, right: 0 }, C: { marked: 0, right: 0 } },
    },
    broken: { items: 0, marked: 0, wrongly: 0 },
    both: { items: 0, same: 0 },
  };
  for (const it of manifest.items as FactItem[]) {
    const m = marks.get(it.item);
    const full = it.markers.every((n) => m?.has(n));
    const right = it.markers.every((n) => m?.get(n) === "right");
    if (it.markers.length === 2 && full) {
      out.both.items += 1;
      if (m?.get(1) === m?.get(2)) out.both.same += 1;
    }
    const bucket = it.kind === "checked" ? out.checked : out.broken;
    bucket.items += 1;
    if (!full) continue;
    bucket.marked += 1;
    if (it.kind === "checked") {
      if (right) out.checked.right += 1;
      if (it.set) {
        out.checked.bySet[it.set].marked += 1;
        if (right) out.checked.bySet[it.set].right += 1;
      }
    } else if (right) out.broken.wrongly += 1;
  }
  return out;
}

const pairManifest = z.object({
  items: z.array(
    z.object({
      item: z.string(),
      a: z.string(),
      b: z.string(),
      call: z.enum(["merged", "suggested", "apart"]),
    }),
  ),
});
const pairSheet = z.object({
  items: z.array(
    z.object({
      item: z.string(),
      answer: z.union([z.literal(""), z.null(), z.enum(["same", "different", "not_sure"])]),
    }),
  ),
});

export async function readPairs(folder: string) {
  const raw = await maybe(join(folder, FILES.pairsManifest));
  if (raw === null) return null;
  const manifest = pairManifest.parse(raw);
  const sheet = await maybe(join(folder, FILES.pairsSheet));
  const answers = new Map(
    (sheet === null ? [] : pairSheet.parse(sheet).items).map((i) => [
      i.item,
      i.answer ? (i.answer as PairAnswer) : null,
    ]),
  );
  return scorePairs(
    manifest.items.map((p: PairItem) => ({ call: p.call, answer: answers.get(p.item) ?? null })),
  );
}

const pieceManifest = z.object({ items: z.array(z.object({ item: z.string() })) });
const pieceSheet = z.object({
  items: z.array(
    z.object({
      item: z.string(),
      done: z.boolean(),
      facts: z.array(
        z.object({
          fact: z.string().nullable(),
          caught: z.union([z.literal(""), z.null(), z.enum(["yes", "no"])]),
        }),
      ),
    }),
  ),
});

export async function readPieces(folder: string) {
  const raw = await maybe(join(folder, FILES.piecesManifest));
  if (raw === null) return null;
  const manifest = pieceManifest.parse(raw);
  const sheet = await maybe(join(folder, FILES.piecesSheet));
  const by = new Map((sheet === null ? [] : pieceSheet.parse(sheet).items).map((i) => [i.item, i]));
  return scorePieces(
    manifest.items.map((p: Pick<PieceItem, "item">) => {
      const s = by.get(p.item);
      const listed = (s?.facts ?? []).filter((f) => (f.fact ?? "").trim() !== "");
      return {
        done: s?.done ?? false,
        facts: listed.map((f) => ({
          caught: f.caught === "yes" ? true : f.caught === "no" ? false : null,
        })),
      };
    }),
  );
}
