// Whether somebody is at the page. An open page asks again and again by itself, and a tab left open overnight would keep
// the customer's app awake, which costs money (infra/test/keep.ts). So a call made while nobody has touched the page for
// two minutes, or while it is hidden, says so.

/** The header of such a call. The same word as in infra/test/keep.ts. */
export const UNATTENDED_HEADER = "x-hq-unattended";
export const AWAY_MS = 2 * 60_000;

let touched = Date.now();
const SIGNS = ["pointerdown", "pointermove", "keydown", "wheel", "scroll", "touchstart"] as const;
// Without a window (a test of dates or sums) there is nobody to watch.
for (const sign of typeof window === "undefined" ? [] : SIGNS)
  window.addEventListener(
    sign,
    () => {
      touched = Date.now();
    },
    { capture: true, passive: true },
  );

export const unattended = (): boolean =>
  document.visibilityState === "hidden" || Date.now() - touched > AWAY_MS;
