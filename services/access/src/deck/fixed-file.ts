// Node only: reads a fixed file from disk, checks it, and turns the photographs it names (paths
// next to the file) into data URLs, so that renderDeck gets a file with nothing left to fetch.

import { readFileSync } from "node:fs";
import { dirname, extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { type Fixed, FixedSchema } from "./fixed.js";
import { type Slots, SlotsSchema } from "./slots.js";

const MIME: Record<string, string> = {
  ".jpg": "jpeg",
  ".jpeg": "jpeg",
  ".png": "png",
  ".webp": "webp",
};

export function loadFixed(path: string): Fixed {
  const file = resolve(path);
  const raw: unknown = JSON.parse(readFileSync(file, "utf8"));
  const fixed = FixedSchema.parse(raw);
  for (const p of fixed.team.people) {
    if (p.photo.startsWith("data:")) continue;
    const kind = MIME[extname(p.photo).toLowerCase()];
    if (!kind) throw new Error(`Photograph ${p.photo}: only .jpg, .png and .webp.`);
    const bytes = readFileSync(resolve(dirname(file), p.photo));
    p.photo = `data:image/${kind};base64,${bytes.toString("base64")}`;
  }
  return fixed;
}

export function loadSlots(path: string): Slots {
  return SlotsSchema.parse(JSON.parse(readFileSync(resolve(path), "utf8")));
}

/** The sample fixed words, which the repository holds. */
export const SAMPLE_FIXED = join(dirname(fileURLToPath(import.meta.url)), "fixed.ornek.json");
/** The Brain id the check and the preview draw with. Any fixed id would do. */
export const CHECK_BRAIN = "00000000-0000-4000-8000-00000000c0de";
