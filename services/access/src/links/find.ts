// Task P9, Step A: from records and their words to the links to write. Pure over what the data module read, so it
// needs no database and costs no model money. Look-alikes of another company stay apart by the owner rule
// (links/owner.ts) and by the title family; a doubt is no link.

import type { ReplacePassage, ScanRecord } from "../data/links-scan.js";
import { fold } from "../work/fold.js";
import { judgeOwner, pairAllowed } from "./owner.js";
import {
  decidePair,
  familyKey,
  overlap,
  type PaperInfo,
  type ReplaceHit,
  replaceHits,
  sentenceAround,
  versionMark,
} from "./signals.js";

export type Planned = {
  oldRecordId: string;
  newRecordId: string;
  proofPassageId: string;
  quote: string;
  date: string | null;
  by: "date" | "version" | "words";
};
export type Gap = { oldRecordId: string; newRecordId: string; why: string };
export type NeedsModel = { family: string; a: string; b: string };
export type FindResult = {
  planned: Planned[];
  gaps: Gap[];
  needsModel: NeedsModel[];
  families: number;
  pairs: number;
};

const top = (text: string) => {
  const n = new Map<string, number>();
  for (const w of fold(text).split(/[^\p{L}\p{N}]+/u))
    if (w.length > 3) n.set(w, (n.get(w) ?? 0) + 1);
  return [...n]
    .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
    .slice(0, 40)
    .map(([w]) => w);
};

/** The owner of a stated date: only a date the paper itself states orders papers. */
const stated = (r: ScanRecord) => (r.dateBasis === "stated" ? r.docDate : null);

export function findLinks(args: {
  records: readonly ScanRecord[];
  replacePassages: readonly ReplacePassage[];
  brainNames: readonly string[];
  /** Limit to the families of these records (a changed file). Null: all. */
  only?: ReadonlySet<string> | null;
}): FindResult {
  const families = new Map<string, ScanRecord[]>();
  for (const r of args.records) {
    const k = familyKey(r.title);
    if (k !== null) families.set(k, [...(families.get(k) ?? []), r]);
  }
  const byRecord = new Map<string, ReplacePassage[]>();
  for (const p of args.replacePassages)
    byRecord.set(p.recordId, [...(byRecord.get(p.recordId) ?? []), p]);

  const out: FindResult = { planned: [], gaps: [], needsModel: [], families: 0, pairs: 0 };
  for (const [family, members] of families) {
    if (members.length < 2) continue;
    if (args.only && !members.some((m) => args.only?.has(m.id))) continue;
    out.families++;
    const sorted = [...members].sort((a, b) => (a.id < b.id ? -1 : 1));
    for (let i = 0; i < sorted.length; i++) {
      for (let j = i + 1; j < sorted.length; j++) {
        const a = sorted[i] as ScanRecord;
        const b = sorted[j] as ScanRecord;
        if (a.sha256 !== null && a.sha256 === b.sha256) continue;
        out.pairs++;
        const infoOf = (
          r: ScanRecord,
          other: ScanRecord,
        ): { info: PaperInfo; hits: (ReplaceHit & { passageId: string })[] } => {
          const mark = versionMark(r.firstBody);
          const markAt = mark
            ? /(?:v|ver|versiyon|s[uü]r[uü]m|rev|revizyon)\.?\s*\.?\s*\d/iu.exec(r.firstBody)
            : null;
          const markProof =
            markAt && r.firstPassageId
              ? (() => {
                  const q = sentenceAround(
                    r.firstBody,
                    markAt.index,
                    markAt.index + markAt[0].length,
                  );
                  return q.quote.split(/\s+/).length >= 3 ? { ...q, namesOther: false } : null;
                })()
              : null;
          const hits = (byRecord.get(r.id) ?? []).flatMap((p) =>
            replaceHits(p.body, other.title, stated(other)).map((h) => ({ ...h, passageId: p.id })),
          );
          return {
            info: {
              recordId: r.id,
              title: r.title,
              docKind: r.docKind,
              statedDate: stated(r),
              version: mark,
              markProof,
            },
            hits,
          };
        };
        const A = infoOf(a, b);
        const B = infoOf(b, a);
        const words = overlap(top(a.firstBody), top(b.firstBody));
        const verdict = decidePair({
          a: A.info,
          b: B.info,
          words,
          hitsA: A.hits,
          hitsB: B.hits,
          familySize: members.length,
        });
        if (!verdict.link) {
          if (verdict.askModel) out.needsModel.push({ family, a: a.id, b: b.id });
          continue;
        }
        const newerRec = verdict.newer.recordId === a.id ? a : b;
        const olderRec = newerRec === a ? b : a;
        const hasMarkOrWords = verdict.by !== "date" || verdict.proof !== null;
        const ownerOk = pairAllowed(
          judgeOwner(olderRec.meta, args.brainNames),
          judgeOwner(newerRec.meta, args.brainNames),
          hasMarkOrWords,
        );
        if (!ownerOk) {
          out.gaps.push({
            oldRecordId: olderRec.id,
            newRecordId: newerRec.id,
            why: "owner not allowed",
          });
          continue;
        }
        const proofs = (newerRec === a ? A : B).hits;
        const proof = proofs.find((h) => h.quote === verdict.proof?.quote);
        const proofPassageId = proof?.passageId ?? (verdict.proof ? newerRec.firstPassageId : null);
        const proofBody =
          (byRecord.get(newerRec.id) ?? []).find((p) => p.id === proofPassageId)?.body ??
          (proofPassageId === newerRec.firstPassageId ? newerRec.firstBody : "");
        if (!verdict.proof || !proofPassageId || !proofBody.includes(verdict.proof.quote)) {
          out.gaps.push({
            oldRecordId: olderRec.id,
            newRecordId: newerRec.id,
            why: "no proof words",
          });
          continue;
        }
        out.planned.push({
          oldRecordId: olderRec.id,
          newRecordId: newerRec.id,
          proofPassageId,
          quote: verdict.proof.quote,
          date: stated(newerRec),
          by: verdict.by,
        });
      }
    }
  }
  return out;
}
