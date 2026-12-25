// The hours gained: the sum as the one large number, and a bar for every week, a part of it for each product. Beside the
// bars stand the hours of one week: the last one, or the one under the pointer or picked with the arrow keys. Who hears
// the page gets a table.

import type { HubHome } from "@hq/contracts";
import { type PointerEvent, useState } from "react";
import { look } from "../ui/parts/state.js";
import { dayMonth, monthOf } from "./dates.js";
import { type HoursLine, hoursByProduct } from "./glance.js";
import { ProductName } from "./ProductName.js";
import { useWidth } from "./width.js";
import { W } from "./words.js";

const HIGH = 116;
const FOOT = 22;
const GAP = 2;

export function Hours({ hours }: { hours: NonNullable<HubHome["hours"]> }) {
  const { weeks, total } = hours;
  const lines = hoursByProduct(hours.series);
  const last = weeks.length - 1;
  const [picked, pick] = useState<number | null>(null);
  const at = Math.min(picked ?? last, last);
  const week = weeks[at];
  if (week === undefined) return null;
  const sum = (i: number) => lines.reduce((all, one) => all + (one.hours[i] ?? 0), 0);
  const said = lines.map((one) => `${one.product ?? one.name} ${W.number(one.hours[at] ?? 0)}`);
  return (
    <section
      aria-label={W.hoursGained}
      className="grid grid-cols-[180px_minmax(0,1fr)] gap-y-5 px-5 max-rail:grid-cols-1 max-rail:px-0 wide:grid-cols-[232px_minmax(0,1fr)]"
    >
      <div className="grid content-start gap-4 rail:pr-5">
        <p className="grid gap-1">
          <b className="text-figure leading-none font-medium tracking-tight">{W.number(total)}</b>
          <span className="text-grey-6">{W.hoursGained}</span>
        </p>
        <dl className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-1">
          <dt className="text-grey-5">{W.weekOf(dayMonth(week))}</dt>
          <dd className="num self-center text-grey-5">{W.number(sum(at))}</dd>
          {lines.map((one) => (
            <LegendRow key={one.key} line={one} value={one.hours[at] ?? 0} />
          ))}
        </dl>
      </div>
      <Bars
        weeks={weeks}
        lines={lines}
        at={at}
        sum={sum}
        onPick={pick}
        said={`${W.weekOf(dayMonth(week))}, ${W.hours(sum(at))}: ${said.join(", ")}`}
      />
      <table className="sr-only">
        <caption>{W.hoursGained}</caption>
        <thead>
          <tr>
            <th scope="col">{W.week}</th>
            {lines.map((one) => (
              <th key={one.key} scope="col">
                {one.product ?? one.name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {weeks.map((day, i) => (
            <tr key={day}>
              <th scope="row">{dayMonth(day)}</th>
              {lines.map((one) => (
                <td key={one.key}>{W.number(one.hours[i] ?? 0)}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function LegendRow({ line, value }: { line: HoursLine; value: number }) {
  return (
    <>
      <dt className={line.product ? "" : "min-w-0 truncate"}>
        {line.product ? <ProductName product={line.product} /> : line.name}
      </dt>
      <dd className="num self-center font-medium">{W.number(value)}</dd>
    </>
  );
}

function Bars({
  weeks,
  lines,
  at,
  sum,
  onPick,
  said,
}: {
  weeks: string[];
  lines: HoursLine[];
  at: number;
  sum: (i: number) => number;
  onPick: (i: number | null) => void;
  said: string;
}) {
  const [ref, width] = useWidth();
  const last = weeks.length - 1;
  const top = Math.max(1, ...weeks.map((_, i) => sum(i)));
  const step = width / weeks.length;
  const bar = Math.min(40, Math.max(3, step - 6));
  const high = (n: number) => (n / top) * (HIGH - 18);
  const keys: Record<string, number> = {
    ...{ ArrowLeft: at - 1, ArrowDown: at - 1, ArrowRight: at + 1, ArrowUp: at + 1 },
    ...{ Home: 0, End: last },
  };
  const under = (event: PointerEvent<HTMLElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    onPick(Math.min(last, Math.max(0, Math.floor((event.clientX - box.left) / step))));
  };
  // A month is named under its first week, where the name before it leaves room.
  let free = 0;
  return (
    <div
      ref={ref}
      role="slider"
      tabIndex={0}
      aria-label={W.week}
      aria-valuemin={0}
      aria-valuemax={last}
      aria-valuenow={at}
      aria-valuetext={said}
      className={`touch-pan-y self-start ${look.focus}`}
      onKeyDown={(event) => {
        const to = keys[event.key];
        if (to === undefined) return;
        event.preventDefault();
        onPick(Math.min(last, Math.max(0, to)));
      }}
      onPointerDown={under}
      onPointerMove={under}
      // A finger leaves right after its tap: the week it picked stays.
      onPointerLeave={(event) => event.pointerType === "mouse" && onPick(null)}
      onBlur={() => onPick(null)}
    >
      <svg width={width} height={HIGH + FOOT} aria-hidden="true" className="block">
        <path
          d={`M${at * step} 0H${(at + 1) * step}V${HIGH}H${at * step}Z`}
          className="fill-grey-2"
        />
        {weeks.map((day, i) => {
          const middle = (i + 0.5) * step;
          let y = HIGH;
          const month = i === 0 || day.slice(0, 7) !== weeks[i - 1]?.slice(0, 7);
          const named = month && i * step >= free && i * step + 48 < width;
          if (named) free = i * step + 62;
          return (
            <g key={day}>
              {lines.map((one) => {
                const n = one.hours[i] ?? 0;
                if (n <= 0) return null;
                const gap = y < HIGH ? GAP : 0;
                const h = Math.max(1, high(n) - gap);
                y -= h + gap;
                return (
                  <path
                    key={one.key}
                    data-product={one.product ?? undefined}
                    d={`M${middle - bar / 2} ${y}h${bar}v${h}h${-bar}Z`}
                    className={one.product ? "fill-(--p)" : "fill-grey-5"}
                  />
                );
              })}
              {i === at && (
                <text
                  x={middle}
                  y={y - 5}
                  textAnchor="middle"
                  className="num fill-paper font-medium"
                >
                  {W.number(sum(i))}
                </text>
              )}
              {named && (
                <text x={middle - bar / 2} y={HIGH + 17} className="num fill-grey-5">
                  {monthOf(day)}
                </text>
              )}
            </g>
          );
        })}
        <path d={`M0 ${HIGH + 0.5}H${width}`} className="stroke-grey-3" />
      </svg>
    </div>
  );
}
