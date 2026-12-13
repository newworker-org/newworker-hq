// The closing questions: what the report could not find, then the Map's open places by area.
// Read only. Seven at first, then the rest in pages of 50.

import { useState } from "react";
import { all, more, W } from "./words.js";

export type Hole = { area: string; label: string };

const FIRST = 7;
const PAGE = 50;

export function Questions({ gaps, holes }: { gaps: string[]; holes: Hole[] }) {
  const [limit, setLimit] = useState(FIRST);
  const items = [
    ...gaps.map((text) => ({ area: "", text })),
    ...holes.map((h) => ({ area: h.area, text: h.label })),
  ];
  if (items.length === 0) return <p className="text-name text-grey-6">{W.noQuestions}</p>;
  const shown = items.slice(0, limit);
  const left = items.length - shown.length;
  return (
    <div>
      <ul className="flex flex-col">
        {shown.map((it, i) => {
          const head = it.area !== "" && it.area !== shown[i - 1]?.area;
          return (
            // The list only grows at its end, so the place is the key.
            // biome-ignore lint/suspicious/noArrayIndexKey: same reason
            <li key={i}>
              {head && <h3 className="lbl mt-6 mb-1 text-grey-5">{it.area}</h3>}
              <p className="max-w-[62ch] border-b border-grey-2 py-2.5 text-head text-paper">
                {it.text}
              </p>
            </li>
          );
        })}
      </ul>
      {left > 0 && (
        <button
          type="button"
          onClick={() => setLimit(limit === FIRST ? PAGE : limit + PAGE)}
          className="lbl-plain mt-4 h-7 cursor-pointer border border-grey-2 px-2.5 text-paper hover:bg-grey-2"
        >
          {limit === FIRST ? all(items.length) : more(left)}
        </button>
      )}
    </div>
  );
}
