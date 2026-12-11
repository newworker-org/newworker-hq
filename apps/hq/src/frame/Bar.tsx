// The top bar (44 px): where am I. Two levels (designs/work-area.md parts 11a and 12): the mark and
// the word HQ (both open Bugün at the HQ), and inside a Brain "/ ■ name ▾" (frame/Picker.tsx: the name
// opens the company card, the arrow the picker), what the Brain brings (the public chip, Sabitle), the
// tabs of the level, and on the right the counts, Biz and Onlar, search and the account. Under it, inside
// a Brain and for our own people only, the band (frame/Band.tsx): the company card and Yol.
// On a phone it is two rows: the first holds the mark, the name, the switch and the buttons, the
// second holds the tabs, which scroll sideways. The rail's contents and the counts are in the menu.
// From 760 to 1099 px the bar is one row and the counts (and Dış Beyin and Sabitle) are in the
// menu too: the tabs scroll sideways where they do not fit, at every width.

import type { BrainCard } from "@hq/contracts";
import { useQuery } from "@tanstack/react-query";
import { Link, useLocation, useNavigate } from "@tanstack/react-router";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { brainQuery, reportListQuery } from "../api/queries.js";
import { RailList } from "../shell/FrameRail.js";
import { GitList } from "../shell/GitList.js";
import { Icon } from "../shell/icons.js";
import { usePins } from "../shell/pins.js";
import { Mark } from "../ui/bits.js";
import { Band, hasBand } from "./Band.js";
import { BrainBits } from "./BrainBar.js";
import { Counts, useCountParts } from "./Counts.js";
import { frameKind } from "./kind.js";
import { HqPicker, Picker } from "./Picker.js";
import { activeTab, type Scope, scopeSlug, tabsFor, type View } from "./scope.js";
import { Tabs } from "./Tabs.js";
import { useView } from "./View.js";

/** Biz and Onlar: only on a customer's Brain. */
function Switch({ view, onView }: { view: View; onView: (v: View) => void }) {
  return (
    <fieldset aria-label="Kimin gözünden" className="flex flex-none border border-grey-3">
      {(
        [
          ["our", "Biz"],
          ["their", "Onlar"],
        ] as const
      ).map(([v, word]) => (
        <button
          key={v}
          type="button"
          aria-pressed={view === v}
          onClick={() => onView(v)}
          className="h-6 cursor-pointer px-2.5 text-num font-medium text-grey-5 hover:text-paper aria-pressed:bg-paper aria-pressed:text-night"
        >
          {word}
        </button>
      ))}
    </fieldset>
  );
}

/** Sabitle and Sabit: the Brain in the rail's pins, or out of them. */
function PinButton({ brain }: { brain: BrainCard }) {
  const { isPinned, toggle } = usePins();
  const on = isPinned("brain", brain.slug);
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={() =>
        toggle({ kind: "brain", id: brain.slug, name: brain.name, to: `/brains/${brain.slug}` })
      }
      className="h-6 cursor-pointer border border-grey-3 px-2 text-num text-grey-5 hover:text-paper aria-pressed:border-paper aria-pressed:text-paper"
    >
      {on ? "Sabit" : "Sabitle"}
    </button>
  );
}

export function Bar({ children, lead }: { children: ReactNode; lead?: ReactNode }) {
  const path = useLocation({ select: (l) => l.pathname });
  const navigate = useNavigate();
  // The Brain on screen is the one the page asks for: the bar adds no call. The list of Brains is
  // asked only when the picker opens.
  const slug = scopeSlug(path);
  const brain =
    useQuery({ ...brainQuery(slug ?? "-"), enabled: slug !== null }).data?.brain ?? null;
  const kind = brain ? frameKind(brain) : "public";
  const scope: Scope = slug ? { type: "brain", slug, kind } : { type: "hq" };
  const [chosen, setChosen] = useView(slug);
  const view: View = kind === "customer" ? chosen : "our";
  // Until the Brain has come, its kind is not known, so its tabs wait with it.
  // Raporlar shows its count: the same list the page reads, so it costs one call per Brain.
  const reports = useQuery({
    ...reportListQuery(slug ?? "-", view),
    enabled: slug !== null && brain !== null,
  }).data?.reports.length;
  const tabs = slug && !brain ? [] : tabsFor(scope, view, undefined, { reports });
  const active = activeTab(tabs, path);
  const parts = useCountParts(scope, view);
  const [menu, setMenu] = useState(false);
  const header = useRef<HTMLElement>(null);

  // The menu lets go on Esc and on a press outside the bar.
  useEffect(() => {
    if (!menu) return;
    const away = (event: Event) => {
      if (!header.current?.contains(event.target as Node)) setMenu(false);
    };
    const esc = (event: KeyboardEvent) => event.key === "Escape" && setMenu(false);
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", esc);
    };
  }, [menu]);

  // On a tab the other view does not have, the switch goes to the Map, which both have.
  function pickView(next: View) {
    setChosen(next);
    if (slug && !tabsFor({ type: "brain", slug, kind }, next).some((t) => t.to === path)) {
      void navigate({ to: "/brains/$slug", params: { slug } });
    }
  }

  return (
    <header ref={header} className="relative z-30 flex-none border-b border-grey-2 bg-night">
      <div className="flex h-bar items-center gap-3 pr-3 pl-3 max-rail:h-auto desk:gap-4 desk:pr-4 max-rail:flex-wrap max-rail:gap-y-0">
        <div className="flex h-bar min-w-0 shrink items-center gap-3 max-rail:flex-1">
          {lead}
          <Link
            to="/today"
            activeOptions={{ exact: true, includeSearch: false }}
            aria-label="HQ, ana sayfa"
            className="-mx-2 flex h-7 flex-none items-center px-2 hover:bg-grey-2"
          >
            <Mark className="size-[20px]" />
          </Link>
          <Link
            to="/today"
            activeOptions={{ exact: true, includeSearch: false }}
            data-hq=""
            className="-mx-1 flex h-7 flex-none items-center px-1 text-head font-medium hover:bg-grey-2"
          >
            HQ
          </Link>
          {!slug && <HqPicker />}
          {slug && (
            <>
              <span aria-hidden="true" className="flex-none text-head text-grey-4">
                /
              </span>
              {brain && <Picker brain={brain} kind={kind} view={view} />}
            </>
          )}
        </div>
        {/* From 760 px these two stand in the row beside the name. On a phone they are the second row:
            the card first, then the tabs, which scroll sideways. */}
        <div className="contents max-rail:order-last max-rail:flex max-rail:h-9 max-rail:w-full max-rail:items-center max-rail:gap-3">
          {brain && scope.type === "brain" && (
            <div className="flex h-bar flex-none items-center max-rail:h-9">
              <BrainBits brain={brain} pin={<PinButton brain={brain} />} />
            </div>
          )}
          <div className="flex h-bar min-w-0 flex-1 justify-start bar:justify-center max-rail:h-9">
            <Tabs tabs={tabs} active={active} />
          </div>
        </div>
        <div className="flex flex-none items-center gap-2 max-rail:ml-auto">
          <Counts
            parts={parts}
            to={slug ? `/brains/${slug}/today` : "/today"}
            className="max-bar:hidden"
          />
          {kind === "customer" && <Switch view={view} onView={pickView} />}
          <GitList />
          <button
            type="button"
            aria-label="Menü"
            aria-expanded={menu}
            onClick={() => setMenu(!menu)}
            className="grid size-[34px] flex-none cursor-pointer place-items-center text-grey-6 hover:bg-grey-2 hover:text-paper aria-expanded:bg-grey-2 bar:hidden"
          >
            <Icon name="menu" />
          </button>
          {children}
        </div>
      </div>
      {/* The band: only inside a Brain, only for our own people, never in Onlar (frame/Band.tsx). */}
      {brain && scope.type === "brain" && hasBand(brain, view === "their") && (
        <Band brain={brain} />
      )}
      {menu && (
        <nav
          aria-label="Menü"
          className="absolute inset-x-0 z-30 max-h-[70vh] overflow-auto border-b border-grey-3 bg-night pb-2 bar:hidden"
        >
          <Counts
            parts={parts}
            to={slug ? `/brains/${slug}/today` : "/today"}
            className="px-4 py-3"
          />
          {brain && scope.type === "brain" && (
            <div className="flex items-center gap-3 px-4 pb-3">
              <BrainBits brain={brain} menu />
              <PinButton brain={brain} />
            </div>
          )}
          {/* From 760 px the rail is a column of its own. */}
          <div className="rail:hidden">
            <RailList wide onGo={() => setMenu(false)} />
          </div>
        </nav>
      )}
    </header>
  );
}
