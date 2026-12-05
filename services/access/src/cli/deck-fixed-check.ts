// pnpm deck:fixed:check <path>
// Checks a fixed file against the schema (src/deck/fixed.ts) and that its photographs can be read.

import { loadFixed } from "../deck/fixed-file.js";

const path = process.argv[2];
if (!path) {
  console.error("usage: pnpm deck:fixed:check <path>");
  process.exit(2);
}
try {
  loadFixed(path);
  console.log(`deck:fixed:check ok: ${path}`);
} catch (e) {
  console.error(`deck:fixed:check failed: ${e instanceof Error ? e.message : String(e)}`);
  process.exit(1);
}
