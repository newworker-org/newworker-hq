// The table of the workspace: rows of real things. The whole row opens its thing; a cell with an act of its own stands
// above that link. On a phone a row keeps its first column and the ones marked `phone`.

import type { ReactNode } from "react";
import { L, type Search } from "../go.js";

export type Column<T> = {
  key: string;
  head: string;
  cell: (row: T) => ReactNode;
  /** Its width as a class of the head ("w-28"). Left out: it takes what is left. */
  wide?: string;
  /** Numbers and acts stand right. */
  right?: boolean;
  /** Stays on a phone. The first column always does. */
  phone?: boolean;
  /** Goes first when the page gets narrow (under 1100 px). */
  extra?: boolean;
  /** The cell holds something to press. */
  acts?: boolean;
};

const shown = <T,>(column: Column<T>, first: boolean) =>
  `${first ? "max-rail:w-auto" : ""} ${first || column.phone ? "" : "max-rail:hidden"} ${column.extra ? "max-bar:hidden" : ""}`;

export function Table<T>({
  rows,
  columns,
  keyOf,
  to,
  label,
  productOf,
  tall = false,
  headless = false,
}: {
  rows: T[];
  columns: Column<T>[];
  keyOf: (row: T) => string;
  /** Where a row leads. */
  to?: (row: T) => { to: string; search?: Search; label: string; open?: () => void } | null;
  /** What the table holds, read out. */
  label: string;
  /** The product a row belongs to: its bars and its live words take that colour. */
  productOf?: (row: T) => string;
  /** 56 px, for rows of two lines. */
  tall?: boolean;
  /** Heads are read out and not drawn: a short list in a panel. */
  headless?: boolean;
}) {
  return (
    <table className="w-full table-fixed border-collapse text-left">
      <caption className="sr-only">{label}</caption>
      {/* A headless table keeps its row of heads, without height: the columns take their widths from it. */}
      <thead>
        <tr className={headless ? "" : "border-b border-grey-2"}>
          {columns.map((column, i) => (
            <th
              key={column.key}
              scope="col"
              className={`lbl-plain truncate px-2 font-normal text-grey-5 first:pl-4 last:pr-4 ${headless ? "h-0 py-0" : "h-9"} ${column.wide ?? ""} ${column.right ? "text-right" : ""} ${shown(column, i === 0)}`}
            >
              {headless ? <span className="sr-only">{column.head}</span> : column.head}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => {
          const goal = to?.(row) ?? null;
          return (
            <tr
              key={keyOf(row)}
              data-product={productOf?.(row)}
              className={`relative border-b border-grey-2 last:border-b-0 ${tall ? "h-14" : "h-11"} ${goal ? "hov:bg-grey-2" : ""}`}
            >
              {columns.map((column, i) => (
                <td
                  key={column.key}
                  className={`truncate px-2 text-grey-6 first:pl-4 last:pr-4 ${column.right ? "text-right" : ""} ${column.acts ? "z-1 [&>*]:relative [&>*]:z-1" : ""} ${shown(column, i === 0)}`}
                >
                  {i === 0 && goal ? (
                    <L
                      to={goal.to}
                      search={goal.search}
                      label={goal.label}
                      open={goal.open}
                      className="block min-w-0 -outline-offset-2! after:absolute after:inset-0"
                    >
                      {column.cell(row)}
                    </L>
                  ) : (
                    column.cell(row)
                  )}
                </td>
              ))}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
