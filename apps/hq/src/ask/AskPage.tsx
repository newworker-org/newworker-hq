// The Ask page (`g` `s`): the rail on the left (248 px), the conversation in the middle (a column of
// at most 760 px). On a phone the rail is a drawer the bar's rail button opens. The proof opens in
// the side panel, on the right of the page, and the rail stays.

import { useEffect } from "react";
import { useRail } from "../shell/rail.js";
import { useTitle } from "../ui/bits.js";
import { Conversation } from "./Conversation.js";
import { Rail } from "./Rail.js";
import { useAsk } from "./store.js";

export function AskPage() {
  useTitle("Konuşma");
  const rail = useRail();
  const { setOpen } = rail;
  const ask = useAsk();
  // A customer comes here to ask (Bugün's "Kendi sorunuzu yazın"): the field takes the keys at once.
  useEffect(() => {
    if (ask.theirs) document.querySelector<HTMLElement>("[data-ask-field]")?.focus();
  }, [ask.theirs]);
  // Leaving the page closes the drawer, so it never opens by itself on the next visit.
  useEffect(() => () => setOpen(false), [setOpen]);
  // Esc closes the open drawer.
  useEffect(() => {
    if (!rail.open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [rail.open, setOpen]);
  return (
    <div data-middle="" className="relative flex h-full min-h-0">
      <aside
        id="ask-rail"
        aria-label="Sorular"
        data-open={rail.open}
        className="flex min-h-0 w-[248px] flex-none flex-col bg-grey-1 max-desk:absolute max-desk:inset-y-0 max-desk:left-0 max-desk:z-40 max-desk:w-[280px] max-desk:-translate-x-full max-desk:transition-[transform,visibility] max-desk:duration-[var(--nw-panel)] max-desk:ease-[var(--nw-ease)] max-desk:data-[open=true]:translate-x-0 max-desk:[&:not([data-open=true])]:invisible"
      >
        <Rail />
      </aside>
      {rail.open && (
        // A tap beside the open drawer closes it. Nothing is dimmed: it is a clear layer.
        <button
          type="button"
          tabIndex={-1}
          aria-label="Soruları kapat"
          data-rail-outside=""
          onClick={() => setOpen(false)}
          className="absolute inset-0 z-30 cursor-default desk:hidden"
        />
      )}
      <div className="min-w-0 flex-1">
        <Conversation size="page" />
      </div>
    </div>
  );
}
