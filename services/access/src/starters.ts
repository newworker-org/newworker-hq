// The starter questions of an empty Ask (api.md, GET starters; spec ask.md C18): five picks by code, each made
// into a question by a fixed pattern. No model is called. The patterns live here, not in config/ as C18 says,
// because this runs on the Worker too, which reads no files (call). Names come from the Brain: they are data.

import type { StarterPick } from "./data/ask.js";

const PATTERNS: Record<StarterPick["from"], (name: string) => string> = {
  most_used: (name) => `${name} için son durum ne?`,
  newest_source: (name) => `${name} ne anlatıyor?`,
  clash: () => "Hangi bilgiler birbiriyle çelişiyor?",
  newest_gap: (name) => `${name} neden eksik?`,
  most_checked: (name) => `${name} hakkında ne biliyoruz?`,
};

/** A starter's text: the pattern of its kind with the pick's name, cut to one line of at most 120 characters. */
export function starterText(pick: StarterPick): string {
  const name = pick.name.replace(/\s+/g, " ").trim().slice(0, 80);
  return PATTERNS[pick.from](name);
}

/** At most five starters, one per kind, never the same text twice. */
export function startersOf(picks: StarterPick[]) {
  const seen = new Set<string>();
  const out: { text: string; from: StarterPick["from"]; ref: StarterPick["ref"] }[] = [];
  for (const pick of picks) {
    const text = starterText(pick);
    if (seen.has(text)) continue;
    seen.add(text);
    out.push({ text, from: pick.from, ref: pick.ref });
  }
  return out.slice(0, 5);
}
