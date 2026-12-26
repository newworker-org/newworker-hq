// The small words of the workspace: a state, a part of a whole, the numbers of the sources behind a sentence.
// Colour says one thing each (design/workspace.md): yellow waits for you, green holds, red stopped, the product's
// colour runs now. The word is always there; the colour only repeats it.

import type { ReactNode } from "react";

export type Tone = "waits" | "good" | "bad" | "live" | "plain" | "quiet";
const TONE: Record<Tone, string> = {
  waits: "text-yellow",
  good: "text-data-5",
  bad: "text-(--nw-late-word)",
  live: "text-(--p-word)",
  plain: "text-paper",
  quiet: "text-grey-5",
};

export function Word({ tone = "quiet", children }: { tone?: Tone; children: ReactNode }) {
  return <span className={TONE[tone]}>{children}</span>;
}

const GLYPH = {
  yes: "M2.5 7.5 5.5 10.5 11.5 3.5",
  no: "M3 3 11 11M11 3 3 11",
  dash: "M3 7H11",
  /** Went on although the way was shut: a person opened it. */
  waved: "M2.5 3V11M2.5 7H11.5M8.5 4 11.5 7 8.5 10",
  lock: "M3.5 6.5H10.5V11.5H3.5zM5 6.5V4.5A2 2 0 0 1 9 4.5V6.5",
};
/** A tick, a cross, a dash, an arrow or a lock before a word. It never stands alone. */
export function Glyph({ name, tone = "quiet" }: { name: keyof typeof GLYPH; tone?: Tone }) {
  return (
    <svg
      viewBox="0 0 14 14"
      aria-hidden="true"
      className={`inline-block size-3.5 flex-none ${TONE[tone]}`}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
    >
      <path d={GLYPH[name]} />
    </svg>
  );
}

/**
 * A part of a whole as a line: the part in the product's colour, `could` (what more is possible) in a middle grey, and a
 * mark at the value it has to reach. The number always stands beside it.
 */
export function Bar({
  value,
  of,
  could,
  line,
  tone = "live",
  className = "w-full",
}: {
  value: number;
  of: number;
  could?: number;
  line?: number;
  tone?: "live" | "plain" | "bad";
  className?: string;
}) {
  const x = (n: number) => (of > 0 ? Math.min(100, Math.max(0, (n / of) * 100)) : 0);
  const fill = { live: "fill-(--p)", plain: "fill-grey-5", bad: "fill-risk" }[tone];
  return (
    <svg
      viewBox="0 0 100 8"
      preserveAspectRatio="none"
      aria-hidden="true"
      className={`block h-2 ${className}`}
    >
      <rect y="2" width="100" height="4" className="fill-grey-3" />
      {could !== undefined && <rect y="2" width={x(could)} height="4" className="fill-grey-4" />}
      <rect y="2" width={x(value)} height="4" className={fill} />
      {line !== undefined && (
        <path
          d={`M${x(line)} 0V8`}
          vectorEffect="non-scaling-stroke"
          className="stroke-paper stroke-2"
        />
      )}
    </svg>
  );
}

/** A figure with its name: used in a strip, never in a tile of its own. */
export function Figure({
  name,
  value,
  under,
  className = "",
}: {
  name: string;
  value: ReactNode;
  under?: ReactNode;
  className?: string;
}) {
  return (
    <div className={`grid min-w-0 content-start gap-1 ${className}`}>
      <span className="lbl-plain truncate text-grey-5">{name}</span>
      <span className="text-head font-medium text-paper tabular-nums">{value}</span>
      {under && <span className="lbl-plain text-grey-5">{under}</span>}
    </div>
  );
}
