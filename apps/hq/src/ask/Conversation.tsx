// The conversation, in its two sizes: in the right panel (432 px) and as the Ask page's middle.
// Same turns, same field, same keys. Only the room changes (ask.md section 3).
//
// Keys that act on the selected answer: k c w d z s, the digits 1 to 9, and the arrows. Every
// one of them is dead while the cursor is in a text field. Enter sends, Shift+Enter is a new line.

import { Popover } from "@base-ui/react/popover";
import { useNavigate } from "@tanstack/react-router";
import {
  type FormEvent,
  type KeyboardEvent,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { Icon } from "../shell/icons.js";
import { useKeyboard, useVerb } from "../shell/keyboard.js";
import { typingIn } from "../shell/keys.js";
import { usePanel } from "../shell/panel.js";
import { H1, Mark, Tip } from "../ui/bits.js";
import { dayOf, dayWord } from "./format.js";
import { HistoryList } from "./History.js";
import { useAsk, WHOLE_TURNS } from "./store.js";
import { metaLine, Turn } from "./Turn.js";

const iconButton =
  "group relative grid size-7 flex-none cursor-pointer place-items-center text-grey-6 hover:bg-grey-2 hover:text-paper";

function HeaderButton({
  name,
  keys,
  icon,
  onClick,
}: {
  name: string;
  keys?: string;
  icon: "plus" | "grow" | "shrink" | "close";
  onClick: () => void;
}) {
  return (
    <button type="button" aria-label={name} onClick={onClick} className={iconButton}>
      <Icon name={icon} />
      <Tip name={name} keys={keys} />
    </button>
  );
}

function HistoryDropdown() {
  const [open, setOpen] = useState(false);
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger aria-label="Geçmiş" className={iconButton}>
        <Icon name="history" />
        <Tip name="Geçmiş" />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner side="bottom" align="end" sideOffset={4} className="z-30">
          <Popover.Popup className="flex max-h-[420px] w-[300px] flex-col border border-paper bg-grey-1 outline-none">
            <HistoryList limit={7} onPicked={() => setOpen(false)} />
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

function Header({ size, foldedHistory }: { size: "panel" | "page"; foldedHistory: boolean }) {
  const ask = useAsk();
  const panel = usePanel();
  const navigate = useNavigate();
  const title = (
    <>
      <Mark className="size-[9px]" />
      <span className="truncate text-name font-medium">{ask.title}</span>
    </>
  );
  return (
    <div
      className={`mx-auto flex h-bar w-full flex-none items-center justify-between gap-2 pr-2 pl-4 ${size === "panel" ? "border-b border-grey-2" : "max-w-[760px]"}`}
    >
      {size === "page" ? (
        <H1 className="flex min-w-0 items-center gap-[9px] outline-none">{title}</H1>
      ) : (
        <h2 className="flex min-w-0 items-center gap-[9px]">{title}</h2>
      )}
      <div className="flex flex-none gap-0.5">
        {(size === "panel" || foldedHistory) && <HistoryDropdown />}
        <HeaderButton name="Yeni konuşma" icon="plus" onClick={ask.newConversation} />
        {size === "panel" ? (
          <>
            <HeaderButton
              name="Büyüt"
              icon="grow"
              onClick={() => {
                panel.close();
                void navigate({ to: "/ask" });
              }}
            />
            <HeaderButton name="Kapat" keys="Esc" icon="close" onClick={panel.close} />
          </>
        ) : (
          <HeaderButton
            name="Küçült"
            icon="shrink"
            onClick={() => {
              void navigate({ to: ask.lastPage });
              panel.open("conversation", { text: "" });
            }}
          />
        )}
      </div>
    </div>
  );
}

function Empty() {
  const ask = useAsk();
  if (ask.loading) {
    return (
      <p role="status" className="num text-grey-5">
        Yükleniyor
      </p>
    );
  }
  if (ask.starters.length === 0 && !ask.brainEmpty) return null;
  if (ask.brainEmpty) {
    return <p className="my-auto text-[14.5px] text-grey-6">Beyin henüz boş. Kaynak ekleyin.</p>;
  }
  return (
    <div className="my-auto flex flex-col gap-0.5">
      <p className="num mb-1.5 text-[10.5px] tracking-[0.09em] text-grey-5">ŞUNU SORABİLİRSİNİZ</p>
      {ask.starters.map((starter) => (
        <button
          key={starter.text}
          type="button"
          onClick={() => ask.send(starter.text)}
          className="group flex cursor-pointer items-center justify-between gap-3 border-t border-grey-2 px-0.5 py-2.5 text-left text-[14.5px] text-grey-6 hover:text-paper focus-visible:text-paper"
        >
          <span>{starter.text}</span>
          <Icon name="go" className="group-hover:text-paper" />
        </button>
      ))}
    </div>
  );
}

function Turns({
  flagFor,
  setFlagFor,
}: {
  flagFor: string | null;
  setFlagFor: (id: string | null) => void;
}) {
  const ask = useAsk();
  const days = new Set(ask.turns.map((t) => dayOf(t.answer.asked_at)));
  const out: React.ReactNode[] = [];
  let lastDay = "";
  ask.turns.forEach((turn, i) => {
    const { answer } = turn;
    const day = dayOf(answer.asked_at);
    if (days.size > 1 && day !== lastDay) {
      out.push(
        <p key={`day-${day}`} className="num -mb-3 text-[11px] tracking-[0.08em] text-grey-5">
          {dayWord(day, ask.today)}
        </p>,
      );
    }
    lastDay = day;
    const old = i < ask.turns.length - WHOLE_TURNS && !ask.openOld.has(answer.id);
    out.push(
      old ? (
        <button
          key={answer.id}
          type="button"
          onClick={() => ask.toggleOld(answer.id)}
          className="flex cursor-pointer items-baseline justify-between gap-3 border-t border-grey-2 py-2 text-left text-sm text-grey-6 hover:text-paper"
        >
          <span className="truncate">{answer.question}</span>
          <span className="num flex-none text-grey-5">{answer.known.length} bilinen</span>
        </button>
      ) : (
        <Turn
          key={answer.id}
          turn={turn}
          flagOpen={flagFor === answer.id}
          setFlagOpen={(open) => setFlagFor(open ? answer.id : null)}
        />
      ),
    );
  });
  return <>{out}</>;
}

/** The older turns of a conversation read from the access service, as lines. Turns asked here show whole. */
function Lines() {
  const ask = useAsk();
  return (
    <>
      {ask.lines.map((line) => (
        <div key={line.answer_id} className="flex flex-col gap-3">
          <div className="max-w-[88%] self-end bg-grey-2 px-3 py-2 text-[14.5px] leading-[1.45] break-words">
            {line.question ?? `${line.turn}. soru`}
          </div>
          <p className="num text-grey-5">
            {line.known} bilinen · {line.thinking} yorum
          </p>
        </div>
      ))}
    </>
  );
}

function Field({ size }: { size: "panel" | "page" }) {
  const ask = useAsk();
  const field = useRef<HTMLTextAreaElement>(null);
  const can = ask.draft.trim() !== "" && !ask.busy && ask.asking === "ok" && !ask.loading;
  const paused =
    ask.asking === "model_down"
      ? "Soru sorma şimdilik bekliyor. Yazdığınız burada duruyor."
      : ask.asking === "budget_reached"
        ? "Bu ayın bütçesi doldu. Soru sorma duruyor, yazdığınız burada duruyor. Bir yönetici açabilir."
        : null;

  function submit(event?: FormEvent) {
    event?.preventDefault();
    if (can) ask.send(ask.draft);
  }
  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
    // Enter sends. While an answer runs it does nothing, and the text stays.
    event.preventDefault();
    submit();
  }
  return (
    <div className="mx-auto w-full max-w-[760px] flex-none px-4 pt-1.5 pb-4">
      {paused !== null && (
        <p role="status" className="num mb-2 leading-normal text-grey-6">
          {paused}
        </p>
      )}
      <form
        onSubmit={submit}
        className={`flex items-end gap-2 border border-grey-2 py-[7px] pr-[7px] pl-3 focus-within:border-paper ${size === "panel" ? "bg-night" : "bg-grey-1"}`}
      >
        <label className="sr-only" htmlFor="ask-field">
          Beyne sorun
        </label>
        <textarea
          id="ask-field"
          ref={field}
          data-ask-field=""
          rows={1}
          value={ask.draft}
          onChange={(event) => ask.setDraft(event.target.value)}
          onKeyDown={onKeyDown}
          placeholder="Beyne sorun"
          className="max-h-[132px] min-w-0 flex-1 resize-none [field-sizing:content] border-0 bg-transparent py-1 text-[15px] leading-[1.45] outline-none placeholder:text-grey-5"
        />
        <button
          type="submit"
          aria-label="Gönder"
          aria-disabled={!can}
          className={`relative grid size-[30px] flex-none place-items-center ${can ? "cursor-pointer bg-yellow text-night" : "bg-grey-2 text-grey-5"}`}
        >
          <Icon name="up" />
        </button>
      </form>
    </div>
  );
}

/** The keys of the selected answer, alive only while the conversation is on screen. */
function useKeys(active: boolean, setFlagFor: (id: string | null) => void) {
  const ask = useAsk();
  const panel = usePanel();
  const { keyMapOpen } = useKeyboard();
  const turn = ask.turns.find((t) => t.answer.id === ask.selected);
  const ready = turn?.answer.state === "ready" && turn.answer.ask_back === null;
  const on = active && ready;

  useVerb("keep", () => turn && ask.keep(turn.answer.id), on && turn?.refusal !== "no_access");
  useVerb("copy", () => turn && ask.copy(turn.answer.id), on);
  useVerb(
    "flag",
    () => {
      if (!turn) return;
      if (turn.answer.flags.length > 0) ask.undo(turn.answer.id, "flag");
      else setFlagFor(turn.answer.id);
    },
    on,
  );
  useVerb("details", () => turn && panel.open("details", { about: turn.answer.id }), on);
  useVerb("undo", () => turn && metaLine(ask, turn.answer).undo && ask.undo(turn.answer.id), on);
  useVerb(
    "sources",
    () => {
      const first = turn?.answer.sources[0];
      if (turn && first) panel.open("proof", { answerId: turn.answer.id, n: first.n });
    },
    on,
  );

  const live = useRef({ ask, panel, keyMapOpen, turn, on, active });
  live.current = { ask, panel, keyMapOpen, turn, on, active };
  useEffect(() => {
    function onKey(event: globalThis.KeyboardEvent) {
      const now = live.current;
      if (!now.active || now.keyMapOpen || event.defaultPrevented || event.isComposing) return;
      if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
      if (typingIn(event.target)) return;
      // A menu or a list that is open has its own arrows.
      if (event.target instanceof HTMLElement && event.target.closest("[role=menu],[role=listbox]"))
        return;
      if (event.key === "ArrowUp" || event.key === "ArrowDown") {
        event.preventDefault();
        now.ask.move(event.key === "ArrowUp" ? -1 : 1);
      } else if (/^[1-9]$/.test(event.key) && now.on && now.turn) {
        const n = Number(event.key);
        if (now.turn.answer.sources.some((s) => s.n === n)) {
          event.preventDefault();
          now.panel.open("proof", { answerId: now.turn.answer.id, n });
        }
      }
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);
}

export function Conversation({
  size,
  foldedHistory = false,
}: {
  size: "panel" | "page";
  foldedHistory?: boolean;
}) {
  const ask = useAsk();
  const panel = usePanel();
  const box = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const [flagFor, setFlagFor] = useState<string | null>(null);
  // In the panel the keys live while it is open. The page's conversation is always on screen.
  const active =
    size === "page" || (panel.state.open && panel.state.current?.kind === "conversation");
  useKeys(active, setFlagFor);

  // The place kept: back where the person had scrolled to, else at the newest.
  useLayoutEffect(() => {
    const el = box.current;
    if (el) el.scrollTop = ask.place.current ?? el.scrollHeight;
  }, [ask.place]);
  const count = ask.turns.length;
  const lastState = ask.turns.at(-1)?.answer.state;
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new turn or a finished answer
  useLayoutEffect(() => {
    const el = box.current;
    if (el && (stick.current || ask.place.current === null)) el.scrollTop = el.scrollHeight;
  }, [count, lastState, ask.place, ask.conversationId]);

  // The panel opens with the cursor in its one field.
  const open = panel.state.open;
  useEffect(() => {
    if (size === "panel" && open) {
      document.querySelector<HTMLElement>("[data-ask-field]")?.focus();
    }
  }, [size, open]);

  const older = useRef<number | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: it runs when the number of turns changes
  useLayoutEffect(() => {
    const el = box.current;
    if (el && older.current !== null) {
      // Older turns came in above: the person keeps their line.
      el.scrollTop += el.scrollHeight - older.current;
      older.current = null;
    }
  }, [count]);

  const empty = ask.live ? ask.lines.length === 0 && count === 0 : count === 0;
  return (
    <section
      aria-label="Konuşma"
      data-ask={size}
      data-source={ask.source}
      className={`flex h-full min-h-0 min-w-0 flex-col ${size === "panel" ? "bg-grey-1" : "bg-night"}`}
    >
      <Header size={size} foldedHistory={foldedHistory} />
      <div
        ref={box}
        onScroll={(event) => {
          const el = event.currentTarget;
          ask.place.current = el.scrollTop;
          // At the bottom, a new line keeps it there. Higher up, the person's place stays.
          stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 48;
        }}
        className="@container min-h-0 flex-1 overflow-y-auto [scrollbar-color:var(--color-grey-2)_transparent] [scrollbar-width:thin]"
      >
        <div className="mx-auto flex min-h-full w-full max-w-[760px] flex-col gap-14 px-4 pt-10 pb-3 @min-[1080px]:max-w-[1116px] @min-[1080px]:px-10">
          {empty ? (
            <Empty />
          ) : ask.live ? (
            <>
              <Lines />
              <Turns flagFor={flagFor} setFlagFor={setFlagFor} />
            </>
          ) : (
            <>
              {ask.older > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    older.current = box.current?.scrollHeight ?? null;
                    ask.loadOlder();
                  }}
                  className="num cursor-pointer self-start border border-grey-2 px-2.5 py-1.5 text-grey-6 hover:border-paper hover:text-paper"
                >
                  Daha eski {ask.older} soru
                </button>
              )}
              <Turns flagFor={flagFor} setFlagFor={setFlagFor} />
            </>
          )}
        </div>
      </div>
      <Field size={size} />
    </section>
  );
}
