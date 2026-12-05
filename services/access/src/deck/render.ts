// renderDeck: the slots and the fixed words in, one HTML document of 15 pages out.
// Plain HTML and CSS, fonts and pictures inside it as data URLs, no request to any outside host.
// Meant to be printed by a headless Chromium (Cloudflare Browser Run, or Playwright for a preview).
// Nothing here imports a Node module.

import { DECK_CSS } from "./css.js";
import { type Fixed, FixedSchema } from "./fixed.js";
import { fontFaceCss } from "./fonts.js";
import { cloudDefs, esc, PAGES } from "./pages.js";
import { type Slots, SlotsSchema } from "./slots.js";

export type RenderOptions = {
  /** Seeds the cloud: the Brain's id. The same id always gives the same deck. */
  brainId: string;
};

export function renderDeck(slots: Slots, fixed: Fixed, options: RenderOptions): string {
  // Check again here: the worker's slots and the private file both arrive as plain JSON.
  const s = SlotsSchema.parse(slots);
  const f = FixedSchema.parse(fixed);
  for (const p of f.team.people) {
    if (!p.photo.startsWith("data:")) {
      throw new Error("A photograph must be a data URL by now: resolve the file first.");
    }
  }
  const deck = { slots: s, fixed: f, brainId: options.brainId };
  const pages = PAGES.map((page) => page(deck)).join("\n");
  return `<!doctype html>
<html lang="tr">
<head>
<meta charset="utf-8">
<title>${esc(`newworker × ${s.company.name}`)}</title>
<style>${fontFaceCss()}
${DECK_CSS}</style>
</head>
<body>
${cloudDefs(deck)}
${pages}
</body>
</html>
`;
}
