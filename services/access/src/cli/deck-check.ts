// pnpm deck:check <slots.json> [fixed.json] [--json]
// Draws the deck and measures every slot's box. Prints each slot that overflows, by name, and
// exits 1 when there is one. --json prints the same as one JSON object (for the deck worker).
// Without a fixed file it uses the sample words (src/deck/fixed.ornek.json).

import { CHECK_BRAIN, loadFixed, loadSlots, SAMPLE_FIXED } from "../deck/fixed-file.js";
import { measureHtml } from "../deck/measure.js";
import { renderDeck } from "../deck/render.js";

async function main(argv: string[]): Promise<number> {
  const json = argv.includes("--json");
  const [slotsPath, fixedPath] = argv.filter((a) => !a.startsWith("--"));
  if (!slotsPath) {
    console.error("usage: pnpm deck:check <slots.json> [fixed.json] [--json]");
    return 2;
  }
  const html = renderDeck(loadSlots(slotsPath), loadFixed(fixedPath ?? SAMPLE_FIXED), {
    brainId: CHECK_BRAIN,
  });
  const m = await measureHtml(html);
  if (json) {
    console.log(JSON.stringify(m, null, 2));
  } else if (m.ok) {
    console.log(`deck:check ok: ${m.slots} slots, none overflows.`);
  } else {
    for (const i of [...m.issues, ...m.fixedIssues]) {
      console.log(
        `page ${i.page}  ${i.slot}  ${i.kind}: box ${i.box.width}x${i.box.height}, needs ${i.needs.width}x${i.needs.height} (${i.chars} characters)`,
      );
    }
    console.log(
      `deck:check: ${m.issues.length} slot(s) and ${m.fixedIssues.length} fixed text(s) overflow.`,
    );
  }
  return m.ok ? 0 : 1;
}

process.exitCode = await main(process.argv.slice(2));
