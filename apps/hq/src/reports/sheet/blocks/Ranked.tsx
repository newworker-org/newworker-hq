// A few things that matter most: 3 to 7 rows, the columns, a thin bar in the last. An empty cell is a dash.

import { grow } from "../grow.js";
import type { Line, RankedData } from "../types.js";
import { WORDS } from "../words.js";
import { BlockFrame } from "./Frame.js";

export const RANKED_MAX = 7;
const NUMBER = /^[\d.,%\s²³–-]+$/;

export function Ranked({ title, data }: { title: Line; data: RankedData }) {
  const rows = data.rows.slice(0, RANKED_MAX);
  const bars = rows.some((row) => row.bar !== undefined);
  return (
    <BlockFrame title={title} what={WORDS.what.ranked(rows.length)}>
      <table className="w-full border-collapse">
        <thead>
          <tr>
            {data.columns.map((name, c) => (
              <th
                key={name}
                scope="col"
                className={`border-b border-grey-3 pb-2 num font-normal text-grey-5 ${
                  c > 0 && rows.every((row) => NUMBER.test(row.cells[c] ?? "–"))
                    ? "text-right pe-3"
                    : "text-left"
                }`}
              >
                {name}
              </th>
            ))}
            {bars && (
              <th scope="col" className="w-[30%] border-b border-grey-3">
                <span className="sr-only">{WORDS.barOf}</span>
              </th>
            )}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.cells.join("|")} className="h-8">
              {data.columns.map((name, c) => {
                const cell = row.cells[c] ?? WORDS.dash;
                const number = c > 0 && rows.every((r) => NUMBER.test(r.cells[c] ?? "–"));
                return (
                  <td
                    key={name}
                    className={`border-b border-grey-2 ${
                      c === 0 ? "text-paper" : "text-grey-6"
                    } ${number ? "num pe-3 text-right" : ""}`}
                  >
                    {cell}
                  </td>
                );
              })}
              {bars && (
                <td className="border-b border-grey-2">
                  {row.bar !== undefined && (
                    <div aria-hidden="true" className="flex">
                      <i className={`block h-2 basis-0 bg-data-1 ${grow(row.bar * 100)}`} />
                      <i className={`block basis-0 ${grow(100 - row.bar * 100)}`} />
                    </div>
                  )}
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </BlockFrame>
  );
}
