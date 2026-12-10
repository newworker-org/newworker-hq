// The clash of two facts, in the middle of the screen (designs/work-area.md 11b): the two sides with
// their sources' exact words, and the decisions the service takes for a clash (DECISIONS_OF.clash).
// It is Bekleyen's own line (ItemBody), so a decision here is held, can be taken back with Geri al,
// and leaves Bekleyen too. When the decision has gone through, the window closes.

import { useQuery } from "@tanstack/react-query";
import { brainQuery } from "../api/queries.js";
import { CompareLook } from "../waiting/Compare.js";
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
  return (
    <Middle
      title={WORDS.clashTitle}
      sub={[brain, topic].filter((x) => x !== null).join(" · ") || undefined}
      onClose={onClose}
    >
      <div className="grid gap-5">
        <p className="text-grey-6">{WORDS.clashLead}</p>
        <CompareLook.Provider value={{ wide: true, openSource: onSource }}>
          <ItemBody line={line} inGroup />
        </CompareLook.Provider>
      </div>
    </Middle>
  );
}
