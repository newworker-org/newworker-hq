// The address of a window: the search word "ac" on whatever page is under it.
//
//   ?ac=gorusme-12          a meeting
//   ?ac=gorusme-12.sonraki  a step inside it: ask for the next one
//   ?ac=gorusme-yeni        ask for a meeting
//   ?ac=talep-5             a request, to read
//   ?ac=talep-yeni          send a request
//   ?ac=dosya-yeni          send files
//   ?ac=asama-4             a stage
//   ?ac=asama-4.tarih       a step inside it: the new date
//
// The number is the small one inside the customer. A word this file does not know opens nothing.
//
// The Plan has one search word of its own, "urun": the product picked alone (?urun=newshift).

export type HubWindow =
  | { kind: "meeting"; no: number; step: null | "next" }
  | { kind: "ask" }
  | { kind: "request"; no: number }
  | { kind: "newRequest" }
  | { kind: "file" }
  | { kind: "stage"; no: number; step: null | "date" };

const SHAPE = /^(gorusme|asama|talep)-([1-9]\d{0,6})(?:\.([a-z]+))?$/;

export function readWindow(ac: string | undefined): HubWindow | null {
  if (ac === undefined) return null;
  if (ac === "gorusme-yeni") return { kind: "ask" };
  if (ac === "talep-yeni") return { kind: "newRequest" };
  if (ac === "dosya-yeni") return { kind: "file" };
  const found = SHAPE.exec(ac);
  if (!found) return null;
  const no = Number(found[2]);
  const step = found[3];
  if (found[1] === "gorusme") {
    if (step === undefined) return { kind: "meeting", no, step: null };
    return step === "sonraki" ? { kind: "meeting", no, step: "next" } : null;
  }
  if (found[1] === "talep") return step === undefined ? { kind: "request", no } : null;
  if (step === undefined) return { kind: "stage", no, step: null };
  return step === "tarih" ? { kind: "stage", no, step: "date" } : null;
}

export function writeWindow(win: HubWindow): string {
  if (win.kind === "ask") return "gorusme-yeni";
  if (win.kind === "newRequest") return "talep-yeni";
  if (win.kind === "request") return `talep-${win.no}`;
  if (win.kind === "file") return "dosya-yeni";
  if (win.kind === "meeting") return `gorusme-${win.no}${win.step ? ".sonraki" : ""}`;
  return `asama-${win.no}${win.step ? ".tarih" : ""}`;
}

export type HubSearch = { ac?: string; urun?: string };

/** The search part of a hub address: only a window it knows is kept, and a product's key. */
export function searchOf(search: Record<string, unknown>): HubSearch {
  const ac = typeof search.ac === "string" ? search.ac : undefined;
  const urun = typeof search.urun === "string" ? search.urun : undefined;
  return {
    ...(readWindow(ac) ? { ac } : {}),
    ...(urun !== undefined && /^[a-z][a-z0-9-]{0,39}$/.test(urun) ? { urun } : {}),
  };
}
