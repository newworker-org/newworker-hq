// The free reading check (task C1). Pure: the stored passages of one record in, counts out. It
// needs no raw file and no model. It never keeps or prints a passage: counts, offsets and lengths.
//
// What it sees, from the stored passages alone:
//  - gaps: letters of the text that no passage holds (the text between two passages), and overlaps
//  - ligature letters (ﬁ, ﬂ and the like) that reading left in a passage
//  - words broken by a hyphen at a line end, and soft hyphens
//  - the same line repeated across many passages of one record (headers and footers)
// It is NOT a full measure of reading loss: text the reader never kept (a table dropped, a page
// number, a scan) leaves no trace in the passages. That needs the raw file (the reader's `cover`
// command: `pnpm reading:cover`).

export type StoredPassage = { start: number | null; end: number | null; body: string };

/** Lines that stand in this many passages of one record are counted as repeated (call). */
export const REPEAT_PASSAGES = 5;
/** Shorter lines are not counted as repeated: "1." or "Not" stand in many passages. */
export const REPEAT_MIN_CHARS = 8;

const LIGATURES = /[ﬀ-ﬆ]/u;
const LINE_HYPHEN = /\p{L}[-‐‑‒][^\S\n]*\n\s*\p{Ll}/u;
const SOFT_HYPHEN = /­/u;

export type RecordCheck = {
  passages: number;
  /** Characters from the first start to the last end. */
  span_chars: number;
  /** Characters between passages that no passage holds. */
  gap_chars: number;
  /** The biggest gaps, largest first, as [length, offset]. */
  biggest_gaps: [number, number][];
  overlap_chars: number;
  /** Passages whose end less start is not the length of their body. */
  length_mismatch: number;
  ligature_passages: number;
  hyphen_break_passages: number;
  soft_hyphen_passages: number;
  /** Distinct lines found in REPEAT_PASSAGES passages or more. */
  repeated_lines: number;
  /** Passages that hold at least one of those lines. */
  repeated_line_passages: number;
};

const lineKey = (line: string) => line.replace(/\s+/gu, " ").trim().toLowerCase();

export function checkRecord(passages: readonly StoredPassage[]): RecordCheck {
  const ordered = [...passages].sort((a, b) => (a.start ?? 0) - (b.start ?? 0));
  const gaps: [number, number][] = [];
  let reach = 0;
  let gapChars = 0;
  let overlap = 0;
  let mismatch = 0;
  for (const p of ordered) {
    if (p.start === null || p.end === null) continue;
    if (p.end - p.start !== p.body.length) mismatch += 1;
    if (p.start > reach) {
      gaps.push([p.start - reach, reach]);
      gapChars += p.start - reach;
    } else overlap += reach - p.start;
    reach = Math.max(reach, p.end);
  }
  const where = new Map<string, Set<number>>();
  ordered.forEach((p, i) => {
    for (const line of new Set(p.body.split("\n").map(lineKey))) {
      if (line.length < REPEAT_MIN_CHARS) continue;
      const set = where.get(line) ?? new Set<number>();
      set.add(i);
      where.set(line, set);
    }
  });
  const repeated = [...where.values()].filter((s) => s.size >= REPEAT_PASSAGES);
  return {
    passages: ordered.length,
    span_chars: reach,
    gap_chars: gapChars,
    biggest_gaps: gaps.sort((a, b) => b[0] - a[0]).slice(0, 3),
    overlap_chars: overlap,
    length_mismatch: mismatch,
    ligature_passages: ordered.filter((p) => LIGATURES.test(p.body)).length,
    hyphen_break_passages: ordered.filter((p) => LINE_HYPHEN.test(p.body)).length,
    soft_hyphen_passages: ordered.filter((p) => SOFT_HYPHEN.test(p.body)).length,
    repeated_lines: repeated.length,
    repeated_line_passages: new Set(repeated.flatMap((s) => [...s])).size,
  };
}

export type FormatTotals = {
  files: number;
  passages: number;
  span_chars: number;
  gap_chars: number;
  biggest_gap: number;
  files_with_gap_over_50: number;
  overlap_chars: number;
  length_mismatch: number;
  ligature_passages: number;
  hyphen_break_passages: number;
  soft_hyphen_passages: number;
  files_with_repeated_lines: number;
  repeated_lines: number;
  repeated_line_passages: number;
};

/** A short name for the file format, from the mime type the record was read as. */
export function formatOf(mime: string | null): string {
  const m = (mime ?? "unknown").toLowerCase();
  if (m.includes("pdf")) return "pdf";
  if (m.includes("html")) return "html";
  if (m.includes("markdown")) return "markdown";
  if (m.startsWith("text/")) return "text";
  if (m.includes("wordprocessing") || m.includes("msword")) return "word";
  if (m.includes("spreadsheet") || m.includes("excel") || m.includes("csv")) return "sheet";
  if (m.includes("presentation") || m.includes("powerpoint")) return "slides";
  return m;
}

export function totals(checks: readonly RecordCheck[]): FormatTotals {
  const t: FormatTotals = {
    files: checks.length,
    passages: 0,
    span_chars: 0,
    gap_chars: 0,
    biggest_gap: 0,
    files_with_gap_over_50: 0,
    overlap_chars: 0,
    length_mismatch: 0,
    ligature_passages: 0,
    hyphen_break_passages: 0,
    soft_hyphen_passages: 0,
    files_with_repeated_lines: 0,
    repeated_lines: 0,
    repeated_line_passages: 0,
  };
  for (const c of checks) {
    t.passages += c.passages;
    t.span_chars += c.span_chars;
    t.gap_chars += c.gap_chars;
    const big = c.biggest_gaps[0]?.[0] ?? 0;
    t.biggest_gap = Math.max(t.biggest_gap, big);
    if (big > 50) t.files_with_gap_over_50 += 1;
    t.overlap_chars += c.overlap_chars;
    t.length_mismatch += c.length_mismatch;
    t.ligature_passages += c.ligature_passages;
    t.hyphen_break_passages += c.hyphen_break_passages;
    t.soft_hyphen_passages += c.soft_hyphen_passages;
    if (c.repeated_lines > 0) t.files_with_repeated_lines += 1;
    t.repeated_lines += c.repeated_lines;
    t.repeated_line_passages += c.repeated_line_passages;
  }
  return t;
}

export function totalsLine(name: string, t: FormatTotals): string {
  return (
    `${name}: ${t.files} file(s), ${t.passages} passages; gaps ${t.gap_chars} chars (biggest ${t.biggest_gap}, ` +
    `${t.files_with_gap_over_50} file(s) over 50); overlaps ${t.overlap_chars}; length faults ${t.length_mismatch}; ` +
    `ligature passages ${t.ligature_passages}; line-end hyphen passages ${t.hyphen_break_passages}; ` +
    `soft hyphen passages ${t.soft_hyphen_passages}; repeated lines ${t.repeated_lines} in ` +
    `${t.files_with_repeated_lines} file(s), touching ${t.repeated_line_passages} passages.`
  );
}
