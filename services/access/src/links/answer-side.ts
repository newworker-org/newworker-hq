// Task P9: what the Answerer adds when a sent passage belongs to an old or a new paper of a link. The notes are
// plain sentences before the question; the extras (at most 2) are the proof passage and the newer paper's best
// passage. A paper with no link, and a Brain with no links, change nothing: the prompt is what it was.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { CORE_SCHEMA, load } from "js-yaml";
import type { AskerView } from "../data/answer.js";
import type { PacketPassage } from "../data/passages.js";
import { fold } from "../work/fold.js";
import { type SentPassage, sendPassages } from "../work/passages.js";
import type { Tools } from "../work/run.js";
import { judgeOwner, pairAllowed } from "./owner.js";
import { chainSentence, linkSentence, newestOf, type PaperLink, pickExtras } from "./sentence.js";

const wordsOf = (t: string) =>
  fold(t)
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w.length > 3);

/** Links still allowed now: the owner is judged again (a new alias may forbid an old link). */
export function allowedLinks(links: readonly PaperLink[]): PaperLink[] {
  return links.filter((l) => {
    const own = new Set(l.ownKeys ?? []);
    return pairAllowed(judgeOwner(l.oldMeta, own), judgeOwner(l.newMeta, own), true);
  });
}

export type LinkAdd = { notes: string[]; extras: SentPassage[] };

export async function linkNotes(
  tools: Tools,
  view: AskerView,
  question: string,
  ordered: readonly PacketPassage[],
  sent: readonly SentPassage[],
): Promise<LinkAdd> {
  const none: LinkAdd = { notes: [], extras: [] };
  const recordOf = new Map(ordered.map((p) => [p.id, p.recordId]));
  const rank = new Map<string, number>();
  for (const [i, p] of sent.entries()) {
    const r = recordOf.get(p.id);
    if (r !== undefined && !rank.has(r)) rank.set(r, i);
  }
  if (rank.size === 0) return none;
  const links = allowedLinks(await tools.brain.answers.linksSeenBy(view, [...rank.keys()]));
  if (links.length === 0) return none;

  const byOld = new Map<string, PaperLink[]>();
  for (const l of links) byOld.set(l.oldRecordId, [...(byOld.get(l.oldRecordId) ?? []), l]);
  const notes: string[] = [];
  const wanted: { rank: number; proof: string | null; best: string | null; record: string }[] = [];
  for (const [record, at] of rank) {
    const newest = newestOf(record, byOld);
    if (newest) {
      // The paper in the answer is the first of the chain, whatever the last link says: "A was replaced, through B, by C".
      notes.push(chainSentence(newest));
      wanted.push({
        rank: at,
        proof: newest.link.proofPassageId,
        best: null,
        record: newest.link.newRecordId,
      });
      continue;
    }
    // A paper that replaced another: told once, from its own link.
    const replaced = links.filter((l) => l.newRecordId === record);
    if (replaced.length === 1) notes.push(linkSentence(replaced[0] as PaperLink, "new"));
  }
  if (notes.length === 0) return none;

  // Extras: at most 2 in all, by the rank of the old passage; fetched inside the asker's view.
  const sentIds = new Set(sent.map((p) => p.id));
  const records = [...new Set(wanted.map((w) => w.record))];
  const proofs = wanted
    .map((w) => w.proof)
    .filter((x): x is string => x !== null && !sentIds.has(x));
  const fetched = await tools.brain.answers.extraPassages(view, {
    ids: proofs,
    recordIds: records,
  });
  const q = new Set(wordsOf(question));
  for (const w of wanted) {
    let top = -1;
    for (const p of fetched.filter((f) => f.recordId === w.record)) {
      const n = wordsOf(p.body).filter((x) => q.has(x)).length;
      if (n > top) {
        top = n;
        w.best = p.id;
      }
    }
  }
  const pick = pickExtras(wanted, sentIds);
  const have = new Map(fetched.map((p) => [p.id, p]));
  const packets: PacketPassage[] = pick.flatMap((id) => {
    const p = have.get(id);
    return p
      ? [
          {
            id: p.id,
            recordId: p.recordId,
            recordTitle: p.title,
            recordDate: p.docDate,
            body: p.body,
            anchors: p.anchors,
            score: 0,
          },
        ]
      : [];
  });
  const extras = sendPassages(packets).map((p, i) => ({ ...p, index: sent.length + i }));
  return { notes, extras };
}

// ---------- Task R19a2: the answer reads the end date (switch reader_end_dates, off) ----------

const REPO_ROOT = join(import.meta.dirname, "..", "..", "..", "..");

/**
 * The switch `reader_end_dates`. Another task adds it to config/search.yaml and its reader; until that is on main this
 * reads the same key from the same file and answers false when the key or the file is missing (off = today).
 */
export function readerEndDatesOn(file = join(REPO_ROOT, "config", "search.yaml")): boolean {
  try {
    const c = load(readFileSync(file, "utf8"), { schema: CORE_SCHEMA });
    return (
      typeof c === "object" &&
      c !== null &&
      (c as Record<string, unknown>).reader_end_dates === true
    );
  } catch {
    return false;
  }
}

/** The most extras (passages added after the best 20) the old-against-new code may add in all (P9's cap). */
export const MAX_EXTRAS = 2;
/** The most "was replaced" lines in one question (call). */
export const MAX_REPLACED_LINES = 6;
const SHOWN = 160;

const shown = (t: string) => {
  const one = t.replace(/\s+/gu, " ").trim();
  return one.length > SHOWN ? `${one.slice(0, SHOWN - 1)}…` : one;
};

/** The one plain line of an old fact that a newer fact replaced. */
export const replacedSentence = (oldStatement: string, date: string, newStatement: string) =>
  `The fact '${shown(oldStatement)}' was replaced on ${date} by '${shown(newStatement)}'.`;

/**
 * For the passages sent: marks the quotes of live, checked newer facts as `keep` (the same-sentence rule), and for each
 * old fact read from a sent passage that a live, checked newer fact replaced, writes one line and marks the old quote
 * `told` (so the quote check accepts it: "what was it" is not refused). The newer fact's passage is added as an extra
 * when it was not sent, within MAX_EXTRAS in all (`extrasHeld` already added by the links). Parameters only, through the
 * one data module.
 */
export async function replacedLines(
  tools: Tools,
  view: AskerView,
  sent: readonly SentPassage[],
  extrasHeld: number,
): Promise<LinkAdd> {
  const none: LinkAdd = { notes: [], extras: [] };
  const find = tools.brain.answers.replacedFacts;
  if (!find || sent.length === 0) return none;
  const rows = await find(view, [...new Set(sent.map((p) => p.id))]);
  if (rows.length === 0) return none;
  const byId = new Map(sent.map((p) => [p.id, p]));
  const add = (p: SentPassage | undefined, key: "keep" | "told", q: string) => {
    if (!p) return;
    const list = p[key] ?? [];
    if (!list.includes(q)) list.push(q);
    p[key] = list;
  };
  for (const r of rows) add(byId.get(r.newPassageId), "keep", r.newQuote);
  const notes: string[] = [];
  const wanted: string[] = [];
  for (const r of rows) {
    const old = byId.get(r.oldPassageId);
    if (!old || r.replacedOn === null || notes.length >= MAX_REPLACED_LINES) continue;
    const line = replacedSentence(r.oldStatement, r.replacedOn, r.newStatement);
    if (notes.includes(line)) continue;
    notes.push(line);
    add(old, "told", r.oldQuote);
    if (!byId.has(r.newPassageId) && !wanted.includes(r.newPassageId)) wanted.push(r.newPassageId);
  }
  const room = Math.max(0, MAX_EXTRAS - extrasHeld);
  const take = wanted.slice(0, room);
  const fetched = take.length
    ? await tools.brain.answers.extraPassages(view, { ids: take, limitPerRecord: 1 })
    : [];
  const have = new Map(fetched.map((p) => [p.id, p]));
  const packets: PacketPassage[] = take.flatMap((id) => {
    const p = have.get(id);
    return p
      ? [
          {
            id: p.id,
            recordId: p.recordId,
            recordTitle: p.title,
            recordDate: p.docDate,
            body: p.body,
            anchors: p.anchors,
            score: 0,
          },
        ]
      : [];
  });
  const base = sent.length;
  const extras = sendPassages(packets).map((p, i) => ({ ...p, index: base + i }));
  for (const e of extras) {
    for (const r of rows) if (r.newPassageId === e.id) add(e, "keep", r.newQuote);
  }
  return { notes, extras };
}
