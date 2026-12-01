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
  /** record.meta of both papers and the Brain's own party keys (O1's `brainKeys`), so the owner is judged again at answer time. */
  oldMeta?: unknown;
  newMeta?: unknown;
  ownKeys?: string[];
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
): { link: PaperLink; first: PaperLink; via: string[]; steps: number; checked: boolean } | null {
  const seen = new Set([recordId]);
  let at = recordId;
  let first: PaperLink | null = null;
  let last: PaperLink | null = null;
  const via: string[] = [];
  let checked = true;
  for (let i = 0; i < CHAIN_MAX; i++) {
    const next = byOld.get(at) ?? [];
    if (next.length === 0) break;
    if (next.length > 1) return null;
    const l = next[0] as PaperLink;
    if (seen.has(l.newRecordId)) return null;
    seen.add(l.newRecordId);
    if (last) via.push(last.newTitle);
    checked = checked && l.checked;
    first ??= l;
    last = l;
    at = l.newRecordId;
  }
  return first && last ? { link: last, first, via, steps: seen.size - 1, checked } : null;
}

/** "This paper X (older) was replaced on D by Y." plus what to do with it. Null date: "at a date the papers do not state". */
export function linkSentence(
  l: PaperLink,
  role: "old" | "new",
  via: readonly string[] = [],
): string {
  const through = via.length > 0 ? `, through ${via.map(quoted).join(", ")},` : "";
  const when = l.date ? `on ${l.date}` : "(the papers do not state the date)";
  const tail = l.checked ? "" : " (link found by code, not checked)";
  const use =
    " For what is current now, use the newer paper, and say in the answer which paper is newer and since when. The older paper stays a true record of its time.";
  return role === "old"
    ? `Note on the paper ${quoted(l.oldTitle)}: it was replaced${through} ${when} by ${quoted(l.newTitle)}.${tail}${use}`
    : `Note on the paper ${quoted(l.newTitle)}: it replaced ${quoted(l.oldTitle)} ${when}.${tail}${use}`;
}

/** The sentence for the first paper of a chain: "A was replaced, through B, on D (the last link's date) by C". */
export function chainSentence(n: NonNullable<ReturnType<typeof newestOf>>): string {
  return linkSentence({ ...n.link, oldTitle: n.first.oldTitle, checked: n.checked }, "old", n.via);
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
