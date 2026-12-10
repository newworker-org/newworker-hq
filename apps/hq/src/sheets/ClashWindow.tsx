// The clash of two facts, in the middle of the screen (designs/work-area.md 11b): the two sides with
// their sources' exact words, and the decisions the service takes for a clash (DECISIONS_OF.clash).
// It is Bekleyen's own line (ItemBody), so a decision here is held, can be taken back with Geri al,
// and leaves Bekleyen too. When the decision has gone through, the window closes.

import { useQuery } from "@tanstack/react-query";
import { brainQuery } from "../api/queries.js";
import { CompareLook } from "../waiting/Compare.js";
import { useHold } from "../waiting/hold.js";
import { ItemBody, useDecisionOutcome } from "../waiting/Item.js";
import type { QueueLine } from "../waiting/types.js";
import { Middle } from "./Middle.js";
import { WORDS } from "./words.js";

export function ClashWindow({
  slug,
  line,
  topic,
  onClose,
  onSource,
}: {
  slug: string;
  line: QueueLine;
  /** The topic's name, beside the title. */
  topic: string | null;
  onClose: () => void;
  /** A side's source opens as its own window in the middle. */
  onSource: (recordId: string) => void;
}) {
  const brain = useQuery(brainQuery(slug)).data?.brain.name ?? null;
  useDecisionOutcome(`item:${line.id}`, { done: onClose });
  // While a decision is held (10 s), its Geri al stands in this window: the window stays until it lands.
  const hold = useHold(`item:${line.id}`);
  const holding = hold !== null && hold.phase !== "failed";
  const stay = () => {};
  return (
    <Middle
      title={WORDS.clashTitle}
      sub={[brain, topic].filter((x) => x !== null).join(" · ") || undefined}
      onClose={holding ? stay : onClose}
    >
      {/* The line's decisions (its last part) stand in a row across the window under a line, apart
          from the two sides, as the source window's foot does. */}
      <div className="[&>div]:gap-6 [&>div>*:last-child]:-mx-5 [&>div>*:last-child]:border-t [&>div>*:last-child]:border-grey-2 [&>div>*:last-child]:px-5 [&>div>*:last-child]:pt-4">
        <CompareLook.Provider value={{ wide: true, openSource: holding ? stay : onSource }}>
          <ItemBody line={line} inGroup />
        </CompareLook.Provider>
      </div>
    </Middle>
  );
}
