// A product's name, the one way it is written: its mark, "new" in the colour of the text, the second word in the
// product's own colour (hub.css, data-product). All five marks stand on the 24 grid of our own logo, ink but for one
// part at the top right.

import type { ReactNode } from "react";

const box = (x: number, y: number, w: number, h = w) => `M${x} ${y}h${w}v${h}h${-w}z`;
const FLEET = Array.from({ length: 16 }, (_, i) => [i % 4, i >> 2] as const).filter(
  ([x, y]) => x < 2 || y > 1,
);
const MARK: Record<string, { word: string; ink: ReactNode; part: string }> = {
  newmill: {
    word: "mill",
    ink: <path d={box(0, 0, 15, 7.2) + box(9, 16.8, 15, 7.2) + box(0, 9, 7.2, 15)} />,
    part: box(16.8, 0, 7.2, 15),
  },
  newengine: {
    word: "engine",
    ink: (
      <>
        <path d="M4 4H18M4 20L18 6M20 20V8" fill="none" stroke="currentColor" strokeWidth="2.5" />
        <circle cx="4" cy="4" r="4" />
        <circle cx="4" cy="20" r="4" />
        <circle cx="20" cy="20" r="4" />
      </>
    ),
    part: box(14, 0, 10),
  },
  newshift: {
    word: "shift",
    ink: (
      <path d={box(8.4, 0, 7.2) + box(8.4, 8.4, 7.2) + box(0, 16.8, 7.2) + box(8.4, 16.8, 7.2)} />
    ),
    part: box(16.8, 0, 7.2),
  },
  newfleet: {
    word: "fleet",
    ink: FLEET.map(([x, y]) => (
      <circle key={`${x}${y}`} cx={2.3 + x * 6.466} cy={2.3 + y * 6.466} r="2.3" />
    )),
    part: box(13, 0, 11),
  },
  newkeep: {
    word: "keep",
    ink: <path d={box(0, 0, 5.6, 24) + box(5.6, 18.4, 18.4, 5.6)} />,
    part: box(10, 0, 14),
  },
};

/** The products that have a mark, in the order of our list. */
export const PRODUCTS = Object.keys(MARK);

export function ProductMark({
  product,
  className = "size-4",
  off = false,
}: {
  product: string;
  className?: string;
  /** Not at work here: the whole mark in the colour of the words. */
  off?: boolean;
}) {
  const mark = MARK[product];
  if (!mark) return null;
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
      data-product={off ? undefined : product}
      className={`flex-none ${className}`}
      fill="currentColor"
    >
      {mark.ink}
      <path d={mark.part} className={off ? undefined : "fill-(--p)"} />
    </svg>
  );
}

/** A product whose key has no mark is written as it is. */
export function ProductName({ product }: { product: string }) {
  const mark = MARK[product];
  if (!mark) return <span>{product}</span>;
  return (
    <span
      lang="en"
      data-product={product}
      className="inline-flex items-center gap-1.5 font-medium whitespace-nowrap"
    >
      <ProductMark product={product} className="size-[.9em]" />
      <span>
        new<bdi className="text-(--p-word)">{mark.word}</bdi>
      </span>
    </span>
  );
}
