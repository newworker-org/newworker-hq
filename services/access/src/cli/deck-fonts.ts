// pnpm deck:fonts   writes src/deck/fonts-data.ts from the @fontsource packages.
// Only Archivo and Chivo Mono, weights 400 and 500, Latin and Latin Extended (Turkish needs both).
// Run it again only when the packages change. A test checks that the file is current.

import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const here = dirname(fileURLToPath(import.meta.url));

export const FONT_FILES = [
  {
    family: "Archivo",
    weight: 400,
    pkg: "archivo",
    file: "archivo-latin-400-normal.woff2",
    range: "latin",
  },
  {
    family: "Archivo",
    weight: 400,
    pkg: "archivo",
    file: "archivo-latin-ext-400-normal.woff2",
    range: "ext",
  },
  {
    family: "Archivo",
    weight: 500,
    pkg: "archivo",
    file: "archivo-latin-500-normal.woff2",
    range: "latin",
  },
  {
    family: "Archivo",
    weight: 500,
    pkg: "archivo",
    file: "archivo-latin-ext-500-normal.woff2",
    range: "ext",
  },
  {
    family: "Chivo Mono",
    weight: 400,
    pkg: "chivo-mono",
    file: "chivo-mono-latin-400-normal.woff2",
    range: "latin",
  },
  {
    family: "Chivo Mono",
    weight: 400,
    pkg: "chivo-mono",
    file: "chivo-mono-latin-ext-400-normal.woff2",
    range: "ext",
  },
  {
    family: "Chivo Mono",
    weight: 500,
    pkg: "chivo-mono",
    file: "chivo-mono-latin-500-normal.woff2",
    range: "latin",
  },
  {
    family: "Chivo Mono",
    weight: 500,
    pkg: "chivo-mono",
    file: "chivo-mono-latin-ext-500-normal.woff2",
    range: "ext",
  },
] as const;

export function buildFontsModule(): string {
  const lines = [
    "// Written by `pnpm deck:fonts`. Do not edit by hand.",
    "export const FONT_DATA: { family: string; weight: number; range: string; base64: string }[] = [",
  ];
  for (const f of FONT_FILES) {
    const path = join(
      dirname(require.resolve(`@fontsource/${f.pkg}/package.json`)),
      "files",
      f.file,
    );
    const b64 = readFileSync(path).toString("base64");
    lines.push(
      `  { family: ${JSON.stringify(f.family)}, weight: ${f.weight}, range: ${JSON.stringify(f.range)}, base64: "${b64}" },`,
    );
  }
  lines.push("];", "");
  return lines.join("\n");
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  writeFileSync(join(here, "../deck/fonts-data.ts"), buildFontsModule());
  console.log("wrote src/deck/fonts-data.ts");
}
