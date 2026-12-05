// pnpm deck:check <slots.json> [fixed.json] [--json]
// Draws the deck and measures every slot's box. Prints each slot that overflows, by name (the
// slot's path in the schema, such as moments.3.with), and says so in its exit code:
//   0  every slot fits
//   1  at least one slot, or fixed text, overflows or is cut
//   2  wrong use, or a file that cannot be read
//   3  the slots file does not fit the schema (a slot longer than its maximum, a missing slot)
// --json prints one JSON object instead: the measure ({ ok, slots, issues, fixedIssues }), or
// { ok: false, schemaIssues: [{ path, code, maximum, message }] } on exit 3.
// Without a fixed file it uses the sample words (src/deck/fixed.ornek.json).

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { CHECK_BRAIN, loadFixed, SAMPLE_FIXED } from "../deck/fixed-file.js";
import { measureHtml } from "../deck/measure.js";
import { renderDeck } from "../deck/render.js";
import { SlotsSchema } from "../deck/slots.js";

async function main(argv: string[]): Promise<number> {
  const json = argv.includes("--json");
  const [slotsPath, fixedPath] = argv.filter((a) => !a.startsWith("--"));
  if (!slotsPath) {
    console.error(
      "usage: pnpm deck:check <slots.json> [fixed.json] [--json]\nexit: 0 fits, 1 overflow, 2 use, 3 schema",
    );
    return 2;
  }
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(resolve(slotsPath), "utf8"));
  } catch (e) {
    console.error(`deck:check: cannot read ${slotsPath}: ${(e as Error).message}`);
    return 2;
  }
  const parsed = SlotsSchema.safeParse(raw);
  if (!parsed.success) {
    const schemaIssues = parsed.error.issues.map((i) => ({
      path: i.path.join("."),
      code: i.code,
      maximum: "maximum" in i ? Number(i.maximum) : null,
      message: i.message,
    }));
    if (json) {
      console.log(JSON.stringify({ ok: false, schemaIssues }, null, 2));
    } else {
      for (const i of schemaIssues) {
        console.log(
          `schema  ${i.path}  ${i.code}${i.maximum === null ? "" : ` (at most ${i.maximum})`}: ${i.message}`,
        );
      }
      console.log(`deck:check: ${schemaIssues.length} slot(s) do not fit the schema.`);
    }
    return 3;
  }
  const html = renderDeck(parsed.data, loadFixed(fixedPath ?? SAMPLE_FIXED), {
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
