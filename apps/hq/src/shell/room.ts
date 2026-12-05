// When a zone changes between Sabit (it takes its room) and Gizli (it lies over the page) while it
// is open, the page beside it must not jump by the zone's whole size in one frame. A spacer next to
// the zone carries the difference and gives it back over --nw-panel (320 ms), with --nw-ease:
//   "take"  the zone has just come into the flow (Gizli to Sabit): the spacer starts as minus the
//           zone's size and goes to nothing, so the page narrows (or shortens) step by step.
//   "give"  the zone has just left the flow (Sabit to Gizli): the spacer starts as the zone's size
//           and goes to nothing, so the page widens step by step.
// It is an animation of the spacer only, so a new change cuts the old one and nothing is left over.
// With less motion, or where the browser cannot animate, the change is at once.

const PANEL_MS = 320;

export type Glide = "take" | "give";

function reduced(): boolean {
  return typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function glide(spacer: HTMLElement | null, kind: Glide, size: number, axis: "x" | "y") {
  if (spacer === null || size <= 0 || typeof spacer.animate !== "function" || reduced()) return;
  const px = `${size}px`;
  const property =
    kind === "take"
      ? axis === "x"
        ? "marginInlineStart"
        : "marginBlockEnd"
      : axis === "x"
        ? "inlineSize"
        : "blockSize";
  const from = kind === "take" ? `-${px}` : px;
  const ease = getComputedStyle(document.documentElement).getPropertyValue("--nw-ease").trim();
  for (const running of spacer.getAnimations?.() ?? []) running.cancel();
  spacer.animate([{ [property]: from }, { [property]: "0px" }], {
    duration: PANEL_MS,
    easing: ease === "" ? "ease" : ease,
  });
}
