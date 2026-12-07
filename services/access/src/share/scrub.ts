// A checked identifier (e-mail, IBAN, phone, T.C. number, plate, card number) never leaves in a
// page for a guest, also when a card field or a thing's name holds one (S4 rule 7). The same
// finders as the model's mask, kept equal to the record service's by eval/pii/samples.ornek.json.

import type { prospectPage } from "@hq/contracts";
import type { z } from "zod";
import { findIdentifiers } from "../model/finders.js";

type Page = z.infer<typeof prospectPage>;

export const MASK = "•••";

/** The text with every span of `findIdentifiers` replaced by the mask. */
export function scrub(text: string): string {
  const spans = findIdentifiers(text, Number.POSITIVE_INFINITY);
  if (spans.length === 0) return text;
  let out = "";
  let at = 0;
  for (const s of spans) {
    out += text.slice(at, s.start) + MASK;
    at = s.end;
  }
  return out + text.slice(at);
}

/**
 * Masks every string of a page that holds words: the report's lines, the card's title, tags,
 * labels and values, the Brain's, the areas' and the things' names, and the holes' labels. Ids,
 * dates, colours and codes hold none and stay as they are. Changes the page and answers how many
 * strings changed (for the log: a number only, never a text).
 */
export function scrubPage(page: Page): number {
  let changed = 0;
  const one = (text: string): string => {
    const clean = scrub(text);
    if (clean !== text) changed++;
    return clean;
  };
  const line = (l: { text: string }) => {
    l.text = one(l.text);
  };
  if (page.report) {
    const b = page.report.body;
    line(b.lead);
    for (const list of [b.notable, b.people, b.changed, b.gaps, b.next]) list.forEach(line);
  }
  if (page.card) {
    if (page.card.title !== null) page.card.title = one(page.card.title);
    page.card.tags = page.card.tags.map(one);
    for (const g of page.card.groups) {
      for (const f of g.fields) {
        f.label = one(f.label);
        if (f.value !== null) f.value = one(f.value);
      }
    }
  }
  page.map.brain.name = one(page.map.brain.name);
  page.map.brain.slug = one(page.map.brain.slug);
  for (const s of page.map.sections) s.name = one(s.name);
  for (const t of page.map.things) t.name = one(t.name);
  for (const h of page.map.holes) h.label = one(h.label);
  return changed;
}
