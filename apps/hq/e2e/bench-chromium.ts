// Where the browser tests find Chromium: $HQ_E2E_CHROMIUM, else /opt/pw-browsers/chromium.
// Shared by bench.ts and walk.ts (bench.ts runs its test when imported, so it cannot be the home).

import { existsSync } from "node:fs";

export function findChromium(): string | null {
  const candidates = [process.env.HQ_E2E_CHROMIUM, "/opt/pw-browsers/chromium"];
  return candidates.find((path): path is string => !!path && existsSync(path)) ?? null;
}
