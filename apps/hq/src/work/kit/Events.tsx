// Lines of the log: when, who, what. A line leads to the thing it speaks of.

import type { WorkEvent } from "@hq/contracts";
import { L } from "../go.js";
import { when } from "../say.js";

export function Events({ events }: { events: WorkEvent[] }) {
  return (
    <ol>
      {events.map((event) => {
        const words = (
          <>
            <span className="num w-26 flex-none text-grey-5">{when(event.at)}</span>
            <span className="w-34 flex-none truncate text-grey-6 max-rail:hidden">{event.who}</span>
            <span className="min-w-0 flex-1 truncate text-paper">{event.line}</span>
          </>
        );
        const row = "flex h-9.5 items-center gap-3 px-4 -outline-offset-2!";
        return (
          <li key={event.id} className="border-b border-grey-2 last:border-b-0">
            {event.to ? (
              <L to={event.to} className={`${row} hov:bg-grey-2`}>
                {words}
              </L>
            ) : (
              <span className={row}>{words}</span>
            )}
          </li>
        );
      })}
    </ol>
  );
}
