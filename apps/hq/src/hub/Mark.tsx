// The mark of a stage: its number in a square, and what is told apart by shape and colour both. Done is full with a tick,
// what waits for the customer is yellow and larger, late stands on its corner in red, at work has the product's colour,
// planned is an empty square, dropped is struck through. The day asked for has a broken edge.

import type { StageLook } from "./stages.js";

export type MarkLook = StageLook | "asked";

const square = (half: number) => `M${-half} ${-half}H${half}V${half}H${-half}Z`;
const SHAPE: Record<MarkLook, { d: string; box: string; word: string }> = {
  done: { d: square(12), box: "fill-(--p-word)", word: "" },
  wait: {
    d: square(13),
    box: "fill-yellow stroke-(color:--nw-on-yellow) stroke-2",
    word: "fill-(--nw-on-yellow)",
  },
  late: {
    d: "M0 -16L16 0L0 16L-16 0Z",
    box: "fill-(--nw-late-soft) stroke-risk stroke-2",
    word: "fill-(--nw-late-word)",
  },
  working: {
    d: square(11),
    box: "fill-(--p-soft) stroke-(color:--p-word) stroke-2",
    word: "fill-(--p-word)",
  },
  planned: { d: square(11.5), box: "fill-grey-1 stroke-grey-4", word: "fill-grey-6" },
  dropped: { d: square(11.5), box: "fill-grey-1 stroke-grey-3", word: "fill-grey-5" },
  asked: {
    d: square(12),
    box: "fill-(--nw-wait-soft) stroke-(color:--nw-wait-word) stroke-[1.5] [stroke-dasharray:4_3]",
    word: "fill-(--nw-wait-word)",
  },
};

/** Drawn around the point 0, 0 of the picture it stands in. */
export function MarkShape({ look, n }: { look: MarkLook; n: number }) {
  const { d, box, word } = SHAPE[look];
  return (
    <>
      <path d={d} className={box} />
      {look === "done" ? (
        <path d="M-5 0.3L-1.6 3.8L5.2 -3.6" fill="none" className="stroke-grey-1 stroke-2" />
      ) : (
        <text y="4.6" textAnchor="middle" className={`num font-medium ${word}`}>
          {n}
        </text>
      )}
      {look === "dropped" && <path d="M-11 11L11 -11" className="stroke-grey-4" />}
    </>
  );
}

/** The mark on its own, beside the words that say the same. */
export function Mark({ look, n, product }: { look: MarkLook; n: number; product: string }) {
  return (
    <svg
      viewBox="-17 -17 34 34"
      aria-hidden="true"
      data-product={product}
      className="size-8.5 flex-none"
    >
      <MarkShape look={look} n={n} />
    </svg>
  );
}
