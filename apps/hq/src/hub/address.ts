// The address of a window: the search word "ac" on whatever page is under it.
//
//   ?ac=gorusme-12          a meeting
//   ?ac=gorusme-12.sonraki  a step inside it: ask for the next one
//   ?ac=gorusme-yeni        ask for a meeting
//   ?ac=asama-4             a stage (round 2)
//   ?ac=asama-4.tarih       a step inside it: the new date
//
// The number is the small one inside the customer. A word this file does not know opens nothing.

export type HubWindow =
  | { kind: "meeting"; no: number; step: null | "next" }
  | { kind: "ask" }
  | { kind: "stage"; no: number; step: "date" };

const SHAPE = /^(gorusme|asama)-([1-9]\d{0,6})(?:\.([a-z]+))?$/;

export function readWindow(ac: string | undefined): HubWindow | null {
  if (ac === undefined) return null;
  if (ac === "gorusme-yeni") return { kind: "ask" };
  const found = SHAPE.exec(ac);
  if (!found) return null;
  const no = Number(found[2]);
  const step = found[3];
  if (found[1] === "gorusme") {
    if (step === undefined) return { kind: "meeting", no, step: null };
    return step === "sonraki" ? { kind: "meeting", no, step: "next" } : null;
  }
  // The stage in full belongs to the plan (round 2). Its question about a date is here.
  return step === "tarih" ? { kind: "stage", no, step: "date" } : null;
}

export function writeWindow(win: HubWindow): string {
  if (win.kind === "ask") return "gorusme-yeni";
  if (win.kind === "meeting") return `gorusme-${win.no}${win.step ? ".sonraki" : ""}`;
  return `asama-${win.no}.tarih`;
}

/** The search part of a hub address: only a window it knows is kept. */
export function searchOf(search: Record<string, unknown>): { ac?: string } {
  const ac = typeof search.ac === "string" ? search.ac : undefined;
  return readWindow(ac) ? { ac } : {};
}
