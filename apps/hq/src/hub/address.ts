// The address of a window: the search word "ac" on whatever page is under it.
//
//   ?ac=gorusme-12          a meeting
//   ?ac=gorusme-12.sonraki  a step inside it: ask for the next one
//   ?ac=gorusme-yeni        ask for a meeting
//   ?ac=takvim              the private calendar address
//   ?ac=talep-5             a request, to read
//   ?ac=talep-yeni          send a request
//   ?ac=dosya-yeni          send files
//   ?ac=asama-4             a stage
//   ?ac=asama-4.tarih       a step inside it: the new date
//   ?ac=biz-not.12          a window of our side only (ours/): its name, and what it is about
//
// The number is the small one inside the customer. A word this file does not know opens nothing.
//
// The Plan has one search word of its own, "urun": the product picked alone (?urun=newshift).

import { isOurs } from "./place.js";

export type HubWindow =
  | { kind: "meeting"; no: number; step: null | "next" }
  | { kind: "ask" }
  | { kind: "calendar" }
  | { kind: "request"; no: number }
  | { kind: "newRequest" }
  | { kind: "file" }
  | { kind: "stage"; no: number; step: null | "date" }
  | { kind: "ours"; name: string; about: string | null };

/** The window of a stage. One of ours that is not published has no number yet: it opens by its draft. */
export const stageWindow = ({ id, no }: { id: string; no: number }): HubWindow =>
  no > 0 ? { kind: "stage", no, step: null } : { kind: "ours", name: "asama", about: id };

const SHAPE = /^(gorusme|asama|talep)-([1-9]\d{0,6})(?:\.([a-z]+))?$/;

const OURS = /^biz-([a-z]+)(?:\.([a-z0-9-]{1,60}))?$/;

export function readWindow(ac: string | undefined): HubWindow | null {
  if (ac === undefined) return null;
  if (isOurs()) return readOurs(ac);
  return readTheirs(ac);
}

/** On our side: our own windows, and what the customer reads. Where they answer or ask, we see the thing itself. */
function readOurs(ac: string): HubWindow | null {
  const found = OURS.exec(ac);
  if (found?.[1]) return { kind: "ours", name: found[1], about: found[2] ?? null };
  const win = readTheirs(ac);
  if (win?.kind === "stage" || win?.kind === "meeting") return { ...win, step: null };
  return win?.kind === "request" ? win : null;
}

function readTheirs(ac: string): HubWindow | null {
  if (ac === "gorusme-yeni") return { kind: "ask" };
  if (ac === "takvim") return { kind: "calendar" };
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
  if (win.kind === "calendar") return "takvim";
  if (win.kind === "newRequest") return "talep-yeni";
  if (win.kind === "request") return `talep-${win.no}`;
  if (win.kind === "file") return "dosya-yeni";
  if (win.kind === "ours") return `biz-${win.name}${win.about ? `.${win.about}` : ""}`;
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
