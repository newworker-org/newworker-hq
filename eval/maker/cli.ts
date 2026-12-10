// pnpm maker make --shape <name> --seed <n> --out <folder>
// pnpm maker count --key <key file>

import { parseArgs } from "node:util";
import { makeCompany } from "./maker.js";
import { countKey, readKey, writeMade } from "./out.js";
import { loadShape } from "./shape.js";

const USAGE = `usage:
  pnpm maker make --shape <name> --seed <n> --out <folder>
  pnpm maker count --key <key file>`;

function main(argv: string[]): void {
  const [command, ...rest] = argv;
  const { values } = parseArgs({
    args: rest,
    options: {
      shape: { type: "string" },
      seed: { type: "string" },
      out: { type: "string" },
      key: { type: "string" },
    },
  });
  if (command === "make") {
    if (!values.shape || values.seed === undefined || !values.out) throw new Error(USAGE);
    const seed = Number(values.seed);
    if (!Number.isInteger(seed) || seed < 0) throw new Error("--seed must be a whole number");
    const shape = loadShape(values.shape);
    const made = makeCompany(shape, values.shape, seed);
    writeMade(made, values.out);
    console.log(`wrote ${made.files.length} files and key.json to ${values.out}`);
    console.log(`company: ${made.key.company.name}`);
    return;
  }
  if (command === "count") {
    if (!values.key) throw new Error(USAGE);
    console.log(countKey(readKey(values.key)));
    return;
  }
  throw new Error(USAGE);
}

try {
  main(process.argv.slice(2));
} catch (err) {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
}
