// The Brain picker (design/README.md 11.4): a search box first, "Bütün beyinler", the last five,
// then every Brain by kind with its colour, name and phase. ↑ ↓ Enter Esc, typing filters. Copies
// Vercel's switcher: search first, recent first, the current one marked. A customer's person has
// no picker: their Brain's name only. Built on Base UI's Popover; the list is our own listbox.

import { Popover } from "@base-ui/react/popover";
import { useMemo, useState } from "react";
import { Icon } from "../../shell/icons.js";
import { LAYER } from "../layers.js";
import { MenuRow, MenuSearch, popupBox } from "./Menu.js";
import { type Colour, Swatch } from "./Swatch.js";
import { look, press, type State, stateAttrs } from "./state.js";

export type PickBrain = {
  id: string;
  name: string;
  kind: "ours" | "customer" | "public";
  phase: string;
  colour: Colour;
};

const KIND_WORD: Record<PickBrain["kind"], string> = {
  ours: "Bizim",
  customer: "Müşteriler",
  public: "Açık",
};

/** Law 7: a long list shows the top rows and says how many more, never all 100,000. */
const CAP = 50;

type Line = { key: string; head?: string; brain?: PickBrain; all?: true; more?: number };

function lines(brains: PickBrain[], recent: string[], query: string): Line[] {
  const q = query.trim().toLocaleLowerCase("tr");
  const hit = (b: PickBrain) => q === "" || b.name.toLocaleLowerCase("tr").includes(q);
  const out: Line[] = [];
  if (q === "") out.push({ key: "all", all: true });
  if (q === "" && recent.length > 0) {
    out.push({ key: "h-recent", head: "Son açılanlar" });
    for (const id of recent.slice(0, 5)) {
      const b = brains.find((one) => one.id === id);
      if (b) out.push({ key: `r-${id}`, brain: b });
    }
  }
  for (const kind of ["ours", "customer", "public"] as const) {
    const found = brains.filter((b) => b.kind === kind && hit(b));
    if (found.length === 0) continue;
    out.push({
      key: `h-${kind}`,
      head: `${KIND_WORD[kind]} · ${found.length.toLocaleString("tr")}`,
    });
    for (const b of found.slice(0, CAP)) out.push({ key: `${kind}-${b.id}`, brain: b });
    if (found.length > CAP) out.push({ key: `m-${kind}`, more: found.length - CAP });
  }
  return out;
}

export function PickerList({
  brains,
  recent,
  current,
  onPick,
  query: startQuery = "",
  lit: startLit,
  focus = false,
}: {
  focus?: boolean;
  brains: PickBrain[];
  recent: string[];
  current?: string;
  onPick?: (brain: PickBrain | "all") => void;
  query?: string;
  lit?: number;
}) {
  const [query, setQuery] = useState(startQuery);
  const all = useMemo(() => lines(brains, recent, query), [brains, recent, query]);
  const choosable = all.filter((line) => line.brain || line.all);
  const [lit, setLit] = useState(startLit ?? 0);
  const litKey = choosable[Math.min(lit, choosable.length - 1)]?.key;
  return (
    <div role="listbox" aria-label="Beyinler" className={`${popupBox} w-[320px]`}>
      <MenuSearch
        focus={focus}
        value={query}
        onChange={(next) => {
          setQuery(next);
          setLit(0);
        }}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown") setLit((n) => Math.min(n + 1, choosable.length - 1));
          else if (event.key === "ArrowUp") setLit((n) => Math.max(n - 1, 0));
          else if (event.key === "Enter") {
            const line = choosable[lit];
            if (line) onPick?.(line.all ? "all" : (line.brain as PickBrain));
          } else return;
          event.preventDefault();
        }}
      />
      <div className="max-h-[288px] overflow-y-auto">
        {choosable.length === 0 && (
          <p className="flex h-6 items-center px-3 text-grey-5">Bulunamadı</p>
        )}
        {all.map((line) =>
          line.head ? (
            <p key={line.key} className="lbl flex h-6 items-end px-3 pb-1 text-grey-5">
              {line.head}
            </p>
          ) : line.more ? (
            <p key={line.key} className="num flex h-6 items-center px-3 text-grey-5">
              {line.more.toLocaleString("tr")} beyin daha · aramayı daraltın
            </p>
          ) : (
            <MenuRow
              key={line.key}
              role="option"
              aria-selected={line.key === litKey}
              lit={line.key === litKey}
              current={line.brain?.id === current}
              onClick={() => onPick?.(line.all ? "all" : (line.brain as PickBrain))}
            >
              {line.all ? (
                "Bütün beyinler"
              ) : (
                <>
                  <Swatch colour={(line.brain as PickBrain).colour} />
                  <span className="min-w-0 flex-1 truncate">{line.brain?.name}</span>
                  <span className="num text-grey-5">{line.brain?.phase}</span>
                </>
              )}
            </MenuRow>
          ),
        )}
      </div>
    </div>
  );
}

export function Picker({
  brains,
  recent,
  current,
  customer = false,
  force,
  onPick,
}: {
  brains: PickBrain[];
  recent: string[];
  current: PickBrain;
  /** A customer's person: their Brain's name, no picker. */
  customer?: boolean;
  force?: State;
  onPick?: (brain: PickBrain | "all") => void;
}) {
  const [open, setOpen] = useState(false);
  const name = (
    <>
      <Swatch colour={current.colour} />
      <span className="truncate">{current.name}</span>
    </>
  );
  if (customer) {
    return (
      <span
        data-part="picker"
        className="lbl-plain inline-flex h-6 items-center gap-2 px-1 text-paper"
      >
        {name}
      </span>
    );
  }
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger
        data-part="picker"
        {...stateAttrs("rest", force)}
        onPointerDown={press.onPointerDown}
        className={`lbl-plain inline-flex h-6 max-w-[280px] cursor-pointer items-center gap-2 px-2 text-paper hov:bg-grey-2 prs:bg-grey-3 data-[popup-open]:bg-grey-2 ${look.motion} ${look.focus}`}
      >
        {name}
        <Icon name="down" size={14} className="text-grey-5" />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner sideOffset={4} align="start" className={LAYER.menu}>
          <Popover.Popup className={`outline-none ${look.closing}`}>
            <PickerList
              brains={brains}
              recent={recent}
              current={current.id}
              focus
              onPick={(brain) => {
                setOpen(false);
                onPick?.(brain);
              }}
            />
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}
