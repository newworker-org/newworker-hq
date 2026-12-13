// Sor in a Brain: one bar at the bottom right of the Map (frame round 3). It is the same Ask as
// everywhere (ask/store.tsx): the same draft, the same conversation, no second chat.
//   type and Enter   asks this Brain, and the conversation opens as the column on the right
//   the expand icon  opens the column; the column's own "Büyüt" opens the Ask page
//   the Brain       the bar asks the Brain it stands in; with two or more Brains its name is a menu
//                   (the column's own BrainPick), and a Brain picked there is the one asked (G0, 12 Dec)
// While the column is open the bar steps aside: the column has its own field.

import { type FormEvent, useEffect, useRef, useState } from "react";
import { BrainPick, useBrainName } from "../ask/Field.js";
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
  // A Brain the person picked in the bar's menu: the bar asks it, until they leave this Brain's page.
  const [picked, setPicked] = useState<string | null>(null);
  useEffect(() => {
    void slug;
    setPicked(null);
  }, [slug]);
  const asked = picked ?? slug;
  const askedName = useBrainName();
  const shown = picked === null ? name : askedName;
  useEffect(() => {
    if (waiting.current === null || brain !== asked) return;
    const text = waiting.current;
    waiting.current = null;
    send(text);
  }, [brain, asked, send]);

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
    if (ask.brain !== asked) ask.chooseBrain(asked);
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
    if (ask.brain === asked) ask.send(text);
    else {
      waiting.current = text;
      ask.chooseBrain(asked);
    }
    openColumn();
  };

  return (
    <form
      onSubmit={submit}
      data-ask-bar=""
      className="absolute right-gutter bottom-[52px] z-20 flex h-11 w-[min(460px,calc(100%-300px))] items-center gap-1 border border-grey-3 bg-grey-1 pr-1 pl-1 opacity-[.999] max-[700px]:left-gutter max-[700px]:w-auto"
    >
      <BrainPick onPicked={setPicked} shown={shown} current={asked} />
      <input
        aria-label={`${shown} Beynine sor`}
        value={ask.draft}
        onFocus={pick}
        onChange={(event) => ask.setDraft(event.target.value)}
        placeholder={`${shown} Beynine sor`}
        autoComplete="off"
        className="min-w-0 flex-1 border-0 bg-transparent text-name text-paper outline-none placeholder:text-grey-5"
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
