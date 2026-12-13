// HQ ⌄ and the HQ menu (screen book sitting 1, A1.2 and A2): the one way out and across, the same on
// every page. The word HQ (16/500) and a down arrow: paper at the HQ, grey-5 inside a Brain and paper
// on hover. A press, or ↓ on the focused button, opens the menu under it: 360 wide, at most 560 high,
// grey-1, a 1 px grey-3 edge. A search field (40, "Beyin ya da sayfa ara") holds the focus; the rows
// (hqMenuRows.ts) scroll; the foot (48) is "+ Yeni Beyin". ↑ ↓ move, Enter opens, Esc closes and gives
// the focus back to HQ ⌄, Tab or a press outside closes. Opens and closes in 180 from its top edge.

import { type KeyboardEvent, type ReactNode, useEffect, useId, useRef, useState } from "react";
import { Icon } from "../../shell/icons.js";
import { LAYER } from "../layers.js";
import { BrainSquare10 } from "./BrainButton.js";
import { choosable, type MenuRow } from "./hqMenuRows.js";
import { PublicTag } from "./PublicTag.js";
import { look, press, type State, stateAttrs } from "./state.js";

/** What a choice is: a row, or the foot. */
export type MenuChoice = MenuRow | { type: "new"; id: "new" };

const ROW =
  "flex h-8 w-full cursor-pointer items-center gap-3 border-l-2 pr-4 pl-3.5 text-left text-body whitespace-nowrap -outline-offset-2";

function Health({ word }: { word: "izle" | "zayif" | null | undefined }) {
  if (!word || (word !== "izle" && word !== "zayif")) return null;
  return (
    <i
      role="img"
      aria-label={word === "izle" ? "İzle" : "Zayıf"}
      className={`block size-2 flex-none ${word === "izle" ? "bg-yellow" : "bg-risk"}`}
    />
  );
}

function RowBody({ row }: { row: MenuRow }): ReactNode {
  if (row.type === "page") {
    const p = row.page;
    return (
      <>
        <Icon name={p.icon} className={row.current ? "text-paper" : "text-grey-5"} />
        <span className="min-w-0 flex-1 truncate">{p.name}</span>
        {p.waiting !== undefined && p.waiting !== null && p.waiting !== 0 && (
          <span className="flex-none text-num text-grey-5">
            <b className="font-medium text-yellow">{p.waiting}</b> bekliyor
          </span>
        )}
        {p.count !== undefined && (
          <span className="flex-none text-num text-grey-5">{p.count.toLocaleString("tr-TR")}</span>
        )}
      </>
    );
  }
  if (row.type === "brain") {
    const b = row.brain;
    return (
      <>
        <span className="mx-[3px]">
          <BrainSquare10 colour={b.colour} />
        </span>
        <span className="min-w-0 flex-1 truncate">{b.ours ? "newworker" : b.name}</span>
        {b.public && <PublicTag tag={b.public} short />}
        <Health word={b.health} />
        {!row.grouped && <span className="flex-none text-num text-grey-5">{b.word}</span>}
      </>
    );
  }
  return null;
}

/** The popup: the field, the rows, the foot. */
export function HqMenuPanel({
  rows,
  text,
  onText,
  at,
  onGo,
  onKey,
  fieldRef,
  closing = false,
  loading = false,
  id,
}: {
  rows: MenuRow[];
  text: string;
  onText: (t: string) => void;
  /** The row the keys are on, among the choices (the foot last); -1 for none. */
  at: number;
  onGo: (c: MenuChoice) => void;
  onKey?: (e: KeyboardEvent<HTMLInputElement>) => void;
  fieldRef?: React.Ref<HTMLInputElement>;
  closing?: boolean;
  /** The Brains are still being read: an empty list says nothing yet. */
  loading?: boolean;
  id: string;
}) {
  const choices: MenuChoice[] = [...rows.filter(choosable), { type: "new", id: "new" }];
  const hi = choices[at];
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!hi) return;
    list.current
      ?.querySelector(`[data-row="${CSS.escape(hi.id)}"]`)
      ?.scrollIntoView?.({ block: "nearest" });
  }, [hi]);
  const none = rows.length === 0;
  const optionAttrs = (c: MenuChoice) => ({
    id: `${id}-${c.id}`,
    "data-row": c.id,
    "data-hi": c === hi ? "" : undefined,
    onPointerDown: press.onPointerDown,
    onClick: () => onGo(c),
  });
  return (
    <div
      data-part="hq-menu"
      data-closing={closing ? "" : undefined}
      aria-hidden={closing || undefined}
      className={`absolute top-[calc(100%+12px)] left-0 ${LAYER.menu} flex max-h-[min(560px,calc(100vh-72px))] w-[360px] flex-col border border-grey-3 bg-grey-1 ${closing ? "pointer-events-none drop-out" : "drop-in"}`}
    >
      <label className="flex h-10 flex-none cursor-text items-center gap-3 border-b border-grey-2 px-4 text-grey-5 focus-within:border-grey-4 focus-within:text-paper">
        <Icon name="search" />
        <input
          ref={fieldRef}
          role="combobox"
          aria-expanded="true"
          aria-controls={`${id}-list`}
          aria-activedescendant={hi ? `${id}-${hi.id}` : undefined}
          aria-label="Beyin ya da sayfa ara"
          placeholder="Beyin ya da sayfa ara"
          autoComplete="off"
          spellCheck={false}
          value={text}
          onChange={(e) => onText(e.target.value)}
          onKeyDown={onKey}
          className="h-[38px] min-w-0 flex-1 bg-transparent text-body text-paper outline-none placeholder:text-grey-5"
        />
      </label>
      <div
        ref={list}
        id={`${id}-list`}
        role="listbox"
        aria-label="HQ"
        className="min-h-0 flex-[1_1_auto] overflow-auto overscroll-contain pb-2 [scrollbar-color:var(--color-grey-3)_transparent] [scrollbar-width:thin]"
      >
        {none && loading && (
          <p role="status" aria-busy="true" className="sr-only">
            Okunuyor
          </p>
        )}
        {none && !loading && (
          <p role="status" className="px-4 py-6 text-lead text-grey-5">
            Bulunamadı
          </p>
        )}
        {rows.map((row, i) => {
          if (row.type === "label")
            return (
              <div
                key={row.id}
                role="presentation"
                className={`px-4 pb-2 text-num font-medium text-grey-5 ${i === 0 ? "pt-3" : "pt-4"}`}
              >
                {row.text}
              </div>
            );
          if (row.type === "group")
            return (
              <div
                key={row.id}
                role="presentation"
                className="sticky top-0 z-1 flex h-6 items-center justify-between border-t border-grey-2 bg-grey-1 pr-4 pl-[18px] text-num text-grey-5"
              >
                <span>{row.text}</span>
                <span>{row.n}</span>
              </div>
            );
          const isHi = row === hi;
          return (
            // biome-ignore lint/a11y/useFocusableInteractive: the field keeps the focus and the keys (aria-activedescendant); a press is the pointer's way
            <div
              key={row.id}
              role="option"
              aria-selected={isHi}
              aria-current={row.current ? "page" : undefined}
              {...optionAttrs(row)}
              className={`${ROW} ${look.motion} prs:bg-grey-3 ${
                row.current
                  ? "border-paper bg-grey-2 text-paper"
                  : `border-transparent hover:bg-grey-2 hover:text-paper ${isHi ? "bg-grey-2 text-paper" : "text-grey-6"}`
              }`}
            >
              <RowBody row={row} />
            </div>
          );
        })}
      </div>
      <div className="h-12 flex-none border-t border-grey-2">
        {/* biome-ignore lint/a11y/useFocusableInteractive: as the rows */}
        <div
          role="option"
          aria-selected={hi?.type === "new"}
          {...optionAttrs({ type: "new", id: "new" })}
          className={`flex h-[47px] cursor-pointer items-center gap-3 border-l-2 border-transparent px-4 text-body font-medium text-paper hover:bg-grey-2 prs:bg-grey-3 ${look.motion} ${hi?.type === "new" ? "bg-grey-2" : ""}`}
        >
          <Icon name="plus" />
          Yeni Beyin
        </div>
      </div>
    </div>
  );
}

/** The word HQ and its arrow. */
export function HqButton({
  current,
  open,
  onPress,
  buttonRef,
  onKeyDown,
  force,
  controls,
}: {
  /** At the HQ the word is paper; inside a Brain grey-5. */
  current: boolean;
  open: boolean;
  onPress?: () => void;
  buttonRef?: React.Ref<HTMLButtonElement>;
  onKeyDown?: (e: KeyboardEvent<HTMLButtonElement>) => void;
  force?: State;
  controls?: string;
}) {
  return (
    <button
      ref={buttonRef}
      type="button"
      data-part="hq-button"
      aria-label="HQ"
      aria-haspopup="listbox"
      aria-expanded={open}
      aria-controls={open ? controls : undefined}
      {...stateAttrs(open ? "selected" : "rest", force)}
      onPointerDown={press.onPointerDown}
      onClick={onPress}
      onKeyDown={onKeyDown}
      className={`ml-1 flex h-8 flex-none cursor-pointer items-center gap-1 px-2 text-lead font-medium whitespace-nowrap hov:bg-grey-2 hov:text-paper prs:bg-grey-3 aria-expanded:bg-grey-2 aria-expanded:text-paper ${look.motion} ${look.focus} -outline-offset-2 ${current ? "text-paper" : "text-grey-5"}`}
    >
      HQ
      <Icon
        name="down"
        className={`transition-transform motion-reduce:transition-none ${open ? "rotate-180" : ""}`}
      />
    </button>
  );
}

/**
 * HQ ⌄ with its menu. `rows(text)` gives the rows for what is typed; `onGo` acts on a choice (the
 * caller navigates). `defaultOpen` and `defaultText` are for the bench.
 */
export function HqMenu({
  rows: rowsFor,
  current,
  onGo,
  onOpenChange,
  defaultOpen = false,
  defaultText = "",
  defaultAt,
  loading = false,
}: {
  rows: (text: string) => MenuRow[];
  current: boolean;
  onGo: (c: MenuChoice) => void | Promise<unknown>;
  onOpenChange?: (open: boolean) => void;
  defaultOpen?: boolean;
  defaultText?: string;
  defaultAt?: number;
  /** The rows are still being read: no "Bulunamadı" until they have come. */
  loading?: boolean;
}) {
  const id = useId();
  const [open, setOpen] = useState(defaultOpen);
  const [closing, setClosing] = useState(false);
  const [text, setText] = useState(defaultText);
  const [at, setAt] = useState(defaultAt ?? (defaultText ? 0 : -1));
  const button = useRef<HTMLButtonElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const rows = open ? rowsFor(text) : [];
  const choices: MenuChoice[] = [...rows.filter(choosable), { type: "new", id: "new" }];

  function show() {
    clearTimeout(timer.current);
    setClosing(false);
    setText("");
    setAt(-1);
    setOpen(true);
    onOpenChange?.(true);
  }
  function close(back: boolean) {
    if (!open) return;
    setOpen(false);
    onOpenChange?.(false);
    // The panel stays 180 to close from its top edge; with less motion it goes at once.
    const reduced =
      typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!reduced) {
      setClosing(true);
      timer.current = setTimeout(() => setClosing(false), 180);
    }
    if (back) button.current?.focus();
  }
  useEffect(() => () => clearTimeout(timer.current), []);
  useEffect(() => {
    if (open && !defaultOpen) field.current?.focus({ preventScroll: true });
  }, [open, defaultOpen]);
  useEffect(() => {
    if (!open) return;
    const away = (event: Event) => {
      if (!wrap.current?.contains(event.target as Node)) close(false);
    };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  });

  function go(c: MenuChoice) {
    close(false);
    // The field is about to leave: the focus goes to HQ ⌄ now, so it is never on the page's body.
    button.current?.focus({ preventScroll: true });
    const done = onGo(c);
    // Once the move has settled, the new page's heading takes it (if the page has one, and the focus
    // has not gone anywhere else, a dialog the choice opened included).
    void Promise.resolve(done).then(
      () =>
        setTimeout(() => {
          if (document.activeElement !== button.current) return;
          document.querySelector<HTMLElement>("main h1")?.focus({ preventScroll: true });
        }, 0),
      () => undefined,
    );
  }
  function key(e: KeyboardEvent<HTMLInputElement>) {
    const n = choices.length;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setAt((a) => Math.min(n - 1, a + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setAt((a) => Math.max(0, a - 1));
    } else if (e.key === "Enter") {
      e.preventDefault();
      const c = choices[at];
      if (c) go(c);
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      close(true);
    } else if (e.key === "Tab") close(false);
  }

  return (
    <div ref={wrap} className="relative flex flex-none items-center">
      <HqButton
        buttonRef={button}
        current={current}
        open={open}
        controls={`${id}-list`}
        onPress={() => (open ? close(false) : show())}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" && !open) {
            e.preventDefault();
            show();
          }
        }}
      />
      {(open || closing) && (
        <HqMenuPanel
          id={id}
          rows={open ? rows : rowsFor(text)}
          text={text}
          onText={(t) => {
            setText(t);
            setAt(t.trim() ? 0 : -1);
          }}
          at={at}
          onGo={go}
          onKey={key}
          fieldRef={field}
          closing={!open}
          loading={loading}
        />
      )}
    </div>
  );
}
