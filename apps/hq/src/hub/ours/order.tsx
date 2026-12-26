// The order of rows: a handle that is dragged, or moved with the arrow keys while it has the focus. The row's menu moves
// it too, so nothing needs a drag.

import { type PointerEvent, type ReactNode, useRef, useState } from "react";
import { Handle } from "../../ui/parts/Handle.js";
import { behind } from "./drafts.js";
import { O } from "./words.js";

export type Order = {
  /** What a row's own element carries, so that the hand finds it. */
  at: (id: string) => { "data-row": string; "data-drop"?: "over" | "under" };
  handle: (id: string, name: string) => ReactNode;
  /** One place up or down; null where there is none. */
  step: (id: string, by: -1 | 1) => (() => void) | null;
};

/** `ids`: every row in its order, also one that is folded away. `save`: this row stands behind that one now. */
export function useOrder(ids: string[], save: (id: string, after: string | null) => void): Order {
  const [over, setOver] = useState<{ id: string; under: boolean } | null>(null);
  const held = useRef<string | null>(null);
  const step = (id: string, by: -1 | 1) => {
    const to = ids.indexOf(id) + by;
    return to < 0 || to >= ids.length ? null : () => save(id, behind(ids, id, to));
  };
  const find = (event: PointerEvent) => {
    const row = document
      .elementFromPoint(event.clientX, event.clientY)
      ?.closest<HTMLElement>("[data-row]");
    const id = row?.dataset.row;
    if (!row || !id || !ids.includes(id)) return null;
    const box = row.getBoundingClientRect();
    return { id, under: event.clientY > box.top + box.height / 2 };
  };
  const drop = () => {
    const id = held.current;
    held.current = null;
    setOver(null);
    if (!id || !over || over.id === id) return;
    const others = ids.filter((one) => one !== id);
    const after = behind(ids, id, others.indexOf(over.id) + (over.under ? 1 : 0));
    // Dropped where it stood: nothing to write.
    if (after !== (ids[ids.indexOf(id) - 1] ?? null)) save(id, after);
  };
  return {
    step,
    at: (id) => ({
      "data-row": id,
      ...(over?.id === id && held.current !== id
        ? { "data-drop": over.under ? ("under" as const) : ("over" as const) }
        : {}),
    }),
    handle: (id, name) => (
      <Handle
        label={O.move(name)}
        onHold={() => {
          held.current = id;
        }}
        onMove={(event) => {
          if (held.current) setOver(find(event));
        }}
        onDrop={drop}
        onLost={() => {
          held.current = null;
          setOver(null);
        }}
        onStep={(by) => step(id, by)?.()}
      />
    ),
  };
}

/** A row that something is held over has a line where it would land. */
export const DROP =
  "relative data-[drop=over]:before:absolute data-[drop=over]:before:inset-x-0 data-[drop=over]:before:-top-px data-[drop=over]:before:h-0.5 data-[drop=over]:before:bg-paper data-[drop=under]:after:absolute data-[drop=under]:after:inset-x-0 data-[drop=under]:after:-bottom-px data-[drop=under]:after:h-0.5 data-[drop=under]:after:bg-paper";
