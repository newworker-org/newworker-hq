// What a person typed into a decision, kept in this tab's sessionStorage only (never localStorage, never
// the service): if the sign-in screen interrupts a decision, or the page is reloaded, the choice is
// still there. A draft older than 24 hours is dropped when it is read.

import type { QueueLine } from "./types.js";

export type Draft = {
  /** The decision the person was on (a button of the form). */
  decision?: string;
  reason?: string;
  fix?: string;
  short?: string;
  /** A clash group: the lines taken out of its decision. */
  except?: QueueLine[];
  /** The decision was pressed but never reached the service. */
  unsent?: true;
  /** The page went away while the decision was held: it was sent with keepalive, and nobody knows if it landed. */
  left?: true;
  /** When it was written, in ms. */
  at: number;
};

const PREFIX = "hq.bekleyen.";
const DAY_MS = 24 * 60 * 60 * 1000;

const store = (): Storage | null => {
  try {
    return typeof sessionStorage === "undefined" ? null : sessionStorage;
  } catch {
    return null;
  }
};

export function readDraft(key: string): Draft | null {
  const s = store();
  if (!s) return null;
  try {
    const raw = s.getItem(PREFIX + key);
    if (raw === null) return null;
    const d: unknown = JSON.parse(raw);
    if (typeof d !== "object" || d === null || typeof (d as Draft).at !== "number") return null;
    if (Date.now() - (d as Draft).at > DAY_MS) {
      s.removeItem(PREFIX + key);
      return null;
    }
    return d as Draft;
  } catch {
    return null;
  }
}

export function writeDraft(key: string, d: Omit<Draft, "at">): void {
  try {
    store()?.setItem(PREFIX + key, JSON.stringify({ ...d, at: Date.now() }));
  } catch {
    // A full or closed store: the draft is a courtesy, never a reason to stop.
  }
}

export function clearDraft(key: string): void {
  try {
    store()?.removeItem(PREFIX + key);
  } catch {
    // as above
  }
}
