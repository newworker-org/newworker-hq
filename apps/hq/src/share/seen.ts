// What the prospect looked at (contract line F5.6): each part of the page that stood in view, and for how long, is
// told to POST /api/p/:token/seen. Paylaşım's "Kim ne gördü" reads it ("Haritayı açtı · 6 dk").
//
// A part stands in view when half of it is on the screen, or when it covers half the screen (a long report never
// fits whole). A stand shorter than 3 s is a scroll past, not a look, and is not told on its own. Each tell carries
// the part's whole time so far. When the page is hidden or left, every part standing is told at once (keepalive, so
// the call outlives the page). The service writes the first call of each minute for a link and part and drops the
// rest, and every call takes the link's lock, so a part is told at most once a minute and only when its time grew:
// time read in the last minute before the page closes may not reach the line. No cookie, nothing kept in the
// browser; a refusal is never shown.

import { SHARE_CODE_HEADER, type SharePart } from "@hq/contracts";

/** The parts this page tells. "questions" waits: the service refuses it until the guest's questions are drawn. */
export const TOLD_PARTS = ["card", "report", "map"] as const satisfies readonly SharePart[];
export type ToldPart = (typeof TOLD_PARTS)[number];

/** A stand shorter than this is a scroll past. */
export const LOOK_MS = 3000;
/** A part is told at most once in this time: the service keeps one line a minute for each link and part. */
export const EVERY_MS = 61_000;

export type Tell = (part: ToldPart, seconds: number, leaving: boolean) => void;

/** Sends one part's time. Never throws: a page that cannot tell still reads. */
export function sendSeen(
  token: string,
  code: string,
  part: ToldPart,
  seconds: number,
  leaving: boolean,
) {
  try {
    void fetch(`/api/p/${encodeURIComponent(token)}/seen`, {
      method: "POST",
      credentials: "omit",
      keepalive: leaving,
      headers: { "content-type": "application/json", [SHARE_CODE_HEADER]: code },
      body: JSON.stringify({ part, seconds: Math.min(86_400, Math.max(0, Math.round(seconds))) }),
    }).catch(() => {});
  } catch {
    // Nothing to do: the page goes on.
  }
}

const isPart = (v: string | undefined): v is ToldPart =>
  v !== undefined && (TOLD_PARTS as readonly string[]).includes(v);

/**
 * Watches every `[data-share-part]` inside `root`. Returns the stop, which tells nothing more. `now` is the clock
 * (tests give their own).
 */
export function watchParts(root: Element, tell: Tell, now: () => number = Date.now): () => void {
  if (typeof IntersectionObserver === "undefined") return () => {};
  const since = new Map<ToldPart, number>();
  const total = new Map<ToldPart, number>();
  const standing = new Set<ToldPart>();
  /** When each part was last told, and with how many seconds. */
  const told = new Map<ToldPart, { at: number; seconds: number }>();
  let hidden = document.visibilityState === "hidden";

  const end = (part: ToldPart, leaving: boolean) => {
    const from = since.get(part);
    if (from === undefined) return;
    since.delete(part);
    const stood = now() - from;
    const all = (total.get(part) ?? 0) + stood;
    total.set(part, all);
    if (!(stood >= LOOK_MS || (leaving && all >= LOOK_MS))) return;
    const said = told.get(part);
    const seconds = Math.round(all / 1000);
    if (said && (now() - said.at < EVERY_MS || seconds <= said.seconds)) return;
    told.set(part, { at: now(), seconds });
    tell(part, all / 1000, leaving);
  };

  const seen = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        const part = (entry.target as HTMLElement).dataset.sharePart;
        if (!isPart(part)) continue;
        const screen = window.innerHeight || 1;
        const stands =
          entry.isIntersecting &&
          (entry.intersectionRatio >= 0.5 || entry.intersectionRect.height >= screen / 2);
        if (stands && !standing.has(part)) {
          standing.add(part);
          if (!hidden) since.set(part, now());
        } else if (!stands && standing.has(part)) {
          standing.delete(part);
          end(part, false);
        }
      }
    },
    { threshold: [0, 0.25, 0.5, 0.75, 1] },
  );
  for (const el of root.querySelectorAll<HTMLElement>("[data-share-part]")) seen.observe(el);

  const leave = () => {
    hidden = true;
    for (const part of standing) end(part, true);
  };
  const back = () => {
    hidden = false;
    for (const part of standing) since.set(part, now());
  };
  const onVisibility = () => (document.visibilityState === "hidden" ? leave() : back());
  document.addEventListener("visibilitychange", onVisibility);
  window.addEventListener("pagehide", leave);

  return () => {
    seen.disconnect();
    document.removeEventListener("visibilitychange", onVisibility);
    window.removeEventListener("pagehide", leave);
  };
}
