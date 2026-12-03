// The history of conversations: a search field on top, "Kaydedilenler" pinned first, then the
// conversations by day. On the Ask page it is the left column (248 px). In the panel it is the
// "Geçmiş" dropdown with the last 7 and the same search (ask.md sections 3 and 7).

import { useState } from "react";
import { Icon } from "../shell/icons.js";
import { foldName } from "../ui/fold.js";
import { dayCaps, dayOf, dayWord } from "./format.js";
import { type Ask, useAsk } from "./store.js";
import type { Conversation } from "./types.js";

const dayLabel = "px-3 pt-3 pb-1.5 text-[12px] font-medium tracking-[0.04em] text-grey-5";

function titleOf(c: Conversation): string {
  return c.title ?? `${c.turns} soru soruldu`;
}

function match(ask: Ask, text: string): Conversation[] {
  const wanted = foldName(text);
  if (wanted === "") return ask.conversations;
  return ask.conversations.filter((c) => foldName(titleOf(c)).includes(wanted));
}

/** "Bugün 13:05", "Dün", "1 Ara": the time under each question (preview rail). */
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

export function HistoryList({
  limit,
  onPicked,
  rail = false,
}: {
  limit?: number;
  onPicked?: () => void;
  /** The Ask page's left rail: "Yeni soru" on top. */
  rail?: boolean;
}) {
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
  const item = (
    key: string,
    label: string,
    selected: boolean,
    run: () => void,
    again?: string,
    when?: string,
  ) => (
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
      className={`block w-full cursor-pointer border-l-2 px-3 py-2 text-left text-[14px] hover:bg-grey-2 hover:text-paper ${selected ? "border-paper bg-grey-2 text-paper" : "border-transparent text-grey-6"}`}
    >
      <span className="block truncate">{label}</span>
      {when !== undefined && <small className="block text-[12px] text-grey-5">{when}</small>}
    </button>
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {rail && (
        <button
          type="button"
          onClick={ask.newConversation}
          className="mx-3 mt-5 mb-2 flex flex-none cursor-pointer items-center gap-2.5 bg-grey-2 px-3 py-[9px] text-left text-[14px] text-paper hover:bg-grey-3"
        >
          <Icon name="plus" size={16} />
          Yeni soru
        </button>
      )}
      <label
        className={`flex flex-none items-center gap-2 px-3.5 text-[13px] text-grey-5 ${rail ? "mx-3 h-9" : "h-bar border-b border-grey-2"}`}
      >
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
      <div className="flex min-h-0 flex-1 flex-col gap-1 overflow-auto px-3 py-2.5 [scrollbar-color:var(--color-grey-2)_transparent] [scrollbar-width:thin]">
        {ask.conversations.length === 0 && text === "" ? (
          <p className="px-3 py-2 text-[13px] text-grey-5">Henüz konuşma yok</p>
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
              <div key={day} className="grid grid-cols-[minmax(0,1fr)] gap-0.5">
                <p className={dayLabel}>{dayCaps(day, ask.today)}</p>
                {items.map((c) =>
                  item(
                    c.id,
                    titleOf(c),
                    c.id === ask.conversationId,
                    () => open(c.id),
                    c.title ?? undefined,
                    whenOf(c, ask.today),
                  ),
                )}
              </div>
            ))}
            {days.length === 0 && saved.length === 0 && (
              <p className="px-3 py-2 text-[13px] text-grey-5">Bulunamadı</p>
            )}
          </>
        )}
      </div>
    </div>
  );
}
