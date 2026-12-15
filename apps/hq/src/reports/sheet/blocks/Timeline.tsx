// Dated marks on one line, the date under or over each, in time order. Labels alternate above and below
// the line so neighbours do not touch.
//
// No inline style may place a mark, so the row is a flex line: a spacer of `grow-N` before each mark
// (the whole-percent gap from the one before), the mark itself of no width, its label hung from it.

import { grow } from "../grow.js";
import type { Line, TimelineData } from "../types.js";
import { WORDS } from "../words.js";
import { BlockFrame } from "./Frame.js";

/** "2009", "11.2026" or "12.12.2026" as a year with its month in it. */
export function when(date: string): number {
  const parts = date.split(".");
  const year = Number(parts[parts.length - 1]);
  const month = parts.length >= 2 ? Number(parts[parts.length - 2]) : 1;
  return year + (month - 1) / 12;
}

export function Timeline({ title, data }: { title: Line; data: TimelineData }) {
  const events = [...data.events].sort((a, b) => when(a.date) - when(b.date));
  const first = when(events[0]?.date ?? "0");
  const span = when(events[events.length - 1]?.date ?? "0") - first || 1;
  // Each mark's place in whole percent of the line, 3 to 97, and the gap from the mark before.
  const at = events.map((event) => Math.round(3 + ((when(event.date) - first) / span) * 94));
  return (
    <BlockFrame title={title} what={WORDS.what.timeline(events.length)}>
      <ol className="relative mt-1 flex h-33">
        <li aria-hidden="true" className="absolute inset-x-0 top-16 h-px bg-grey-4" />
        {events.map((event, i) => {
          const up = i % 2 === 0;
          const end = i === events.length - 1 && i > 0;
          const edge =
            i === 0 ? "start-0" : end ? "end-0 text-right" : "start-0 -translate-x-1/2 text-center";
          return (
            <li key={`${event.date}:${event.label}`} className="contents">
              <i
                aria-hidden="true"
                className={`basis-0 ${grow((at[i] ?? 0) - (at[i - 1] ?? 0))}`}
              />
              <span className="relative block w-0">
                <i
                  aria-hidden="true"
                  className="absolute top-[60px] -start-[5.5px] block size-square bg-data-1"
                />
                <p
                  className={`absolute ${i === 0 || end ? "w-36" : "w-28"} ${edge} ${up ? "bottom-[76px]" : "top-[78px]"}`}
                >
                  {up && <span className="block">{event.label}</span>}
                  <span className="num block text-grey-5">{event.date}</span>
                  {!up && <span className="block">{event.label}</span>}
                </p>
              </span>
            </li>
          );
        })}
        <li aria-hidden="true" className={`basis-0 ${grow(100 - (at[at.length - 1] ?? 0))}`} />
      </ol>
    </BlockFrame>
  );
}
