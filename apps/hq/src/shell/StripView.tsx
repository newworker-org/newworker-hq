// The left strip as a picture of its data (SPEC A4): starters, İŞLERİM with its tiles, SABİT with its "+",
// the widen control, and the card a resting pointer opens. It reads nothing itself: FrameRail.tsx feeds it from
// the API, the bench feeds it samples. 72 slim, 264 wide; the widening and the page's room are the frame's.

import { Menu as BaseMenu } from "@base-ui/react/menu";
import { Popover } from "@base-ui/react/popover";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { LAYER } from "../ui/layers.js";
import { Button } from "../ui/parts/Button.js";
import { popupBox } from "../ui/parts/Menu.js";
import { Swatch } from "../ui/parts/Swatch.js";
import { look } from "../ui/parts/state.js";
import { Icon } from "./icons.js";
import type { CardAct, CardFig, CardView, TileView, Tone } from "./stripWords.js";

/** Pointer rest before a card opens, and the grace before it closes (ms). */
export const CARD_REST_MS = 300;
export const CARD_LEAVE_MS = 150;

export type PinView = {
  key: string;
  name: string;
  /** Two letters for a Brain; a team shows its icon. */
  two: string;
  team: boolean;
  colour: TileView["colour"];
  sub: string;
  figs: CardFig[];
};
export type PlusOption = { key: string; label: string; sub: string; pinned: boolean };
export type FirstDay = { done: number; steps: { word: string; run?: () => void }[] };

const KIND_ICON: Record<TileView["kind"], Parameters<typeof Icon>[0]["name"]> = {
  research: "find",
  move: "go",
  manual: "check",
  intake: "copy",
  ask: "ask",
  test: "flag",
  summary: "info",
  check: "check",
  match: "copy",
  exam: "flag",
  upload: "up",
};

/** A bar's fill in steps of 5, as classes: nothing is styled inline. */
const PCT = [
  "w-[0%]",
  "w-[5%]",
  "w-[10%]",
  "w-[15%]",
  "w-[20%]",
  "w-[25%]",
  "w-[30%]",
  "w-[35%]",
  "w-[40%]",
  "w-[45%]",
  "w-[50%]",
  "w-[55%]",
  "w-[60%]",
  "w-[65%]",
  "w-[70%]",
  "w-[75%]",
  "w-[80%]",
  "w-[85%]",
  "w-[90%]",
  "w-[95%]",
  "w-[100%]",
] as const;
const pct = (x: number) => PCT[Math.round(Math.max(0, Math.min(1, x)) * 20)];
const COLS = ["", "grid-cols-1", "grid-cols-2", "grid-cols-3", "grid-cols-4"] as const;

const toneClass = (t: Tone) =>
  t === "r" ? "text-risk" : t === "y" ? "text-yellow" : "text-grey-5";
const Blink = () => (
  <i aria-hidden="true" className="live-blink block size-1.5 flex-none bg-yellow" />
);
const BrainSquare = ({ colour }: { colour: TileView["colour"] }) =>
  colour ? <Swatch colour={colour} className="size-[7px] outline-2 outline-night" /> : null;

/** The head of a section that is a button: label, count, and (wide) the arrow. */
function Head({
  label,
  count,
  wide,
  onPress,
}: {
  label: string;
  count: string;
  wide: boolean;
  onPress: () => void;
}) {
  return (
    <button
      type="button"
      data-strip-head=""
      aria-label={`${label}, ${count}`}
      onClick={onPress}
      className={`flex w-full cursor-pointer text-grey-5 transition-colors duration-(--nw-fast) hover:bg-grey-2 hover:text-paper active:bg-grey-3 active:transition-none ${
        wide ? "h-10 items-center gap-2 px-4" : "h-11 flex-col items-center justify-center gap-0.5"
      }`}
    >
      <span className="lbl">{label}</span>
      <span className={wide ? "num text-grey-6" : "text-name font-medium text-paper"}>
        {wide ? `· ${count}` : count}
      </span>
      {wide && <Icon name="chevron" className="ml-auto" />}
    </button>
  );
}

function Tile({ t, wide, card }: { t: TileView; wide: boolean; card: CardHandlers }) {
  const edge =
    t.tone === "r" ? "border-l-risk" : t.tone === "y" ? "border-l-yellow" : "border-l-transparent";
  const wordTone =
    t.tone === "r"
      ? "text-risk"
      : t.tone === "y"
        ? "text-yellow"
        : t.state === "done"
          ? "text-grey-6"
          : "text-paper";
  return (
    <li data-job={t.state} data-kind={t.kind} data-job-id={t.id}>
      <button
        type="button"
        data-card-key={`job:${t.id}`}
        aria-label={`${t.name}: ${t.line}`}
        {...card.bind(`job:${t.id}`)}
        className={`relative flex h-14 w-full cursor-pointer border-l-2 text-grey-6 transition-colors duration-(--nw-fast) hover:bg-grey-2 active:bg-grey-3 active:transition-none ${edge} ${
          wide
            ? "items-center gap-4 pr-4 pl-3.5 text-left"
            : "flex-col items-center justify-center gap-1.5 pr-0.5"
        }`}
      >
        <span
          aria-hidden="true"
          className={`relative flex flex-none ${t.state === "done" ? "text-grey-6" : "text-paper"}`}
        >
          <Icon name={KIND_ICON[t.kind]} size={20} />
          {t.colour && (
            <span className="absolute -right-1 -bottom-1">
              <BrainSquare colour={t.colour} />
            </span>
          )}
          {t.state === "done" && (
            <span className={`absolute ${wide ? "-top-2 -right-2" : "-top-1 -left-3"}`}>
              <Icon name="check" size={12} />
            </span>
          )}
        </span>
        {wide ? (
          <span className="flex min-w-0 flex-1 flex-col gap-1">
            <span className="flex items-center gap-2 text-name leading-tight font-medium text-paper">
              <span className="min-w-0 flex-1 truncate">{t.name}</span>
              {t.when && <span className="lbl flex-none font-normal text-grey-5">{t.when}</span>}
            </span>
            <span className={`num truncate ${toneClass(t.tone)}`}>{t.line}</span>
            {t.progress !== null && (
              <span aria-hidden="true" className="relative mt-0.5 block h-0.5 bg-grey-3">
                <i
                  className={`absolute inset-y-0 left-0 bg-paper transition-[width] duration-(--nw-panel) ease-(--nw-ease) ${pct(t.progress)}`}
                />
              </span>
            )}
          </span>
        ) : (
          <>
            <span
              data-slim-word=""
              className={`lbl flex max-w-16 items-center gap-1 overflow-hidden leading-none ${wordTone} ${t.state === "done" ? "font-normal" : ""}`}
            >
              {t.state === "running" && t.progress !== null && <Blink />}
              {t.slim}
            </span>
            {t.progress !== null && (
              <span aria-hidden="true" className="relative -mt-0.5 block h-0.5 w-9 bg-grey-3">
                <i
                  className={`absolute inset-y-0 left-0 bg-paper transition-[width] duration-(--nw-panel) ease-(--nw-ease) ${pct(t.progress)}`}
                />
              </span>
            )}
          </>
        )}
      </button>
    </li>
  );
}

function PinSquare({ p }: { p: PinView }) {
  return (
    <span
      aria-hidden="true"
      className="relative flex size-8 flex-none items-center justify-center border border-grey-3 lbl tracking-wide text-paper"
    >
      {p.team ? <Icon name="ask" size={16} /> : p.two}
      {p.colour && (
        <span className="absolute -right-1 -bottom-1">
          <BrainSquare colour={p.colour} />
        </span>
      )}
    </span>
  );
}

type CardHandlers = {
  bind(key: string): {
    onPointerEnter: (e: React.PointerEvent) => void;
    onPointerLeave: () => void;
    onFocus: (e: React.FocusEvent) => void;
    onBlur: (e: React.FocusEvent) => void;
    onKeyDown: (e: React.KeyboardEvent) => void;
  };
};

/** The plus list: Brains and teams, the pinned ones ticked; a press ticks or unticks and the list stays. */
export function PlusList({
  options,
  wide,
  onToggle,
  defaultOpen,
}: {
  options: PlusOption[];
  wide: boolean;
  onToggle: (key: string) => void;
  defaultOpen?: boolean;
}) {
  return (
    <BaseMenu.Root defaultOpen={defaultOpen} modal={false}>
      <BaseMenu.Trigger
        aria-label="Sabitle"
        title="Sabitle"
        data-pin-plus=""
        className={`flex h-10 w-full cursor-pointer items-center text-grey-5 transition-colors duration-(--nw-fast) hover:bg-grey-2 hover:text-paper data-[popup-open]:bg-grey-2 data-[popup-open]:text-paper ${
          wide ? "gap-4 px-4" : "justify-center"
        }`}
      >
        <span className="flex size-8 flex-none items-center justify-center border border-grey-3">
          <Icon name="plus" />
        </span>
        {wide && <span className="text-name">Sabitle</span>}
      </BaseMenu.Trigger>
      <BaseMenu.Portal>
        <BaseMenu.Positioner side="right" align="end" sideOffset={4} className={LAYER.menu}>
          <BaseMenu.Popup className={popupBox} aria-label="Sabitlenecekler">
            <p className="lbl flex h-6 items-center px-3 text-grey-5">Beyinler ve ekipler</p>
            <div className="max-h-[288px] overflow-y-auto">
              {options.map((o) => (
                <BaseMenu.Item
                  key={o.key}
                  closeOnClick={false}
                  onClick={() => onToggle(o.key)}
                  data-pin-option={o.key}
                  aria-checked={o.pinned}
                  role="menuitemcheckbox"
                  className="flex h-6 cursor-pointer items-center gap-2 px-3 whitespace-nowrap text-grey-6 outline-none data-[highlighted]:bg-grey-2 data-[highlighted]:text-paper"
                >
                  <span
                    aria-hidden="true"
                    className="flex size-3 flex-none items-center justify-center text-paper"
                  >
                    {o.pinned && <Icon name="check" size={12} />}
                  </span>
                  <span className="min-w-0 flex-1 truncate">{o.label}</span>
                  <span className="num text-grey-5">{o.sub}</span>
                </BaseMenu.Item>
              ))}
            </div>
          </BaseMenu.Popup>
        </BaseMenu.Positioner>
      </BaseMenu.Portal>
    </BaseMenu.Root>
  );
}

const Figs = ({ figs }: { figs: CardFig[] }) =>
  figs.length === 0 ? null : (
    <div className={`mt-4 grid gap-px border border-grey-2 bg-grey-2 ${COLS[figs.length]}`}>
      {figs.map((f) => (
        <div key={f.label} className="flex min-w-0 flex-col gap-1 bg-grey-1 p-3">
          <b
            className={`text-head leading-tight font-medium ${f.tone === "y" ? "text-yellow" : ""}`}
          >
            {f.n}
          </b>
          <span className="lbl truncate text-grey-5">{f.label}</span>
        </div>
      ))}
    </div>
  );

/** The card: 336 wide, to the right of the strip, over the page. */
function Card({
  view,
  anchor,
  onAct,
  onTeam,
  over,
  out,
  leave,
}: {
  view: CardView;
  anchor: Element | null;
  onAct: (id: CardAct["id"]) => void;
  /** The team's name in the card opens its window. */
  onTeam?: (team: NonNullable<CardView["team"]>) => void;
  over: () => void;
  out: () => void;
  /** Focus left the card for somewhere that is not a tile or the card. */
  leave: (to: Node | null) => void;
}) {
  const body = (
    <>
      <div className="flex min-w-0 items-center gap-2 text-lead">
        {view.colour && <Swatch colour={view.colour} />}
        <b className="truncate font-medium">{view.head}</b>
      </div>
      {view.who && (
        <p className="mt-1 text-grey-5">
          {view.team && onTeam && view.who.startsWith(view.team.name) ? (
            <>
              <button
                type="button"
                data-card-team={view.team.key}
                onClick={() => view.team && onTeam(view.team)}
                className={`text-grey-6 underline decoration-grey-4 underline-offset-2 hov:text-paper ${look.motion} ${look.focus}`}
              >
                {view.team.name}
              </button>
              {view.who.slice(view.team.name.length)}
            </>
          ) : (
            view.who
          )}
        </p>
      )}
      <ol className={`mt-4 grid gap-1 ${COLS[view.steps.length]}`}>
        {view.steps.map((s) => {
          const bar =
            s.state === "past"
              ? "bg-grey-6"
              : s.state === "on"
                ? "bg-yellow"
                : s.state === "stuck"
                  ? "bg-risk"
                  : s.state === "ask"
                    ? "bg-yellow"
                    : "bg-grey-3";
          const ink =
            s.state === "stuck"
              ? "text-risk"
              : s.state === "ask"
                ? "text-yellow"
                : s.state === "next"
                  ? "text-grey-4"
                  : s.state === "on"
                    ? "text-paper"
                    : "text-grey-6";
          return (
            <li key={s.name} data-step={s.state} className="flex min-w-0 flex-col gap-1.5">
              <i className={`block h-0.5 ${bar}`} />
              <span
                className={`lbl flex items-center gap-1.5 truncate ${s.state === "next" ? "text-grey-5" : ink}`}
              >
                {s.state === "on" && <Blink />}
                {s.name}
              </span>
              <span className={`flex h-5 items-center text-head font-medium ${ink}`}>
                {s.count ?? ""}
              </span>
            </li>
          );
        })}
      </ol>
      {view.now && (
        <p
          className={`mt-4 ${view.tone === "r" ? "text-risk" : view.tone === "y" ? "text-yellow" : "text-grey-6"}`}
        >
          {view.now}
        </p>
      )}
      <Figs figs={view.figs} />
      <div className="mt-4 flex gap-2">
        {view.acts.map((a) => (
          <Button
            key={a.id}
            size="S"
            kind={a.main ? "main" : "quiet"}
            label={a.label}
            onPress={() => onAct(a.id)}
          />
        ))}
      </div>
    </>
  );
  // The bench shows a card without a pointer: in place beside the strip.
  if (anchor === null)
    return (
      <section
        aria-label={view.head}
        data-strip-card=""
        className="absolute top-52 left-full z-10 ml-1 w-[336px] border border-grey-3 bg-grey-1 p-4"
      >
        {body}
      </section>
    );
  return (
    <Popover.Root open modal={false}>
      <Popover.Portal>
        <Popover.Positioner
          anchor={anchor}
          side="right"
          align="start"
          sideOffset={4}
          className={LAYER.menu}
        >
          <Popover.Popup
            role="group"
            aria-label={view.head}
            data-strip-card=""
            initialFocus={false}
            finalFocus={false}
            onPointerEnter={over}
            onPointerLeave={out}
            onBlur={(e) => leave(e.relatedTarget as Node | null)}
            className="w-[336px] border border-grey-3 bg-grey-1 p-4 outline-none"
          >
            {body}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

export type StripProps = {
  wide: boolean;
  onWiden: () => void;
  /** The three starters, drawn by the one who knows what each opens. */
  starters: ReactNode;
  tiles: TileView[];
  /** All jobs of the person (the count by İŞLERİM) and how many fold into "+N". */
  count: number;
  more: number;
  onIsler: () => void;
  onTile: (id: string) => void;
  onTileAct: (id: string, act: CardAct["id"]) => void;
  /** A card's team name opens that team's window (B5). */
  onTeam?: (team: NonNullable<CardView["team"]>) => void;
  pins: PinView[];
  onPin: (key: string) => void;
  onUnpin: (key: string) => void;
  plus: PlusOption[];
  onTogglePin: (key: string) => void;
  /** Wide, first day: in place of İŞLERİM. Nothing feeds it yet (no read says what a person has done). */
  firstDay?: FirstDay;
  /** The bench shows a card without a pointer. */
  forceCard?: string;
  plusOpen?: boolean;
};

export function StripView(p: StripProps) {
  const { wide } = p;
  const [hover, setOpen] = useState<{ key: string; el: Element | null } | null>(null);
  const open = p.forceCard ? { key: p.forceCard, el: null } : hover;
  const rest = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const root = useRef<HTMLDivElement>(null);
  const place = (key: string, el: Element) => setOpen({ key, el });
  useEffect(() => () => clearTimeout(rest.current), []);
  // Esc lets a card go.
  useEffect(() => {
    if (!open) return;
    const esc = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      // The card is the topmost thing: this Esc is its own, so a window or panel under it keeps still.
      e.preventDefault();
      e.stopPropagation();
      setOpen(null);
    };
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [open]);
  const later = (fn: () => void, ms: number) => {
    clearTimeout(rest.current);
    rest.current = setTimeout(fn, ms);
  };
  const card: CardHandlers = {
    bind: (key) => ({
      onPointerEnter: (e) => {
        if (e.pointerType === "touch") return;
        const el = e.currentTarget;
        later(() => place(key, el), CARD_REST_MS);
      },
      onPointerLeave: () => later(() => setOpen(null), CARD_LEAVE_MS),
      onFocus: (e) => {
        if (e.currentTarget.matches(":focus-visible")) place(key, e.currentTarget);
      },
      onBlur: (e) => leave(e.relatedTarget as Node | null),
      onKeyDown: (e) => {
        // The card lies in a portal, so Tab from its tile would skip it: take the focus in.
        if (e.key !== "Tab" || e.shiftKey || !open || open.key !== key) return;
        const first = document.querySelector<HTMLElement>("[data-strip-card] button");
        if (!first) return;
        e.preventDefault();
        clearTimeout(rest.current);
        first.focus();
      },
    }),
  };
  function leave(to: Node | null) {
    // Focus moving between the tile and its card keeps the card.
    if (
      to instanceof Element &&
      (to.closest("[data-strip-card]") || (open?.el && open.el.contains(to)))
    )
      return;
    later(() => setOpen(null), CARD_LEAVE_MS);
  }
  const tile = open?.key.startsWith("job:")
    ? p.tiles.find((t) => `job:${t.id}` === open.key)
    : undefined;
  const pin = open?.key.startsWith("pin:")
    ? p.pins.find((x) => `pin:${x.key}` === open.key)
    : undefined;
  const sec = "flex-none border-b border-grey-2 py-2";
  return (
    <div
      ref={root}
      data-strip={wide ? "wide" : "slim"}
      className="flex min-h-0 w-full min-w-0 flex-1 flex-col"
    >
      <div className={sec}>{p.starters}</div>
      <div className="flex min-h-0 flex-1 flex-col overflow-x-hidden overflow-y-auto [scrollbar-width:none]">
        {p.firstDay && wide ? (
          <div data-first-day="" className={sec}>
            <p className="lbl flex h-8 items-center px-4 text-grey-5">
              İlk adımlar · {p.firstDay.done}/4
            </p>
            {p.firstDay.steps.map((s, i) => (
              <button
                key={s.word}
                type="button"
                onClick={s.run}
                aria-current={i === p.firstDay?.done ? "step" : undefined}
                className="flex h-10 w-full cursor-pointer items-center gap-3 px-4 text-left hover:bg-grey-2"
              >
                <i
                  aria-hidden="true"
                  className={`block size-3 border border-grey-5 ${i < (p.firstDay?.done ?? 0) ? "bg-grey-6" : ""} ${i === p.firstDay?.done ? "live-blink border-yellow" : ""}`}
                />
                <span className={i < (p.firstDay?.done ?? 0) ? "text-grey-5" : "text-paper"}>
                  {s.word}
                </span>
              </button>
            ))}
          </div>
        ) : null}
        {p.tiles.length > 0 && (
          <div data-jobs="" className={sec}>
            <Head label="İşlerim" count={String(p.count)} wide={wide} onPress={p.onIsler} />
            <ul aria-label="İşlerim">
              {p.tiles.map((t) => (
                <Tile key={t.id} t={t} wide={wide} card={card} />
              ))}
            </ul>
            {p.more > 0 && (
              <button
                type="button"
                data-more=""
                aria-label={`${p.more} iş daha`}
                onClick={p.onIsler}
                className={`flex h-10 w-full cursor-pointer items-center hover:bg-grey-2 active:bg-grey-3 ${wide ? "gap-4 px-4" : "justify-center"}`}
              >
                <span className="num flex h-6 min-w-8 items-center justify-center border border-grey-3 px-1.5 font-medium text-paper">
                  +{p.more}
                </span>
                {wide && <span className="text-grey-5">{p.more} iş daha</span>}
              </button>
            )}
          </div>
        )}
        <div data-pins="" className="flex-none py-2">
          <p className={`lbl h-8 leading-8 text-grey-5 ${wide ? "px-4" : "text-center"}`}>Sabit</p>
          <ul aria-label="Sabit">
            {p.pins.map((x) => (
              <li key={x.key}>
                <button
                  type="button"
                  data-card-key={`pin:${x.key}`}
                  aria-label={x.name}
                  {...card.bind(`pin:${x.key}`)}
                  onClick={() => p.onPin(x.key)}
                  className={`flex h-10 w-full cursor-pointer items-center hover:bg-grey-2 active:bg-grey-3 ${wide ? "gap-4 px-4" : "justify-center"}`}
                >
                  <PinSquare p={x} />
                  {wide && (
                    <span className="flex min-w-0 flex-1 items-baseline gap-3">
                      <span className="min-w-0 flex-1 truncate text-name font-medium text-paper">
                        {x.name}
                      </span>
                      <span className="num max-w-1/2 flex-none truncate text-grey-5">{x.sub}</span>
                    </span>
                  )}
                </button>
              </li>
            ))}
          </ul>
          <PlusList
            options={p.plus}
            wide={wide}
            onToggle={p.onTogglePin}
            defaultOpen={p.plusOpen}
          />
        </div>
      </div>
      <div
        className={`flex h-12 flex-none items-center border-t border-grey-2 ${wide ? "px-3" : "justify-center"}`}
      >
        <button
          type="button"
          aria-label={wide ? "Daralt" : "Genişlet"}
          title={wide ? "Daralt" : "Genişlet"}
          aria-expanded={wide}
          onClick={p.onWiden}
          className="grid size-8 cursor-pointer place-items-center text-grey-5 hover:bg-grey-2 hover:text-paper"
        >
          <Icon name="chevron" className={wide ? "rotate-180" : ""} />
        </button>
      </div>
      {open && tile && (
        <Card
          view={tile.card}
          anchor={open.el}
          onAct={(a) => (a === "open" ? p.onTile(tile.id) : p.onTileAct(tile.id, a))}
          {...(p.onTeam ? { onTeam: p.onTeam } : {})}
          over={() => clearTimeout(rest.current)}
          out={() => later(() => setOpen(null), CARD_LEAVE_MS)}
          leave={leave}
        />
      )}
      {open && pin && (
        <Card
          view={{
            head: pin.name,
            colour: pin.colour,
            who: pin.sub,
            steps: [],
            now: "",
            tone: "",
            figs: pin.figs,
            acts: [
              { id: "open", label: "Aç", main: true },
              { id: "remove", label: "Kaldır", main: false },
            ],
          }}
          anchor={open.el}
          onAct={(a) => {
            setOpen(null);
            if (a === "remove") p.onUnpin(pin.key);
            else p.onPin(pin.key);
          }}
          over={() => clearTimeout(rest.current)}
          out={() => later(() => setOpen(null), CARD_LEAVE_MS)}
          leave={leave}
        />
      )}
    </div>
  );
}
