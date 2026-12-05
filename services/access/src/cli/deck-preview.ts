// pnpm deck:preview <slots.json> <out-dir> [fixed.json]
// Writes deck.html, deck.pdf and page-01.png to page-15.png into the folder.

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { CHECK_BRAIN, loadFixed, loadSlots, SAMPLE_FIXED } from "../deck/fixed-file.js";
import { printHtml } from "../deck/measure.js";
import { renderDeck } from "../deck/render.js";

const [slotsPath, outDir, fixedPath] = process.argv.slice(2);
if (!slotsPath || !outDir) {
  console.error("usage: pnpm deck:preview <slots.json> <out-dir> [fixed.json]");
  process.exit(2);
}
const html = renderDeck(loadSlots(slotsPath), loadFixed(fixedPath ?? SAMPLE_FIXED), {
  brainId: CHECK_BRAIN,
});
mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, "deck.html"), html);
const { pdf, pngs } = await printHtml(html);
writeFileSync(join(outDir, "deck.pdf"), pdf);
pngs.forEach((png, i) => {
  writeFileSync(join(outDir, `page-${String(i + 1).padStart(2, "0")}.png`), png);
});
console.log(`wrote ${outDir}: deck.html, deck.pdf, ${pngs.length} pictures`);
