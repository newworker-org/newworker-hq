// The worker loop as one file, for the image of infra/work/Dockerfile.
//
//   node infra/work/bundle.mjs [out-file [entry]]      default: services/access/dist/cli/work-run.mjs
//
// The test copy's image (infra/test/Dockerfile) makes three more: the page and its API (server.ts), the program that works
// on the runs of customers' teams (cli/case-runner.ts), and the one that opens a PDF for it (pages/pdf-inside.mjs).
//
// The bundle must stand four folders below the folder that holds config/ and workers/
// (in the image: /app/services/access/dist/cli/work-run.mjs under /app). Every reader of a
// config file finds the repository's root as four folders above its own file, and in one
// bundle every module's import.meta.dirname is the bundle's folder. So this script refuses a
// bundle in which a module at another depth asks for its own folder, and one in which a
// module other than work-run.ts would start itself as a script.

import { readFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { build } from "esbuild";

const ROOT = resolve(import.meta.dirname, "..", "..");
const SRC = join(ROOT, "services", "access", "src");
const ENTRY = join(SRC, "cli", "work-run.ts");
/** The page and its API on Node. It starts by being read, so it has no guard to look for. */
export const SERVER = join(SRC, "server.ts");
/** The program that works on the runs of customers' teams. */
export const RUNNER = join(SRC, "cli", "case-runner.ts");
/** The program that opens a stranger's PDF. It stands beside the one that starts it, by this name (src/pages/pdf.ts). */
export const PDF = join(SRC, "pages", "pdf-inside.mjs");
export const DEFAULT_OUT = join(ROOT, "services", "access", "dist", "cli", "work-run.mjs");

/**
 * Why a module of the bundle would go wrong in it, or null. `file` is its absolute path, `text`
 * its source. Only our own code is looked at: packages never read config/.
 */
export function faultOf(file, text, entry = ENTRY) {
  if (!file.startsWith(SRC + sep)) return null;
  const where = relative(ROOT, file);
  // services/access/src/<folder>/<file>: four folders above it is the root, as above the bundle.
  const folder = relative(SRC, dirname(file));
  const atDepth = folder !== "" && !folder.includes(sep);
  if (/import\.meta\.(dirname|url|filename)/.test(text) && !atDepth) {
    return `${where} asks for its own folder, but is not four folders below the root`;
  }
  if (file !== entry && /import\.meta\.filename === process\.argv\[1\]/.test(text)) {
    return `${where} would start itself as a script inside the bundle`;
  }
  return null;
}

/** Bundles the loop, or another entry, into `out`; returns its size in bytes, or throws with every fault. */
export async function bundle(out = DEFAULT_OUT, entry = ENTRY) {
  const result = await build({
    entryPoints: [entry],
    outfile: out,
    bundle: true,
    platform: "node",
    format: "esm",
    target: "node22",
    // playwright-core (P.3: the reports' PDFs) reads its own files at run time, so it ships beside the bundle as its
    // package (infra/work/Dockerfile), never inside it.
    external: ["pg-native", "playwright-core"],
    // CommonJS packages inside an ES module bundle still call require().
    banner: {
      js: 'import { createRequire as __hqRequire } from "node:module"; const require = __hqRequire(import.meta.url);',
    },
    metafile: true,
    legalComments: "none",
    logLevel: "warning",
  });
  const faults = [];
  for (const input of Object.keys(result.metafile.inputs)) {
    const file = resolve(process.cwd(), input);
    if (!file.startsWith(SRC + sep)) continue;
    const fault = faultOf(file, readFileSync(file, "utf8"), entry);
    if (fault !== null) faults.push(fault);
  }
  if (faults.length > 0) throw new Error(faults.join("\n"));
  return readFileSync(out).length;
}

if (process.argv[1] && import.meta.filename === resolve(process.argv[1])) {
  const out = resolve(process.argv[2] ?? DEFAULT_OUT);
  bundle(out, process.argv[3] ? resolve(process.argv[3]) : ENTRY).then(
    (bytes) => {
      const name = out.startsWith(ROOT + sep) ? relative(ROOT, out) : out;
      console.log(`${name}: ${(bytes / 1024 / 1024).toFixed(1)} MB`);
    },
    (cause) => {
      console.error(cause instanceof Error ? cause.message : String(cause));
      process.exit(1);
    },
  );
}
