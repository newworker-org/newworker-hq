// Row and list head (design/README.md 11.4): row M 32; a press unfolds the row in place, a job
// folds its steps; J K, Enter, Esc, /. The head: the chips that narrow it, search, "1 - 50 / 1.284", the view
// kept in the address. Copies GitHub Actions' and Vercel's logs, and Linear's filters.

import { type KeyboardEvent, type ReactNode, useId, useState } from "react";
import { LoadLine } from "./Busy.js";
import { Button } from "./Button.js";
import { Chip } from "./Chip.js";
import { look, press, type State, stateAttrs } from "./state.js";

export function Row({
  cells,
  detail,
  force,
  open: startOpen = false,
  columns,
  onPress,
  pressed,
}: {
  /** One line: who, did what, on what, where, when, result, cost (ours only). */
  cells: ReactNode[];
  /** What unfolds in place under the row (a job's steps). */
  detail?: ReactNode;
  force?: State | "open";
  open?: boolean;
  /** Fixed columns (a `grid-cols-[…]` class) for a row that lines up with rows that do not open (a job's steps). */
  columns?: string;
  /** A row that does one thing when pressed (lights a site's facts) instead of unfolding: no detail then. */
  onPress?: () => void;
  /** With onPress: on or off, read out as pressed and drawn as selected. */
  pressed?: boolean;
}) {
  const [open, setOpen] = useState(startOpen || force === "open");
  const id = useId();
  const forced = force === "open" ? undefined : force;
  return (
    <div data-part="row" className="border-b border-grey-2">
      <button
        type="button"
        data-row=""
        {...stateAttrs((onPress ? pressed : open) ? "selected" : "rest", forced)}
        aria-expanded={detail && !onPress ? open : undefined}
        aria-controls={detail && !onPress ? id : undefined}
        aria-pressed={onPress && pressed !== undefined ? pressed : undefined}
        onPointerDown={press.onPointerDown}
        onClick={() => (onPress ? onPress() : setOpen(!open))}
        onKeyDown={(event) => {
          if (event.key === "Escape" && open) {
            setOpen(false);
            event.stopPropagation();
          }
        }}
        className={`relative ${columns ? `grid ${columns} gap-4` : "flex gap-6"} h-8 w-full cursor-pointer items-center px-3 text-left text-grey-6 hov:bg-grey-1 hov:text-paper prs:bg-grey-3 data-[st=selected]:bg-grey-2 data-[st=selected]:text-paper ${look.motion} ${look.focus} -outline-offset-2`}
      >
        <i
          aria-hidden="true"
          className="absolute top-0 bottom-0 left-0 hidden w-0.5 bg-paper in-data-[st=selected]:block"
        />
        {cells.map((cell, i) => {
          const last = i === cells.length - 1;
          const kind = last ? `num text-grey-5 ${columns ? "text-right" : "ml-auto"}` : "truncate";
          return (
            // biome-ignore lint/suspicious/noArrayIndexKey: cells are fixed columns.
            <span key={i} className={kind}>
              {cell}
            </span>
          );
        })}
      </button>
      {detail && open && !onPress && (
        <div id={id} className="rise-in px-3 pt-1 pb-3 pl-6">
          {detail}
        </div>
      )}
    </div>
  );
}

/** A loading list: grey-2 bars at the rows' height. */
export function RowsLoading({ n = 3 }: { n?: number }) {
  return (
    <div data-part="row-loading" aria-busy="true" className="relative">
      {Array.from({ length: n }, (_, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: blank bars.
        <div key={i} className="flex h-8 items-center border-b border-grey-2 px-3">
          <i className="block h-3 w-3/5 bg-grey-2" />
        </div>
      ))}
      <LoadLine />
    </div>
  );
}

/** J and K (or ↑ ↓) move between rows, / goes to the search. Put on the list around the rows. */
export function listKeys(event: KeyboardEvent<HTMLElement>) {
  const rows = [...event.currentTarget.querySelectorAll<HTMLElement>("[data-row]")];
  const at = rows.indexOf(document.activeElement as HTMLElement);
  const step =
    event.key === "j" || event.key === "ArrowDown"
      ? 1
      : event.key === "k" || event.key === "ArrowUp"
        ? -1
        : 0;
  if (step !== 0 && rows.length > 0) {
    rows[Math.max(0, Math.min(rows.length - 1, at + step))]?.focus();
    event.preventDefault();
  } else if (event.key === "/") {
    event.currentTarget.querySelector<HTMLInputElement>("input[type=search]")?.focus();
    event.preventDefault();
  }
}

export function ListHead({
  chips,
  onRemove,
  from,
  to,
  total,
  onPage,
}: {
  chips: string[];
  onRemove?: (chip: string) => void;
  from: number;
  to: number;
  total: number;
  onPage?: (step: -1 | 1) => void;
}) {
  const [query, setQuery] = useState("");
  const [gone, setGone] = useState<string[]>([]);
  return (
    <div data-part="listhead" className="flex h-12 items-center gap-3">
      {chips
        .filter((chip) => !gone.includes(chip))
        .map((chip) => (
          <Chip
            key={chip}
            label={chip}
            onRemove={() => {
              setGone([...gone, chip]);
              onRemove?.(chip);
            }}
          />
        ))}
      <input
        type="search"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        placeholder="Ara"
        aria-label="Listede ara"
        className={`h-8 w-[240px] border border-grey-2 bg-grey-1 px-3 text-paper hov:border-grey-3 ${look.focus}`}
      />
      <span className="num ml-auto text-grey-5">
        {from.toLocaleString("tr")} - {to.toLocaleString("tr")} / {total.toLocaleString("tr")}
      </span>
      <Button kind="icon" size="S" icon="back" label="Önceki sayfa" onPress={() => onPage?.(-1)} />
      <Button kind="icon" size="S" icon="go" label="Sonraki sayfa" onPress={() => onPage?.(1)} />
    </div>
  );
}

/** An empty list: one sentence and at most one action. */
export function ListEmpty({ line, action }: { line: string; action?: ReactNode }) {
  return (
    <div data-part="row-empty" className="flex h-12 items-center gap-4 text-grey-5">
      {line}
      {action}
    </div>
  );
}
