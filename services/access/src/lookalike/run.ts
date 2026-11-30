// The look-alike run (task B1b). For each source file: the small model lists its names once (kept in
// a work file, so a second launch does not ask again); code then builds about 14 look-alikes
// from seeded pools, checks each one, and writes it under <out>/<stem>/<n>.md with one manifest line.
// A launch can be picked up again: a look-alike that is there is never written over, and the same
// seeds give the same names, so the ones still to make come out as they would have.
//
// Outputs hold text made from our own files and never go into the repository.

import { existsSync, readFileSync } from "node:fs";
import { appendFile, mkdir, readdir, writeFile } from "node:fs/promises";
import { basename, dirname, extname, join, sep } from "node:path";
import { realPath } from "../exam/folders.js";
import type { Parts } from "../measure/run.js";
import { start } from "../measure/run.js";
import type { LoopDeps } from "../work/run.js";
import { checkLookalike, REFUSALS } from "./check.js";
import { flat } from "./flat.js";
import type { Entity } from "./names.js";
import { readSource } from "./source.js";
import { analyze, type NameMap, render, type Taken } from "./swap.js";

const REPO_ROOT = join(import.meta.dirname, "..", "..", "..", "..");
type Say = (line: string) => void;

export const DEFAULT_PER_FILE = 14;
const ATTEMPTS = 6;

/** The same seed gives the same look-alike: a number from the file's name, the look-alike's number and the try. */
export function seedOf(base: number, stem: string, n: number, attempt: number): number {
  let h = base >>> 0;
  for (const ch of `${stem}#${n}#${attempt}`)
    h = (Math.imul(h ^ ch.charCodeAt(0), 16777619) + 0x9e3779b9) >>> 0;
  return h;
}

export const refusedOut = (out: string): string | null => {
  const real = realPath(out);
  const root = realPath(REPO_ROOT);
  return real === root || real.startsWith(root + sep)
    ? `${out} is inside the repository. Look-alikes are made from our files and never go in it, so nothing was written.`
    : null;
};

export type FileCounts = {
  made: number;
  names: number;
  numbers: number;
  dates: number;
  refused: Record<string, number>;
  gaveUp: number;
  endingsFixed: number;
  endingsLeft: number;
};
const none = (): FileCounts => ({
  made: 0,
  names: 0,
  numbers: 0,
  dates: 0,
  refused: Object.fromEntries(REFUSALS.map((r) => [r, 0])),
  gaveUp: 0,
  endingsFixed: 0,
  endingsLeft: 0,
});

/** Builds the look-alikes of one text. `write` gets each accepted one (null: it was there already). Pure apart from `write`. */
export async function makeFor(
  text: string,
  entities: Entity[],
  input: { stem: string; seed: number; perFile: number },
  write: (
    n: number,
    rendered: {
      text: string;
      names: NameMap;
      stats: ReturnType<typeof render>["stats"];
      seed: number;
      attempt: number;
      refusedBefore: Record<string, number>;
    },
  ) => Promise<boolean>,
): Promise<FileCounts> {
  const a = analyze(text, entities);
  const taken: Taken = new Map();
  const siblings: NameMap[] = [];
  const counts = none();
  for (let n = 1; n <= input.perFile; n++) {
    const refusedBefore: Record<string, number> = {};
    let done = false;
    for (let attempt = 0; attempt < ATTEMPTS && !done; attempt++) {
      const seed = seedOf(input.seed, input.stem, n, attempt);
      const snapshot = new Map([...taken].map(([k, v]) => [k, new Set(v)]));
      const r = render(a, seed, taken);
      const why = checkLookalike(a, r.text, r.names, siblings);
      if (why.length > 0) {
        taken.clear();
        for (const [k, v] of snapshot) taken.set(k, v);
        for (const w of why) {
          counts.refused[w.kind] = (counts.refused[w.kind] ?? 0) + 1;
          refusedBefore[w.kind] = (refusedBefore[w.kind] ?? 0) + 1;
        }
        continue;
      }
      siblings.push(r.names);
      const wrote = await write(n, { ...r, seed, attempt, refusedBefore });
      if (wrote) {
        counts.made += 1;
        counts.names += Object.values(r.stats.names).reduce((x, y) => x + y, 0);
        counts.numbers += r.stats.numbers + r.stats.codes;
        counts.dates += r.stats.dates;
        counts.endingsFixed += r.stats.endingsFixed;
        counts.endingsLeft += r.stats.endingsLeft;
      }
      done = true;
    }
    if (!done) counts.gaveUp += 1;
  }
  return counts;
}

const workFile = (out: string, stem: string) =>
  join(dirname(out), "lookalike-work", `${stem}.names.json`);

export async function runLookalikes(
  parts: Parts,
  loop: LoopDeps,
  input: {
    slug: string;
    sources: string;
    out: string;
    seed: number;
    perFile: number;
    files?: string[];
    namesOnly: boolean;
  },
  say: Say,
): Promise<number> {
  const bad = refusedOut(input.out);
  if (bad) {
    say(bad);
    return 1;
  }
  const names = (await readdir(input.sources)).filter((f) => !f.startsWith(".")).sort();
  // The text comes from run 4's Brain (hq_proof4), exported once to <sources>; a sidecar file next to the
  // folder holds each record's real name, hash and kind of document (the manifest uses them).
  const sidecarPath = join(dirname(input.sources), `${basename(input.sources)}.hashes.json`);
  const sidecar: Record<string, { record_title: string; sha256: string; kind: string }> =
    existsSync(sidecarPath) ? JSON.parse(readFileSync(sidecarPath, "utf8")) : {};
  const byKind: Record<string, number> = {};
  const chosen = input.files
    ? names.filter((f) => input.files?.some((p) => f.startsWith(p)))
    : names;
  if (chosen.length === 0) {
    say("No source file matched.");
    return 1;
  }
  const s = await start(parts, loop, input.slug, say);
  if (!s) return 1;
  const total = none();
  let noNames = 0;
  for (const file of chosen) {
    if (s.state.stopped) break;
    const stem = basename(file, extname(file));
    const src = await readSource(join(input.sources, file));
    const info = sidecar[file];
    if (src.text.trim().length < 200) {
      say(`${stem}: only ${src.text.trim().length} characters of text, so no look-alike was made.`);
      continue;
    }
    const cache = workFile(input.out, stem);
    let entities: Entity[];
    if (existsSync(cache)) {
      entities = JSON.parse(readFileSync(cache, "utf8")).entities as Entity[];
    } else {
      const { result, why } = await s.run({ kind: "names", text: src.text });
      if (result?.kind !== "names" || result.failed > 0) {
        say(
          `${stem}: names not listed (${result?.kind === "names" ? `${result.failed} piece(s) failed` : why}). Skipped.`,
        );
        continue;
      }
      entities = result.entities;
      await mkdir(dirname(cache), { recursive: true });
      await writeFile(cache, JSON.stringify({ file, sha256: src.sha256, entities }), {
        mode: 0o600,
      });
      say(
        `${stem}: ${entities.length} names listed (${result.pieces} piece(s), ${result.dropped} dropped as not in the text).`,
      );
    }
    if (input.namesOnly) continue;
    if (entities.length === 0) {
      noNames += 1;
      say(`${stem}: no names found, so no look-alike was made (it would keep the names).`);
      continue;
    }
    const dir = join(input.out, stem);
    await mkdir(dir, { recursive: true });
    const c = await makeFor(
      src.text,
      entities,
      { stem, seed: input.seed, perFile: input.perFile },
      async (n, r) => {
        const ownerWord = flat(r.names.at(-1)?.word ?? "x").replace(/[^a-z0-9]+/g, "-");
        const kindWord = (info?.kind ?? "doc").replace(/[^a-z0-9]+/gi, "-").toLowerCase();
        // Its own made-up company is in the file name; the first line of the text says whose paper it is.
        const fileName = `${n}-ornek-${ownerWord}-${kindWord}.md`
          .replace(/-+\.md$/, ".md")
          .replace(/-{2,}/g, "-");
        if ((await readdir(dir)).some((f) => f.startsWith(`${n}-`))) return false;
        try {
          await writeFile(join(dir, fileName), r.text, { flag: "wx", mode: 0o644 });
        } catch (e) {
          if ((e as NodeJS.ErrnoException).code === "EEXIST") return false;
          throw e;
        }
        const kind = info?.kind ?? "unknown";
        byKind[kind] = (byKind[kind] ?? 0) + 1;
        await appendFile(
          join(input.out, "manifest.jsonl"),
          `${JSON.stringify({
            tag: "look-alike",
            kind,
            original: info?.record_title ?? file,
            original_sha256: info?.sha256 || src.sha256,
            lookalike: `${stem}/${fileName}`,
            load_name: fileName,
            owner: r.names.at(-1)?.full,
            seed: r.seed,
            attempt: r.attempt,
            replaced: {
              names: r.stats.names,
              numbers: r.stats.numbers,
              codes: r.stats.codes,
              dates: r.stats.dates,
              links: r.stats.links,
            },
            endings: { fixed: r.stats.endingsFixed, left: r.stats.endingsLeft },
            refused_before: r.refusedBefore,
            bytes: Buffer.byteLength(r.text),
          })}\n`,
        );
        return true;
      },
    );
    total.made += c.made;
    total.names += c.names;
    total.numbers += c.numbers;
    total.dates += c.dates;
    total.gaveUp += c.gaveUp;
    total.endingsFixed += c.endingsFixed;
    total.endingsLeft += c.endingsLeft;
    for (const [k, v] of Object.entries(c.refused)) total.refused[k] = (total.refused[k] ?? 0) + v;
    say(
      `${stem}: made ${c.made}, names ${c.names}, numbers ${c.numbers}, dates ${c.dates}, refused by check ${JSON.stringify(c.refused)}, gave up ${c.gaveUp}`,
    );
  }
  const cost = await s.cost();
  say(
    `Look-alikes made by kind of document: ${Object.entries(byKind)
      .map(([k, v]) => `${k} ${v}`)
      .join("; ")}.`,
  );
  say(
    `Look-alikes made ${total.made}; names replaced ${total.names}; numbers replaced ${total.numbers}; dates replaced ${total.dates}.`,
  );
  say(
    `Refused by the check: ${Object.entries(total.refused)
      .map(([k, v]) => `${k} ${v}`)
      .join(
        ", ",
      )}; given up after ${ATTEMPTS} tries ${total.gaveUp}; files with no names ${noNames}.`,
  );
  say(`Turkish endings fixed ${total.endingsFixed}, left ${total.endingsLeft}.`);
  say(`Money spent: $${cost}.`);
  return s.state.stopped ? 1 : 0;
}
