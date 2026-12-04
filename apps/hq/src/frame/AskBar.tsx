// Sor in a Brain: one bar at the bottom right of the Map (frame round 3). It is the same Ask as
// everywhere (ask/store.tsx): the same draft, the same conversation, no second chat.
//   type and Enter   asks this Brain, and the conversation opens as the column on the right
//   the expand icon  opens the column; the column's own "Büyüt" opens the Ask page
// While the column is open the bar steps aside: the column has its own field.

import { type FormEvent, useEffect, useRef } from "react";
import { useAsk } from "../ask/store.js";
import { Icon } from "../shell/icons.js";
import { usePanel } from "../shell/panel.js";
import { Tip } from "../ui/bits.js";

export function AskBar({ slug, name }: { slug: string; name: string }) {
  const ask = useAsk();
  const panel = usePanel();
  // A question typed before this Brain was picked waits one draw, until the pick has landed.
  const waiting = useRef<string | null>(null);
  const { brain, send } = ask;
  useEffect(() => {
    if (waiting.current === null || brain !== slug) return;
    const text = waiting.current;
    waiting.current = null;
    send(text);
  }, [brain, slug, send]);

  const column = panel.state.open && panel.state.current?.kind === "conversation";
  // When the column closes, a focus that fell to the page's body comes back to the open button.
  const opener = useRef<HTMLButtonElement>(null);
  const wasColumn = useRef(column);
  useEffect(() => {
    const closed = wasColumn.current && !column;
    wasColumn.current = column;
    const active = document.activeElement;
    if (closed && (active === null || active === document.body)) opener.current?.focus();
  }, [column]);
  if (column) return null;

  const pick = () => {
    if (ask.brain !== slug) ask.chooseBrain(slug);
  };
  const openColumn = () => {
    pick();
    if (panel.state.current?.kind === "conversation") panel.reopen();
    else panel.open("conversation", { text: "" });
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const text = ask.draft.trim();
    if (text === "" || ask.busy) return;
    if (ask.brain === slug) ask.send(text);
    else {
      waiting.current = text;
      ask.chooseBrain(slug);
    }
    openColumn();
  };

  return (
    <form
      onSubmit={submit}
      data-ask-bar=""
      className="absolute right-gutter bottom-[52px] z-20 flex h-11 w-[min(380px,calc(100%-300px))] items-center gap-1 border border-grey-3 bg-grey-1 pr-1 pl-3.5 opacity-[.999] max-[700px]:left-gutter max-[700px]:w-auto"
    >
      <input
        aria-label={`${name} Beynine sor`}
        value={ask.draft}
        onFocus={pick}
        onChange={(event) => ask.setDraft(event.target.value)}
        placeholder={`${name} Beynine sor`}
        autoComplete="off"
        className="min-w-0 flex-1 border-0 bg-transparent text-[14px] text-paper outline-none placeholder:text-grey-5"
      />
      <button
        ref={opener}
        type="button"
        data-sor=""
        aria-label={panel.state.ready ? "Sor: aç, cevap hazır" : "Sor: aç"}
        onClick={openColumn}
        className="group relative grid size-[34px] flex-none cursor-pointer place-items-center text-grey-6 hover:bg-grey-2 hover:text-paper"
      >
        <Icon name="grow" />
        <Tip name="Aç" keys="," above />
        {panel.state.ready && (
          // The answer waits behind the closed column.
          <i aria-hidden="true" className="absolute top-1 right-1 size-1.5 bg-paper" />
        )}
      </button>
      <button
        type="submit"
        aria-label="Sor: gönder"
        className="grid size-[34px] flex-none cursor-pointer place-items-center text-grey-6 hover:bg-grey-2 hover:text-paper"
      >
        <Icon name="up" />
      </button>
    </form>
  );
}
