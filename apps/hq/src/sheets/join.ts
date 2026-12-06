// A source's text read on: the next read may start on the page the last read ended on.

import type { RecordSheetData } from "./types.js";

export type SheetPage = RecordSheetData["pages"][number];

/**
 * The pages shown so far with the pages of the next read after them. A first new page with the same page
 * number as the last shown one (a page cut between two reads) joins it, after a blank line, with its spans
 * shifted by what comes before it, counted in code points as the service counts them.
 */
export function joinPages(shown: readonly SheetPage[], next: readonly SheetPage[]): SheetPage[] {
  const last = shown[shown.length - 1];
  const first = next[0];
  if (last === undefined || first === undefined || last.page !== first.page) {
    return [...shown, ...next];
  }
  const shift = Array.from(last.text).length + 2;
  const spans = [
    ...(last.pii ?? []),
    ...(first.pii ?? []).map((s) => ({ ...s, start: s.start + shift, end: s.end + shift })),
  ];
  const lastPage =
    last.page_last == null && first.page_last == null
      ? null
      : Math.max(last.page_last ?? 0, first.page_last ?? 0);
  const joined: SheetPage = {
    page: last.page,
    page_last: lastPage,
    text: `${last.text}\n\n${first.text}`,
    ...(spans.length > 0 ? { pii: spans } : {}),
  };
  return [...shown.slice(0, -1), joined, ...next.slice(1)];
}
