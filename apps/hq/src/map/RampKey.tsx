// The foot's key for Dikkat and Yaş (B5): the ramp as one bar with its low and high numbers, and for
// Yaş a small entry for topics with no date. Gradients allowed here only: esad 15 Dec 2026 3:25 PM,
// Görünüm heat map. The bar is an SVG gradient over the same four stops BrainMap.ts blends.

import { barEnds, KEY_NO_DATE } from "./keys.js";
import { RAMP_STOP } from "./look.js";

export function RampKey({
  view,
  max,
  undated,
}: {
  view: "dikkat" | "yas";
  max: number;
  /** Yaş: how many topics have no date (grey, outside the bar). */
  undated: number;
}) {
  const [low, high] = barEnds(view, max);
  return (
    <>
      <li className="flex items-center gap-2">
        <b className="num font-medium text-paper">{low}</b>
        <svg aria-hidden="true" width="160" height="8" className="block flex-none">
          <defs>
            <linearGradient id="nw-ramp-bar" x1="0" x2="1" y1="0" y2="0">
              {RAMP_STOP.map((stop, i) => (
                <stop key={stop} offset={i / (RAMP_STOP.length - 1)} stopColor={stop} />
              ))}
            </linearGradient>
          </defs>
          <rect width="160" height="8" fill="url(#nw-ramp-bar)" />
        </svg>
        <b className="num font-medium text-paper">{high}</b>
      </li>
      {view === "yas" && undated > 0 && (
        <li className="flex items-center gap-1.5">
          <i aria-hidden="true" className="size-2 bg-grey-5" />
          {KEY_NO_DATE}{" "}
          <b className="num font-medium text-paper">{undated.toLocaleString("tr-TR")}</b>
        </li>
      )}
    </>
  );
}
