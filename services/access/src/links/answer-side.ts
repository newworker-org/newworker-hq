// Task P9: what the Answerer adds when a sent passage belongs to an old or a new paper of a link. The notes are
// plain sentences before the question; the extras (at most 2) are the proof passage and the newer paper's best
// passage. A paper with no link, and a Brain with no links, change nothing: the prompt is what it was.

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
