// Step (c): code decides on the model's reply (design section 3 step 6). All must hold, else no
// mark and one refusal code. Pure: no database, no model.

import { fold } from "../work/fold.js";
import { findAll, normal } from "../work/quote.js";
import { datesIn, MONTHS } from "../work/reader-text.js";
import { laterPassage, newSideRefusal, orderDate, quoteDate } from "./candidates.js";
import type { Decision, FactRow, PassageText, Reply } from "./types.js";

/** The replacing quote must hold at least this many words: a lone "değiştirilmiştir" proves nothing (call). */
export const MIN_QUOTE_WORDS = 5;

/** Words after a month that make it a start or an end ("Mart'tan itibaren"), not a period. */
const EDGE_WORDS = ["itibar", "sonra", "kadar", "başla", "from", "until", "since"];

/**
 * The months, quarters and years a text names as the period it is about (trap 5): "Ocak 2025",
 * "1. çeyrek", "Q2", "2024 yılı". A full date (day, month, year) is cut out first: it is when
 * something starts, not a period. A month followed within three words by a start or end word is
 * left out too (call).
 */
export function periodsOf(text: string): Set<string> {
  let t = text.normalize("NFC");
  for (const d of [...datesIn(t)].sort((a, b) => b.start - a.start))
    t = `${t.slice(0, d.start)} ${t.slice(d.end)}`;
  const words = fold(t).match(/[\p{L}\p{N}]+/gu) ?? [];
  const out = new Set<string>();
  words.forEach((w, i) => {
    const month = MONTHS.find(([name]) => w.startsWith(name));
    if (month) {
      const next = words.slice(i + 1, i + 4);
      if (next.some((n) => EDGE_WORDS.some((e) => n.startsWith(e)))) return;
      const year = /^\d{4}$/.test(next[0] ?? "") ? `-${next[0]}` : "";
      out.add(`m${month[1]}${year}`);
    }
    if (/^q[1-4]$/.test(w)) out.add(`q${w.slice(1)}`);
    if (/^[1-4]$/.test(w) && (words[i + 1] ?? "").startsWith("çeyre")) out.add(`q${w}`);
    if (/^\d{4}$/.test(w) && (words[i + 1] ?? "").startsWith("yıl")) out.add(`y${w}`);
  });
  return out;
}

/** Both facts name a period in their own text, and not the same one: a series, never a change. */
export function isSeries(a: FactRow, b: FactRow): boolean {
  const pa = periodsOf(`${a.statement} ${a.quote}`);
  const pb = periodsOf(`${b.statement} ${b.quote}`);
  if (pa.size === 0 || pb.size === 0) return false;
  return pa.size !== pb.size || [...pa].some((x) => !pb.has(x));
}

/**
 * The mark for `newer` against the candidate the reply names, or the first refusal. `candidates`
 * are the ones sent to the model, in the order they were numbered (from 1). The quote is looked for
 * word for word in the new paper's passages with the one quote finder; the new fact's own passage
 * is tried first, then the others in order.
 */
export function decide(
  newer: FactRow,
  candidates: FactRow[],
  reply: Reply | null,
  newerPassages: PassageText[],
): Decision {
  // The new side's own guards run again here, with its passages (draft words in the quote's
  // passage), so the out-of-order path cannot skip them (review fix).
  const side = newSideRefusal(newer, newerPassages);
  if (side !== null) return { refused: side };
  if (reply === null) return { refused: "bad_reply" };
  if (reply.replaces === null) return { refused: "none_named" };
  const old = candidates[reply.replaces - 1];
  if (!old) return { refused: "bad_reply" };
  if (reply.status !== "in_force") return { refused: "status_not_in_force" };
  if (reply.scope !== "yes") return { refused: "scope_not_yes" };

  const ordered = [
    ...newerPassages.filter((p) => p.id === newer.passageId),
    ...[...newerPassages].filter((p) => p.id !== newer.passageId).sort((a, b) => a.order - b.order),
  ];
  let hit: { passage: PassageText; start: number; end: number; text: string } | null = null;
  for (const p of ordered) {
    const f = findAll(p.body, reply.quote)[0];
    if (f) {
      hit = { passage: p, ...f };
      break;
    }
  }
  if (!hit) return { refused: "quote_not_found" };
  if ((normal(hit.text).text.match(/[\p{L}\p{N}]+/gu) ?? []).length < MIN_QUOTE_WORDS)
    return { refused: "quote_not_found" };
  if (normal(old.quote).text.includes(normal(hit.text).text)) return { refused: "quote_in_old" };
  if (isSeries(old, newer)) return { refused: "series" };

  const oldDate = orderDate(old);
  const closeOn = orderDate(newer) ?? quoteDate(hit.text);
  if (closeOn === null) return { refused: "no_date" };
  // The table's check (true_to >= true_from) on any basis; for a stated date not_later covers it too.
  if (old.trueFrom !== null && closeOn < old.trueFrom.slice(0, 10)) return { refused: "period" };
  if (oldDate === null || !(oldDate < closeOn)) return { refused: "not_later" };
  if (old.paper.recordId === newer.paper.recordId) {
    // Trap 9: a later passage AND a later date; the found sentence lies after the old one too.
    const foundLater = old.passageOrder !== null && hit.passage.order > old.passageOrder;
    if (!laterPassage(old, newer) || !foundLater) return { refused: "not_later" };
  }

  return {
    mark: {
      newId: newer.id,
      oldId: old.id,
      closeOn,
      passageId: hit.passage.id,
      start: hit.start,
      end: hit.end,
      status: reply.status,
      scope: reply.scope,
    },
  };
}
