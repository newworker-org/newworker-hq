// The Ask page (`g` `s`): the history on the left (248 px), the conversation in the middle
// (a column of at most 760 px). With the side panel open the history folds into "Geçmiş"
// (call C14). The proof opens in the side panel, on the right of the page.

import { usePanel } from "../shell/panel.js";
import { useTitle } from "../ui/bits.js";
import { Conversation } from "./Conversation.js";
import { HistoryList } from "./History.js";

export function AskPage() {
  useTitle("Konuşma");
  // The paper opens beside the conversation and the rail stays (preview, paper open): only the
  // conversation column narrows. Anything else in the panel folds the history into "Geçmiş".
  const { open, current } = usePanel().state;
  const folded = open && current?.kind !== "proof";
  return (
    <div data-middle="" className="flex h-full min-h-0">
      {!folded && (
        <aside
          aria-label="Geçmiş"
          className="flex min-h-0 w-[248px] flex-none flex-col bg-grey-1 max-desk:hidden"
        >
          <HistoryList rail />
        </aside>
      )}
      <div className="min-w-0 flex-1">
        <Conversation size="page" foldedHistory={folded} />
      </div>
    </div>
  );
}
