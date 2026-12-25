// A lane for each product with its stages as numbered marks: the templates over working days, and the plan of a new
// customer over real ones. The hub's own line (../../Timeline.tsx) opens stages that are there. These are not yet.

import { type ReactNode, useState } from "react";
import { MarkShape } from "../../Mark.js";
import { ProductName } from "../../ProductName.js";
import { spread } from "../../stages.js";
import { Said } from "../../Timeline.js";
import { useWidth } from "../../width.js";

const HEIGHT = 66;
const LINE = 24;
const HEAD = 30;
const PAD = 18;

export type Lane = {
  key: string;
  product: string;
  /** Under the name. */
  line: string;
  /** Where the bar begins. */
  from: number;
  marks: { key: string; at: number; said: string }[];
};

export function Lanes({
  lanes,
  from,
  to,
  ticks,
  title,
  chosen,
  onChoose,
}: {
  lanes: Lane[];
  from: number;
  to: number;
  /** What stands over the lines, for the width there is. */
  ticks: (width: number) => { at: number; label: string }[];
  title?: ReactNode;
  chosen?: string;
  /** A lane can be picked: what its button says. */
  onChoose?: { label: (lane: Lane) => string; pick: (key: string) => void };
}) {
  const [ref, width] = useWidth();
  const x = (at: number) => PAD + ((at - from) / Math.max(1, to - from)) * (width - 2 * PAD);
  const all = ticks(width);
  return (
    <div className="grid grid-cols-[180px_minmax(0,1fr)] wide:grid-cols-[232px_minmax(0,1fr)]">
      <div className="self-center text-grey-5">{title}</div>
      <div ref={ref} className="col-start-2">
        <svg width={width} height={HEAD} aria-hidden="true" className="block">
          {all.map(({ at, label }) => (
            <g key={at}>
              <path d={`M${x(at)} 0V${HEAD}`} className="stroke-grey-2" />
              <text x={x(at) + 7} y="19" className="num fill-grey-5">
                {label}
              </text>
            </g>
          ))}
        </svg>
      </div>
      {lanes.map((lane) => {
        const on = lane.key === chosen;
        const name = (
          <>
            <ProductName product={lane.product} />
            <span className="truncate text-grey-5">{lane.line}</span>
          </>
        );
        const box = "grid min-w-0 content-start justify-items-start gap-0.5 py-2.5 pr-4 text-left";
        return (
          <div
            key={lane.key}
            className={`col-span-2 grid grid-cols-subgrid border-t border-grey-2 ${on ? "bg-night" : ""}`}
          >
            {onChoose ? (
              <button
                type="button"
                aria-pressed={on}
                aria-label={onChoose.label(lane)}
                onClick={() => onChoose.pick(lane.key)}
                className={`${box} cursor-pointer border-l-3 pl-3 ${on ? "border-paper" : "border-transparent hov:border-grey-3"}`}
              >
                {name}
              </button>
            ) : (
              <div className={box}>{name}</div>
            )}
            <Line lane={lane} x={x} width={width} ticks={all.map((t) => t.at)} />
          </div>
        );
      })}
    </div>
  );
}

function Line({
  lane,
  x,
  width,
  ticks,
}: {
  lane: Lane;
  x: (at: number) => number;
  width: number;
  ticks: number[];
}) {
  const [near, setNear] = useState<string | null>(null);
  const places = spread(
    lane.marks.map((one) => x(one.at)),
    29,
    PAD - 2,
    width - PAD + 2,
  );
  const said = Math.max(
    0,
    near === null ? lane.marks.length - 1 : lane.marks.findIndex((one) => one.key === near),
  );
  return (
    <svg
      width={width}
      height={HEIGHT}
      role="img"
      aria-label={`${lane.product}: ${lane.marks.map((one) => one.said).join("; ")}`}
      data-product={lane.product}
      className="block overflow-visible"
    >
      {ticks.map((at) => (
        <path key={at} d={`M${x(at)} 0V${HEIGHT}`} className="stroke-grey-2" />
      ))}
      <path
        d={`M${x(lane.from)} ${LINE - 5}H${Math.max(places.at(-1) ?? 0, x(lane.from))}V${LINE + 5}H${x(lane.from)}Z`}
        className="fill-(--p-soft)"
      />
      {lane.marks.map((one, i) => (
        <g
          key={one.key}
          transform={`translate(${places[i] ?? 0} ${LINE})`}
          onPointerEnter={() => setNear(one.key)}
          onPointerLeave={() => setNear(null)}
        >
          <path d="M-14.5 -16H14.5V16H-14.5Z" fill="transparent" />
          <MarkShape look="working" n={i + 1} />
        </g>
      ))}
      {lane.marks[said] && (
        <Said at={places[said] ?? 0} width={width} tone="">
          {lane.marks[said].said}
        </Said>
      )}
    </svg>
  );
}
