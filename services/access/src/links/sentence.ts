// Task P9: the sentence the Answerer is told about old and new. Pure. Titles are file text: cut, then quoted.

export type PaperLink = {
  oldRecordId: string;
  newRecordId: string;
  oldTitle: string;
  newTitle: string;
  /** YYYY-MM-DD the newer paper states, or null. */
  date: string | null;
  /** The passage in the newer paper that proves the link. */
  proofPassageId: string | null;
  /** True once the Checker held it. A code-made draft is told as "(not checked)". */
  checked: boolean;
  /** record.meta of both papers and the Brain's own names, so the owner is judged again at answer time. */
  oldMeta?: unknown;
  newMeta?: unknown;
  brainNames?: string[];
};

export const TITLE_MAX = 80;
export const CHAIN_MAX = 5;
export const EXTRAS_MAX = 2;

const quoted = (t: string) => {
  const flat = t
    .replace(/["“”\n\r]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return `"${flat.length > TITLE_MAX ? `${flat.slice(0, TITLE_MAX - 1).trimEnd()}…` : flat}"`;
};

/**
 * Follow the links from an old record to the newest paper the asker can see: at most CHAIN_MAX steps, a loop stops
 * it. Two newer papers for one paper means no answer (null). `byOld` holds only links the asker may see.
 */
export function newestOf(
  recordId: string,
  byOld: ReadonlyMap<string, readonly PaperLink[]>,
): { link: PaperLink; steps: number } | null {
  const seen = new Set([recordId]);
  let at = recordId;
  let last: PaperLink | null = null;
  for (let i = 0; i < CHAIN_MAX; i++) {
    const next = byOld.get(at) ?? [];
    if (next.length === 0) break;
    if (next.length > 1) return null;
    const l = next[0] as PaperLink;
    if (seen.has(l.newRecordId)) return null;
    seen.add(l.newRecordId);
    last = l;
    at = l.newRecordId;
  }
  return last ? { link: last, steps: seen.size - 1 } : null;
}

/** "This paper X (older) was replaced on D by Y." plus what to do with it. Null date: "at a date the papers do not state". */
export function linkSentence(l: PaperLink, role: "old" | "new"): string {
  const when = l.date ? `on ${l.date}` : "(the papers do not state the date)";
  const tail = l.checked ? "" : " (link found by code, not checked)";
  const use =
    " For what is current now, use the newer paper, and say in the answer which paper is newer and since when. The older paper stays a true record of its time.";
  return role === "old"
    ? `Note on the paper ${quoted(l.oldTitle)}: it was replaced ${when} by ${quoted(l.newTitle)}.${tail}${use}`
    : `Note on the paper ${quoted(l.newTitle)}: it replaced ${quoted(l.oldTitle)} ${when}.${tail}${use}`;
}

/** Which passages to add beyond the best 20: the proof passage first, then the newer paper's best passage. Max 2 in all. */
export function pickExtras(
  wanted: readonly { rank: number; proof: string | null; best: string | null }[],
  alreadySent: ReadonlySet<string>,
): string[] {
  const out: string[] = [];
  for (const w of [...wanted].sort((a, b) => a.rank - b.rank)) {
    for (const id of [w.proof, w.best]) {
      if (out.length >= EXTRAS_MAX) return out;
      if (id && !alreadySent.has(id) && !out.includes(id)) out.push(id);
    }
  }
  return out;
}
