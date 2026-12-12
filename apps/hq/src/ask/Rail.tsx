// The Ask page's rail (preview ask-look-2, with his 8:53 PM words): the search and a plus for
// "Yeni soru" on top, "Son sorular" with the time under
// each, and at its foot the Brain asked with its count line (GET counts). On a desk it stands at
// 248 px on the left; on a phone it is a drawer the bar's rail button opens (shell/rail.tsx).

import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { api } from "../api/client.js";
import { Icon } from "../shell/icons.js";
import { useRail } from "../shell/rail.js";
import { foldName } from "../ui/fold.js";
import { useBrainName } from "./Field.js";
import { dayOf, dayWord } from "./format.js";
import { useAsk } from "./store.js";
import type { Conversation } from "./types.js";

const label = "px-3 pt-3 pb-1.5 text-num font-medium text-grey-5";

function titleOf(c: Conversation): string {
  return c.title ?? `${c.turns} soru soruldu`;
}

/** "Bugün 13:05", "Dün", "1 Ara": the time under each question. */
function whenOf(c: Conversation, today: string): string {
  const day = dayOf(c.last_at);
  if (day !== today) return dayWord(day, today);
  const time = new Date(c.last_at).toLocaleTimeString("tr-TR", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Europe/Istanbul",
  });
  return `Bugün ${time}`;
}

const n = (x: number) => x.toLocaleString("tr-TR");

/** The Brain asked and its count line, at the rail's foot. */
function BrainLine() {
  const ask = useAsk();
  const name = useBrainName();
  const counts = useQuery({
    queryKey: ["ask", "counts", ask.brain],
    queryFn: () => api.counts(ask.brain as string),
    // A customer's face does not give the counts (C2.4): their rail names their Brain only.
    enabled: ask.brain !== undefined && !ask.theirs,
  }).data;
  return (
    <div data-rail-brain="" className="mt-auto flex-none p-3 text-num text-grey-5">
      <b className="block truncate text-name font-medium text-grey-6">{name}</b>
      {counts && (
        <span className="tabular-nums">
          {n(counts.facts)} bilgi · {n(counts.checked)} doğrulanmış
        </span>
      )}
    </div>
  );
}

export function Rail() {
  const ask = useAsk();
  const rail = useRail();
  const done = () => rail.setOpen(false);
  const [text, setText] = useState("");
  const wanted = foldName(text);
  const found = ask.conversations.filter((c) => foldName(titleOf(c)).includes(wanted));
  const saved = ask.saved.filter((s) => foldName(s.text).includes(wanted));
  const item = (key: string, text: string, selected: boolean, run: () => void, when?: string) => (
    <button
      key={key}
      type="button"
      aria-current={selected || undefined}
      title={text}
      onClick={() => {
        run();
        done();
      }}
      className={`block w-full flex-none cursor-pointer border-l-2 px-3 py-2 text-left text-name hover:bg-grey-2 hover:text-paper ${selected ? "border-paper bg-grey-2 text-paper" : "border-transparent text-grey-6"}`}
    >
      <span className="block truncate">{text}</span>
      {when !== undefined && <small className="block text-num text-grey-5">{when}</small>}
    </button>
  );
  return (
    <div className="flex h-full min-h-0 flex-col gap-1 overflow-auto px-3 pt-5 [scrollbar-color:var(--color-grey-2)_transparent] [scrollbar-width:thin]">
      <div className="mb-2 flex flex-none items-center gap-1">
        <label className="flex h-9 min-w-0 flex-1 items-center gap-2 bg-grey-2 px-3 text-name text-grey-5 focus-within:text-paper">
          <Icon name="search" size={14} />
          <input
            type="search"
            value={text}
            onChange={(event) => setText(event.target.value)}
            placeholder="Geçmişte ara"
            aria-label="Geçmişte ara"
            className="min-w-0 flex-1 bg-transparent text-paper outline-none placeholder:text-grey-5"
          />
        </label>
        <button
          type="button"
          aria-label="Yeni soru"
          title="Yeni soru"
          onClick={() => {
            ask.newConversation();
            done();
            document.querySelector<HTMLElement>("[data-ask-field]")?.focus();
          }}
          className="grid size-9 flex-none cursor-pointer place-items-center bg-grey-2 text-paper hover:bg-grey-3"
        >
          <Icon name="plus" size={16} />
        </button>
      </div>
      {saved.length > 0 && (
        <>
          <h2 className={label}>Kaydedilenler</h2>
          {saved.map((s) =>
            item(`k-${s.answerId}`, s.text, false, () => {
              ask.openConversation(s.conversationId);
              ask.select(s.answerId);
            }),
          )}
        </>
      )}
      <h2 className={label}>Son sorular</h2>
      {ask.conversations.length === 0 ? (
        <p className="px-3 py-2 text-name text-grey-5">Henüz konuşma yok</p>
      ) : found.length === 0 ? (
        <p className="px-3 py-2 text-name text-grey-5">Bulunamadı</p>
      ) : (
        found.map((c) =>
          item(
            c.id,
            titleOf(c),
            c.id === ask.conversationId,
            () => ask.openConversation(c.id),
            whenOf(c, ask.today),
          ),
        )
      )}
      <BrainLine />
    </div>
  );
}

/** On a phone, on the Ask page: opens the rail of questions as a drawer, and closes it again. */
export function RailButton() {
  const rail = useRail();
  return (
    <button
      type="button"
      aria-label="Sorular"
      aria-expanded={rail.open}
      aria-controls="ask-rail"
      onClick={() => rail.setOpen(!rail.open)}
      className="grid size-[34px] flex-none cursor-pointer place-items-center text-grey-6 hover:bg-grey-2 hover:text-paper aria-expanded:bg-grey-2 aria-expanded:text-paper desk:hidden"
    >
      <Icon name="menu" />
    </button>
  );
}
