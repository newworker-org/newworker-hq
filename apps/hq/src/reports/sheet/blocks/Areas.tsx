// One bar per area, in the area's colour, with its count of facts.

import { areaColour, BG } from "../areas.js";
import { grow } from "../grow.js";
import type { AreasData, Line } from "../types.js";
import { WORDS } from "../words.js";
import { BlockFrame } from "./Frame.js";

export function Areas({ title, data }: { title: Line; data: AreasData }) {
  const most = Math.max(1, ...data.rows.map((row) => row.count));
  return (
    <BlockFrame title={title} what={WORDS.what.areas(data.total)}>
      {data.rows.length === 0 ? (
        <p className="text-grey-5">{WORDS.dash}</p>
      ) : (
        <ul className="grid gap-y-2">
          {data.rows.map((row) => {
            const bg = BG[areaColour(row.area)];
            const share = Math.max(1, (row.count / most) * 100);
            return (
              <li
                key={row.area}
                className="grid h-6 grid-cols-[9rem_minmax(0,1fr)_3rem] items-center gap-x-3"
              >
                <span className="flex items-center gap-2 text-grey-6">
                  <i aria-hidden="true" className={`block size-square flex-none ${bg}`} />
                  {row.area}
                </span>
                <span aria-hidden="true" className="flex">
                  <i className={`block h-3.5 basis-0 ${grow(share)} ${bg}`} />
                  <i className={`block basis-0 ${grow(100 - share)}`} />
                </span>
                <span className="num text-right text-grey-6">{row.count.toLocaleString("tr")}</span>
              </li>
            );
          })}
        </ul>
      )}
    </BlockFrame>
  );
}
