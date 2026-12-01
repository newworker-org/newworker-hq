// The strip at the bottom of every page: one square per worker, and the latest action in words.
// There are no workers yet, so no squares are drawn. The same strip gets them later.

import type { ReactNode } from "react";

export type WorkerSquare = { id: string; name: string; state: "idle" | "busy" | "off" };

const SQUARE = {
  idle: "border-grey-5",
  busy: "border-paper bg-paper",
  off: "border-grey-3",
} as const;

export function Strip({
  workers = [],
  now = "All idle",
}: {
  workers?: readonly WorkerSquare[];
  now?: ReactNode;
}) {
  return (
    <footer className="flex h-row flex-none items-center gap-3 border-t border-grey-2 bg-night px-gutter desk:gap-5">
      {workers.length > 0 && (
        <ul className="flex flex-none gap-[5px]">
          {workers.map((worker) => (
            <li
              key={worker.id}
              title={worker.name}
              className={`size-square border ${SQUARE[worker.state]}`}
            />
          ))}
        </ul>
      )}
      <p className="min-w-0 flex-1 truncate font-medium text-grey-6">{now}</p>
    </footer>
  );
}
