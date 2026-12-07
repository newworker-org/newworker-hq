// The optional card fields of the start window: rows of "Alan" and "Değer".

import { useId } from "react";
import { button } from "../ui/bits.js";
import { MAX_ROWS, words } from "./words.js";

export type Row = { key: number; label: string; value: string };

const box = "w-full border-b border-grey-2 py-1 placeholder:text-grey-5";

export function CardRows({
  rows,
  lines,
  onChange,
}: {
  rows: readonly Row[];
  /** The line under a row, by its key. */
  lines: ReadonlyMap<number, string>;
  onChange: (rows: Row[]) => void;
}) {
  const id = useId();
  const next = rows.reduce((top, row) => Math.max(top, row.key + 1), 0);
  const edit = (key: number, part: Partial<Row>) =>
    onChange(rows.map((row) => (row.key === key ? { ...row, ...part } : row)));
  return (
    <div className="grid gap-2">
      {rows.map((row) => {
        const line = lines.get(row.key);
        return (
          <div key={row.key} className="grid gap-1">
            <div className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)_auto] items-end gap-3">
              <input
                aria-label={words.fieldName}
                value={row.label}
                maxLength={60}
                spellCheck={false}
                placeholder={words.fieldName}
                aria-invalid={line !== undefined}
                aria-describedby={line === undefined ? undefined : `${id}${row.key}`}
                className={box}
                onChange={(e) => edit(row.key, { label: e.target.value })}
              />
              <input
                aria-label={words.fieldValue}
                value={row.value}
                maxLength={300}
                spellCheck={false}
                placeholder={words.fieldValue}
                className={box}
                onChange={(e) => edit(row.key, { value: e.target.value })}
              />
              <button
                type="button"
                aria-label={words.removeFieldLabel}
                className="cursor-pointer text-grey-6 hover:text-paper"
                onClick={() => onChange(rows.filter((r) => r.key !== row.key))}
              >
                {words.removeField}
              </button>
            </div>
            {line !== undefined && (
              <p id={`${id}${row.key}`} role="alert">
                {line}
              </p>
            )}
          </div>
        );
      })}
      {rows.length < MAX_ROWS && (
        <button
          type="button"
          className={`${button()} justify-self-start`}
          onClick={() => onChange([...rows, { key: next, label: "", value: "" }])}
        >
          {words.addField}
        </button>
      )}
    </div>
  );
}
