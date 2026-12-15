// The topic in the middle, up to 8 linked things around it, each line named. A real link only, as on the Map.

import { areaColour, FILL } from "../areas.js";
import type { Line, LinksData } from "../types.js";
import { WORDS } from "../words.js";
import { BlockFrame } from "./Frame.js";

export const LINKS_MAX = 8;
const W = 480;
const H = 250;
const CX = W / 2;
const CY = 118;
const RX = 100;
const RY = 82;
const cut = (name: string) => (name.length > 22 ? `${name.slice(0, 21)}…` : name);
// A grey halo under a word, so a line passing behind it does not strike it through.
const HALO = "stroke-grey-1 stroke-[4px] [paint-order:stroke]";

export function Links({ title, data }: { title: Line; data: LinksData }) {
  const around = data.around.slice(0, LINKS_MAX);
  return (
    <BlockFrame title={title} what={WORDS.what.links(around.length, data.total)}>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={WORDS.linksLabel(
          data.center.name,
          around.map((one) => one.name),
        )}
        className="block h-auto w-full"
      >
        {around.map((one, i) => {
          const a = -Math.PI / 2 + (i * 2 * Math.PI) / around.length;
          const x = CX + Math.cos(a) * RX;
          const y = CY + Math.sin(a) * RY;
          const right = x > CX + 10;
          const left = x < CX - 10;
          const colour = areaColour(one.area);
          return (
            <g key={one.id}>
              <line
                x1={CX}
                y1={CY}
                x2={x}
                y2={y}
                className={i === 0 ? "stroke-grey-5" : "stroke-grey-3"}
                strokeWidth={i === 0 ? 2 : 1}
              />
              <text
                x={CX + (x - CX) * 0.62}
                y={CY + (y - CY) * 0.62 - 4}
                textAnchor="middle"
                className={`fill-grey-5 text-num ${HALO}`}
              >
                {one.rel}
              </text>
              <rect x={x - 5.5} y={y - 5.5} width={11} height={11} className={FILL[colour]} />
              <text
                x={right ? x + 10 : left ? x - 10 : x}
                y={right || left ? y + 4 : y < CY ? y - 10 : y + 20}
                textAnchor={right ? "start" : left ? "end" : "middle"}
                className="fill-grey-6 text-num"
              >
                {cut(one.name)}
              </text>
            </g>
          );
        })}
        <rect x={CX - 7} y={CY - 7} width={14} height={14} className="fill-paper" />
        <text
          x={CX}
          y={CY + 26}
          textAnchor="middle"
          className={`fill-paper text-name font-medium ${HALO}`}
        >
          {cut(data.center.name)}
        </text>
      </svg>
    </BlockFrame>
  );
}
