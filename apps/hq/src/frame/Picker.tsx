// The Brain's name in the bar and the Brain picker (work area, designs/work-area.md parts 9 and 11a).
// Inside a Brain the bar reads "HQ / ■ name ▾". The name opens the company card (CompanyWindow); our
// own Brain has no company card, so there the name opens the picker too. The arrow opens the picker: a
// search field and the list, HQ first, then our own Brain, then the Brains grouped by phase (a
// customer's Brain with its phase colour and its open gaps), and at the foot "Tüm Beyinler" and
// "Yeni Beyin". Arrow keys move, Enter goes, Esc leaves. Real Brains from the API.
// In the Onlar view a customer sees one Brain, theirs: the name opens their card, and there is no list.

import type { BrainCard, Phase } from "@hq/contracts";
import { isClosedLife } from "@hq/contracts";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { brainsQuery } from "../api/queries.js";
import { Icon } from "../shell/icons.js";
import { foldName } from "../ui/fold.js";
import { CompanyWindow } from "./CompanyWindow.js";
import { type FrameKind, PHASE_FILL, PHASE_LIST, PHASE_TEXT, PHASE_WORD } from "./kind.js";
import type { View } from "./scope.js";

type Row =
  | { type: "hq"; id: string; label: string }
  | { type: "head"; id: string; label: string; phase: Phase | null }
  | { type: "brain"; id: string; brain: BrainCard }
  | { type: "all" | "new"; id: string; label: string };

/** HQ first, then our own Brain, then the Brains by phase, the latest phase first, each group by name. */
export function pickerRows(brains: readonly BrainCard[], text: string): Row[] {
  const asked = foldName(text);
  const fits = (b: BrainCard) =>
    asked === "" ||
    foldName(b.name).includes(asked) ||
    (b.kind === "own" && "newworker".includes(asked));
  const live = brains.filter((b) => !isClosedLife(b.life) && fits(b));
  const rows: Row[] = [];
  if (asked === "" || "hq".includes(asked)) rows.push({ type: "hq", id: "hq", label: "HQ" });
  for (const own of live.filter((b) => b.kind === "own")) {
    rows.push({ type: "brain", id: own.id, brain: own });
  }
  const others = live.filter((b) => b.kind !== "own");
  const groups: (Phase | null)[] = [...PHASE_LIST].reverse();
  groups.push(null);
  for (const phase of groups) {
    const here = others
      .filter((b) => b.phase === phase)
      .sort((a, b) => a.name.localeCompare(b.name, "tr"));
    if (here.length === 0) continue;
    rows.push({
      type: "head",
      id: `h-${phase ?? "none"}`,
      label: phase ? PHASE_WORD[phase] : "Ortak ve sektör",
      phase,
    });
    for (const brain of here) rows.push({ type: "brain", id: brain.id, brain });
  }
  rows.push({ type: "all", id: "all", label: "Tüm Beyinler" });
  rows.push({ type: "new", id: "new", label: "Yeni Beyin" });
  return rows;
}

const choosable = (r: Row) => r.type !== "head";

/**
 * The Brain's square: a Brain with a phase takes its phase colour, one without a grey edge. Our own is
 * paper in the bar (a name is neither alive nor waiting), and the live yellow square only in the picker's
 * list (`live`), as frame round 3 drew it.
 */
export function BrainSquare({
  brain,
  live = false,
  className = "",
}: {
  brain: BrainCard;
  live?: boolean;
  className?: string;
}) {
  const fill =
    live && brain.kind === "own" ? "live-blink border-yellow bg-yellow" : squareFill(brain);
  return <i aria-hidden="true" className={`block size-2 flex-none border ${fill} ${className}`} />;
}

/** The classes of a Brain's square at rest, as the bar draws it; a window's head takes the same. */
export function squareFill(brain: Pick<BrainCard, "kind" | "phase">): string {
  if (brain.kind === "own") return "border-paper bg-paper";
  return brain.phase ? PHASE_FILL[brain.phase] : "border-grey-3";
}

/** At the HQ the picker is the arrow beside the word HQ: the way into a Brain, and Yeni Beyin, from the bar. */
/** The word HQ beside the mark: it opens the picker (his word of 5 Dec: "the wordmark is a dropdown"). The mark goes to Bugün. */
export function HqPicker() {
  return <PickerMenu name="HQ" arrowOnly={false} />;
}

/** What the bar shows of a Brain after "HQ /": its square and name, and (but in Onlar) the picker's arrow. */
export function Picker({ brain, kind, view }: { brain: BrainCard; kind: FrameKind; view: View }) {
  const [cardOpen, setCardOpen] = useState(false);
  const their = kind === "customer" && view === "their";
  const name = kind === "own" ? "newworker" : brain.name;
  const card = (
    <CompanyWindow
      slug={brain.slug}
      name={brain.name}
      view={their ? "their" : "our"}
      open={cardOpen}
      onOpenChange={setCardOpen}
    />
  );
  const nameButton = (
    <button
      type="button"
      aria-label={`${name}: şirket kartı`}
      title="Şirket kartı"
      onClick={() => setCardOpen(true)}
      className="-ml-1.5 flex h-8 min-w-0 max-w-[min(40vw,320px)] cursor-pointer items-center gap-2 px-1.5 hover:bg-grey-2"
    >
      <BrainSquare brain={brain} />
      <span className="truncate text-head font-medium">{name}</span>
    </button>
  );
  if (their) {
    return (
      <>
        {nameButton}
        {card}
      </>
    );
  }
  return (
    <PickerMenu brain={brain} name={name} arrowOnly={kind !== "own"} nameButton={nameButton}>
      {kind !== "own" && card}
    </PickerMenu>
  );
}

function PickerMenu({
  brain,
  name,
  arrowOnly,
  nameButton,
  children,
}: {
  /** The Brain on screen; none at the HQ. */
  brain?: BrainCard;
  name: string;
  /** The button is the arrow alone (the name beside it, if any, is its own button). */
  arrowOnly: boolean;
  nameButton?: React.ReactNode;
  children?: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [at, setAt] = useState(0);
  const navigate = useNavigate();
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const brains = useQuery({ ...brainsQuery, enabled: open }).data?.brains;
  const rows = useMemo(() => pickerRows(brains ?? [], text), [brains, text]);
  const picks = rows.filter(choosable);
  const current = picks[Math.min(at, picks.length - 1)];

  useEffect(() => {
    if (open) field.current?.focus();
  }, [open]);
  // A press outside lets go.
  useEffect(() => {
    if (!open) return;
    const away = (event: Event) => {
      const target = event.target as Node;
      if (!box.current?.contains(target) && !trigger.current?.contains(target)) {
        setOpen(false);
        setText("");
        setAt(0);
      }
    };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [open]);

  function close(back: boolean) {
    setOpen(false);
    setText("");
    setAt(0);
    if (back) trigger.current?.focus();
  }
  function go(row: Row) {
    close(false);
    if (row.type === "hq") void navigate({ to: "/today" });
    else if (row.type === "all") void navigate({ to: "/brains" });
    else if (row.type === "new") void navigate({ to: "/brains", search: { yeni: 1 } });
    else if (row.type === "brain") {
      void navigate({ to: "/brains/$slug", params: { slug: row.brain.slug } });
    }
  }
  function key(event: React.KeyboardEvent) {
    if (event.key === "Escape") {
      event.preventDefault();
      close(true);
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const n = picks.length;
      setAt((a) => (n === 0 ? 0 : (a + (event.key === "ArrowDown" ? 1 : n - 1)) % n));
    } else if (event.key === "Tab") {
      // Tab leaves the picker: it closes, and the focus goes on from the name's button.
      close(true);
    } else if (event.key === "Enter") {
      event.preventDefault();
      if (current) go(current);
    }
  }

  return (
    <div className="relative flex min-w-0 shrink items-center">
      {arrowOnly && nameButton}
      <button
        ref={trigger}
        type="button"
        aria-label={`${name}: Beyin seç`}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => (open ? close(false) : setOpen(true))}
        title={arrowOnly ? "Beyin seç" : name}
        className={`flex h-8 min-w-0 cursor-pointer items-center gap-2 hover:bg-grey-2 aria-expanded:bg-grey-2 ${
          arrowOnly ? "flex-none px-1.5" : "-ml-1.5 max-w-[min(40vw,320px)] px-1.5"
        }`}
      >
        {!arrowOnly && brain && <BrainSquare brain={brain} />}
        {!arrowOnly && (
          <span data-hq={brain ? undefined : ""} className="truncate text-head font-medium">
            {name}
          </span>
        )}
        <Icon name="down" size={12} />
      </button>
      {children}
      {open && (
        <div
          ref={box}
          className="absolute top-[calc(100%+4px)] left-0 z-30 w-[300px] max-w-[calc(100vw-24px)] border border-grey-3 bg-grey-1"
        >
          <input
            ref={field}
            role="combobox"
            aria-expanded="true"
            aria-controls={`${id}-list`}
            aria-activedescendant={current ? `${id}-${current.id}` : undefined}
            aria-label="Beyin ara"
            placeholder="Beyin ara"
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              setAt(0);
            }}
            onKeyDown={key}
            autoComplete="off"
            className="h-9 w-full border-b border-grey-3 bg-transparent px-3.5 text-name outline-none"
          />
          <div
            id={`${id}-list`}
            role="listbox"
            aria-label="Beyinler"
            className="max-h-[min(60vh,420px)] overflow-auto py-1"
          >
            {rows.map((row) => {
              if (row.type === "head") {
                return (
                  <div
                    key={row.id}
                    role="presentation"
                    className={`px-3.5 pt-2.5 pb-1 text-num font-medium ${row.phase ? PHASE_TEXT[row.phase] : "text-grey-5"}`}
                  >
                    {row.label}
                  </div>
                );
              }
              const on = row === current;
              return (
                // biome-ignore lint/a11y/useFocusableInteractive lint/a11y/useKeyWithClickEvents: the field keeps the focus and the keys (aria-activedescendant); a press is the pointer's way
                <div
                  key={row.id}
                  id={`${id}-${row.id}`}
                  role="option"
                  aria-selected={on}
                  onPointerMove={() => setAt(picks.indexOf(row))}
                  onClick={() => go(row)}
                  className={`flex min-h-[30px] cursor-pointer items-center gap-2.5 px-3.5 py-1 text-name ${on ? "bg-grey-2" : ""} ${row.type === "all" ? "mt-1 border-t border-grey-2" : ""} ${row.type === "hq" ? "mb-1 border-b border-grey-2" : ""}`}
                >
                  {row.type === "brain" ? (
                    <>
                      <BrainSquare brain={row.brain} live />
                      <span className="min-w-0 flex-1 truncate">
                        {row.brain.kind === "own" ? "newworker" : row.brain.name}
                      </span>
                      {/* boşluk is the open questions everywhere (holes), never the card's gap claims. */}
                      {row.brain.kind !== "own" && (row.brain.holes ?? 0) > 0 && (
                        <span className="flex-none text-num text-grey-5">
                          <b className="num font-medium">{row.brain.holes}</b> boşluk
                        </span>
                      )}
                    </>
                  ) : row.type === "hq" ? (
                    <>
                      <i aria-hidden="true" className="block size-2 flex-none" />
                      <span className="flex-1 font-medium">{row.label}</span>
                    </>
                  ) : (
                    <span className="flex-1 font-medium">{row.label}</span>
                  )}
                </div>
              );
            })}
            {picks.filter((r) => r.type === "brain").length === 0 && text !== "" && (
              <div role="presentation" className="px-3.5 py-2 text-name text-grey-5">
                Bu adla Beyin yok.
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
