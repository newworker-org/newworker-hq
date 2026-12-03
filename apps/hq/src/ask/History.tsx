// The history of conversations: a search field on top, "Kaydedilenler" pinned first, then the
// conversations by day. On the Ask page it is the left column (248 px). In the panel it is the
// "Geçmiş" dropdown with the last 7 and the same search (ask.md sections 3 and 7).

import { useState } from "react";
import { Icon } from "../shell/icons.js";
import { foldName } from "../ui/fold.js";
import { dayCaps } from "./format.js";
import { type Ask, useAsk } from "./store.js";
import type { Conversation } from "./types.js";

const dayLabel = "num px-2 font-medium pt-2.5 pb-1 text-[11px] tracking-[0.08em] text-grey-5";

function titleOf(c: Conversation): string {
  return c.title ?? `${c.turns} soru soruldu`;
}

function match(ask: Ask, text: string): Conversation[] {
  const wanted = foldName(text);
  if (wanted === "") return ask.conversations;
  return ask.conversations.filter((c) => foldName(titleOf(c)).includes(wanted));
}

export function HistoryList({ limit, onPicked }: { limit?: number; onPicked?: () => void }) {
  const ask = useAsk();
  const [text, setText] = useState("");
  const found = match(ask, text);
  const shown = limit === undefined || text !== "" ? found : found.slice(0, limit);
  const saved = ask.saved.filter((s) => foldName(s.text).includes(foldName(text)));

  const days: { day: string; items: Conversation[] }[] = [];
  for (const c of shown) {
    const last = days.at(-1);
    if (last?.day === c.day) last.items.push(c);
    else days.push({ day: c.day, items: [c] });
  }

  const open = (id: string, answerId?: string) => {
    ask.openConversation(id);
    if (answerId) ask.select(answerId);
    onPicked?.();
  };
  const item = (key: string, label: string, selected: boolean, run: () => void, again?: string) => (
    <button
      key={key}
      type="button"
      aria-current={selected || undefined}
      title={label}
      onClick={run}
      onKeyDown={(event) => {
        // Shift+Enter asks the question again (ask.md section 4).
        if (event.key === "Enter" && event.shiftKey && again !== undefined) {
          event.preventDefault();
          ask.send(again);
          onPicked?.();
        }
      }}
      className={`block w-full cursor-pointer truncate px-2 py-1.5 text-left text-[13.5px] hover:bg-grey-2 hover:text-paper ${selected ? "bg-grey-2 text-paper" : "text-grey-6"}`}
    >
      {label}
    </button>
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <label className="num flex h-bar flex-none items-center gap-2 border-b border-grey-2 px-3.5 text-grey-5">
        <Icon name="search" size={14} />
        <input
          type="search"
          value={text}
          onChange={(event) => setText(event.target.value)}
          placeholder="Geçmişte ara"
          aria-label="Geçmişte ara"
          className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-grey-5"
        />
      </label>
      <div className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-auto px-2 py-2.5 [scrollbar-color:var(--color-grey-2)_transparent] [scrollbar-width:thin]">
        {ask.conversations.length === 0 && text === "" ? (
          <p className="num px-2 py-1.5 text-grey-5">Henüz konuşma yok</p>
        ) : (
          <>
            {saved.length > 0 && (
              <>
                <p className={dayLabel}>KAYDEDİLENLER</p>
                {saved.map((s) =>
                  item(`k-${s.answerId}`, s.text, false, () => open(s.conversationId, s.answerId)),
                )}
              </>
            )}
            {days.map(({ day, items }) => (
              <div key={day} className="grid gap-0.5">
                <p className={dayLabel}>{dayCaps(day, ask.today)}</p>
                {items.map((c) =>
                  item(
                    c.id,
                    titleOf(c),
                    c.id === ask.conversationId,
                    () => open(c.id),
                    c.title ?? undefined,
                  ),
                )}
              </div>
            ))}
            {days.length === 0 && saved.length === 0 && (
              <p className="num px-2 py-1.5 text-grey-5">Bulunamadı</p>
            )}
          </>
        )}
      </div>
    </div>
  );
}
