// The look at the five keys of the test copy (scripts/lib/test-copy-keys.ts), run by .github/workflows/test-copy-keys.yml:
//   pnpm exec tsx scripts/test-copy-keys.ts place   is the environment "test" there, and limited to our branch?
//   pnpm exec tsx scripts/test-copy-keys.ts place maybe    the same, and "not there yet" is no fault (the deploy, before
//                                                   the keys are)
//   pnpm exec tsx scripts/test-copy-keys.ts keys    the five keys
// Exit status: 0 all right, 1 something is missing or wrong, 2 typed wrong.

import { appendFileSync } from "node:fs";
import { loadConfig } from "./lib/config.js";
import { checkKeys, checkPlace, lookAt } from "./lib/test-copy-keys.js";
import { readPlace } from "./lib/test-copy-place.js";

async function main(what: string | undefined, maybe: boolean): Promise<number> {
  const { env } = process;
  if (what === "place") {
    const { there, lines } = await checkPlace(
      env.GITHUB_REPOSITORY ?? "",
      env.GITHUB_TOKEN ?? "",
      fetch,
    );
    console.log(lines.join("\n"));
    const ready = there && lines.every((l) => l.startsWith("ok"));
    if (env.GITHUB_OUTPUT) appendFileSync(env.GITHUB_OUTPUT, `there=${there}\nready=${ready}\n`);
    return ready || (maybe && !there) ? 0 : 1;
  }
  if (what === "keys") {
    const models = new Set(loadConfig().routes.map((r) => r.model));
    const { ok, lines } = await checkKeys(env, {
      fetch,
      database: lookAt,
      place: readPlace(),
      models: [...models].filter((m) => m.startsWith("claude-")),
    });
    console.log(lines.join("\n"));
    return ok ? 0 : 1;
  }
  console.log("usage: tsx scripts/test-copy-keys.ts place|keys");
  return 2;
}

main(process.argv[2], process.argv[3] === "maybe").then(
  (status) => process.exit(status),
  // The words of an error may hold an address, and this log is public.
  () => {
    console.log("The look itself broke. Nothing was changed.");
    process.exit(1);
  },
);
