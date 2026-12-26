// The plan as one line of time: a lane for each product from its start to its end, its stages as numbered marks on it,
// and today as a line through all of them. Under each lane stand the name and the day of one stage: the one to look at
// next, or the one under the pointer or the focus. So a mark is read without a press, and a press opens its stage.
//
// Drawn as SVG over the measured width: where a day lies is worked out here (stages.ts), and the page's rules allow no
// inline styles.

import type { HubProduct, HubStageShort } from "@hq/contracts";
import { type ReactNode, useState } from "react";
import { look as touch } from "../ui/parts/state.js";
import { stageWindow } from "./address.js";
import { dayMonth, daysBetween, monthOf, yearOf } from "./dates.js";
import { type MarkLook, MarkShape } from "./Mark.js";
import { ProductName } from "./ProductName.js";
import { stageState } from "./StageTag.js";
import { dayOf, isLate, lookOf, monthsIn, nextOf, spanOf, spread } from "./stages.js";
import { useTools } from "./tools.js";
import { useWinLink } from "./WinLink.js";
import { useWidth } from "./width.js";
import { useFrame } from "./windows/bits.js";
import { W } from "./words.js";

const HEIGHT = 66;
const LINE = 24;
const HEAD = 30;
/** Free at both ends, so the first and the last mark are whole. */
const PAD = 18;

type Scale = {
  width: number;
  x: (day: string) => number;
  perDay: number;
  months: string[];
  today: number;
};

export function Timeline({
  products,
  today,
  title,
}: {
  products: HubProduct[];
  today: string;
  /** What stands over the names of the products, beside the months. */
  title?: ReactNode;
}) {
  const [ref, width] = useWidth();
  const { from, to } = spanOf(products, today);
  const days = Math.max(1, daysBetween(from, to));
  const perDay = (width - 2 * PAD) / days;
  const x = (day: string) => PAD + daysBetween(from, day) * perDay;
  const scale: Scale = { width, x, perDay, months: monthsIn(from, to, width), today: x(today) };
  return (
    <div className="grid grid-cols-[180px_minmax(0,1fr)] wide:grid-cols-[232px_minmax(0,1fr)]">
      {title && <div className="self-center">{title}</div>}
      <div ref={ref} className="col-start-2">
        <Months {...scale} />
      </div>
      {products.map((one) => (
        <div key={one.id} className="col-span-2 grid grid-cols-subgrid border-t border-grey-2">
          <div className="grid min-w-0 content-start gap-0.5 pt-2.5 pr-4">
            <ProductName product={one.product} />
            {one.line && <span className="truncate text-grey-5">{one.line}</span>}
          </div>
          <Lane product={one} today={today} scale={scale} />
        </div>
      ))}
    </div>
  );
}

function Months({ width, x, months, today }: Scale) {
  const half = 27;
  const at = Math.min(Math.max(today, half), width - half);
  return (
    <svg width={width} height={HEAD} aria-hidden="true" className="block">
      {months.map((day, i) => {
        const left = x(day);
        const next = months[i + 1];
        const end = next ? x(next) : width;
        // The word gives way to "Bugün" and to the edge: it moves along, or it is left out.
        const under = left + 54 > at - half && left < at + half;
        const from = under ? Math.max(left, at + half) + 7 : left + 7;
        const free = from + 45 < end;
        return (
          <g key={day}>
            <path d={`M${left} 0V${HEAD}`} className="stroke-grey-2" />
            {free && (
              <text x={from} y="19" className="num fill-grey-5">
                {monthOf(day)}
                {day.slice(5, 7) === "01" && months.length > 12 && from + 75 < end
                  ? ` ${yearOf(day)}`
                  : ""}
              </text>
            )}
          </g>
        );
      })}
      <path d={`M${today} 24V${HEAD}`} className="stroke-paper stroke-2" />
      <path d={`M${at - half} 3H${at + half}V24H${at - half}Z`} className="fill-paper" />
      <text x={at} y="18" textAnchor="middle" className="num fill-night font-medium">
        {W.today}
      </text>
    </svg>
  );
}

type Point = { stage: HubStageShort; look: MarkLook; day: string };

function Lane({ product, today, scale }: { product: HubProduct; today: string; scale: Scale }) {
  const { width, x, perDay, months } = scale;
  const [near, setNear] = useState<string | null>(null);
  /** Under the hand of one of us: the day it would get. */
  const [moving, setMoving] = useState<{ id: string; day: string } | null>(null);
  const points: Point[] = product.stages
    .flatMap((stage): Point[] => [
      { stage, look: lookOf(stage, today), day: dayOf(stage) },
      ...(stage.asked_date ? [{ stage, look: "asked" as const, day: stage.asked_date }] : []),
    ])
    .sort((a, b) => (a.day === b.day ? a.stage.order - b.stage.order : a.day < b.day ? -1 : 1));
  const places = spread(
    points.map((one) => x(one.day)),
    29,
    PAD - 2,
    width - PAD + 2,
  );
  const placeOf = (stage: HubStageShort) =>
    places[points.findIndex((one) => one.stage.id === stage.id && one.look !== "asked")] ?? 0;
  const next = nextOf(product.stages, today);
  const said =
    product.stages.find((one) => one.id === (moving?.id ?? near)) ?? next ?? product.stages.at(-1);
  const all = next === undefined && near === null;
  // A stage can be done before the product's own start: the bar begins at the first of the two.
  const start = places[0] ?? 0;
  const first = product.start ? Math.min(x(product.start), start) : start;
  const last = Math.max(first, places[places.length - 1] ?? 0);
  const now = next === undefined ? last : Math.min(Math.max(scale.today, first), last);
  return (
    // biome-ignore lint/a11y/useSemanticElements: a group of links drawn on one line.
    <svg
      width={width}
      height={HEIGHT}
      role="group"
      aria-label={product.product}
      data-product={product.product}
      className="block overflow-visible"
    >
      {months.map((day) => (
        <path key={day} d={`M${x(day)} 0V${HEIGHT}`} className="stroke-grey-2" />
      ))}
      {points.length > 0 && (
        <>
          <path
            d={`M${first} ${LINE - 5}H${last}V${LINE + 5}H${first}Z`}
            className="fill-(--p-soft)"
          />
          <path d={`M${first} ${LINE - 5}H${now}V${LINE + 5}H${first}Z`} className="fill-(--p)" />
        </>
      )}
      <path d={`M${scale.today} 0V${HEIGHT}`} className="stroke-paper stroke-2" />
      {points.map((one, i) => (
        <StageMark
          key={`${one.stage.id}${one.look}`}
          point={one}
          at={places[i] ?? 0}
          perDay={perDay}
          onNear={(on) => setNear(on ? one.stage.id : null)}
          onMove={(day) => setMoving(day === null ? null : { id: one.stage.id, day })}
        />
      ))}
      {said && (
        <Said
          at={moving ? x(moving.day) : placeOf(said)}
          width={width}
          tone={moving ? "" : all ? "good" : isLate(said, today) ? "late" : ""}
        >
          {moving
            ? `${said.name}, ${dayMonth(moving.day)}`
            : all
              ? W.stageState.done
              : sayStage(said)}
        </Said>
      )}
    </svg>
  );
}

/** "Yeni sektörler, 8 Ocak yerine 14 Ocak" */
export const sayStage = (stage: HubStageShort) =>
  `${stage.name}, ${stage.asked_date ? W.instead(dayMonth(stage.date), dayMonth(stage.asked_date)) : dayMonth(dayOf(stage))}`;

const TONE = { good: "fill-(--nw-good-word)", late: "fill-(--nw-late-word)", "": "fill-paper" };
/** The words under a lane. They start under their mark, or end where the line ends. */
export function Said({
  at,
  width,
  tone,
  children,
}: {
  at: number;
  width: number;
  tone: keyof typeof TONE;
  children: string;
}) {
  const over = at - 12 + children.length * 6.2 > width;
  return (
    <text
      x={over ? width : Math.max(at - 13, 0)}
      y={HEIGHT - 11}
      textAnchor={over ? "end" : "start"}
      // An edge in the colour of the ground: the words stay readable over the line of a month.
      className={`num stroke-grey-1 stroke-[5] font-medium [paint-order:stroke] ${TONE[tone]}`}
    >
      {children}
    </text>
  );
}

function StageMark({
  point: { stage, look, day },
  at,
  perDay,
  onNear,
  onMove,
}: {
  point: Point;
  at: number;
  perDay: number;
  onNear: (on: boolean) => void;
  onMove: (day: string | null) => void;
}) {
  const tools = useTools();
  const { me, today } = useFrame();
  const link = useWinLink(stageWindow(stage));
  // The day asked for says no second time what its stage says: it is only drawn, and pressed like the stage.
  const second = look === "asked";
  const place = `translate(${at} ${LINE})`;
  const mark = (
    <a
      href={link.href}
      onClick={link.onClick}
      {...(second
        ? { "aria-hidden": true, tabIndex: -1 }
        : {
            "aria-label": `${stage.order}. ${stage.name}, ${dayMonth(day)}, ${stageState(stage, today, me.id).word}${
              stage.asked_date ? `, ${W.suggested} ${dayMonth(stage.asked_date)}` : ""
            }`,
          })}
      onPointerEnter={() => {
        link.onPointerEnter();
        onNear(true);
      }}
      onPointerLeave={() => onNear(false)}
      onFocus={() => {
        link.onFocus();
        onNear(true);
      }}
      onBlur={() => onNear(false)}
      className={`cursor-pointer ${touch.focus}`}
    >
      {/* What takes the press is larger than the mark. */}
      <path d="M-14.5 -16H14.5V16H-14.5Z" fill="transparent" />
      <MarkShape look={look} n={stage.order} />
    </a>
  );
  if (!tools) return <g transform={place}>{mark}</g>;
  return (
    <tools.Mark stage={stage} day={day} at={place} perDay={perDay} onMove={onMove}>
      {mark}
    </tools.Mark>
  );
}
