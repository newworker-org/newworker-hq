// The chat page's left column (sheet 02): "Yeni sohbet" first, the search, then the past chats by time
// ("Bugün", "Dün", "Son 7 gün", then a month), each one line, its first question; at its foot the Brain asked
// with its count line (GET counts). On a desk it stands at 264 px on the left; on a phone it is a drawer the
// bar's rail button opens (shell/rail.tsx). Rename and delete wait for the server (contract line B-S1).

import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { api } from "../api/client.js";
import { Icon } from "../shell/icons.js";
import { useRail } from "../shell/rail.js";
import { foldName } from "../ui/fold.js";
import { useBrainName } from "./Field.js";
import { groupChats } from "./format.js";
import { useAsk } from "./store.js";
import type { Conversation } from "./types.js";

const label = "px-3 pt-3 pb-1.5 text-num font-medium text-grey-5";

function titleOf(c: Conversation): string {
  return c.title ?? `${c.turns} soru soruldu`;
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
  const groups = groupChats(found, ask.today);
  const item = (key: string, text: string, selected: boolean, run: () => void) => (
    <button
      key={key}
      type="button"
      aria-current={selected || undefined}
      title={text}
      onClick={() => {
        run();
        done();
      }}
      className={`block h-8 w-full flex-none cursor-pointer truncate border-l-2 px-3 text-left text-name leading-[30px] hover:bg-grey-2 hover:text-paper ${selected ? "border-paper bg-grey-2 text-paper" : "border-transparent text-grey-6"}`}
    >
      {text}
    </button>
  );
  return (
    <div className="flex h-full min-h-0 flex-col gap-1 overflow-auto px-3 pt-5 [scrollbar-color:var(--color-grey-2)_transparent] [scrollbar-width:thin]">
      <button
        type="button"
        onClick={() => {
          ask.newConversation();
          done();
          document.querySelector<HTMLElement>("[data-ask-field]")?.focus();
        }}
        className="mb-2 flex h-9 w-full flex-none cursor-pointer items-center gap-2.5 bg-grey-2 px-3 text-left text-name text-paper hover:bg-grey-3"
      >
        <Icon name="plus" size={16} />
        Yeni sohbet
      </button>
      <label className="mb-2 flex h-9 flex-none items-center gap-2 bg-grey-1 px-3 text-name text-grey-5 focus-within:text-paper">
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
      {ask.conversations.length === 0 ? (
        <p className="px-3 py-2 text-name text-grey-5">Henüz konuşma yok</p>
      ) : found.length === 0 ? (
        <p className="px-3 py-2 text-name text-grey-5">Bulunamadı</p>
      ) : (
        groups.map((g) => (
          <section key={g.label} aria-label={g.label} data-chats={g.label} className="grid gap-0.5">
            <h2 className={label}>{g.label}</h2>
            {g.items.map((c) =>
              item(c.id, titleOf(c), c.id === ask.conversationId, () => ask.openConversation(c.id)),
            )}
          </section>
        ))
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
