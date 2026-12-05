// The top bar (44 px): where am I. The mark (always opens Bugün of newworker), the scope name that
// is the Brain picker, what the scope's Brain brings (company card, phase, the public chip, Sabitle),
// the tabs of the scope, and on the right the counts, Biz and Onlar, search and the account.
// On a phone it is two rows: the first holds the mark, the name, the switch and the buttons, the
// second holds the tabs, which scroll sideways. The rail's contents and the counts are in the menu.

import { useQuery } from "@tanstack/react-query";
import { Link, useLocation, useNavigate } from "@tanstack/react-router";
import { type ReactNode, useState } from "react";
import { brainQuery, meQuery } from "../api/queries.js";
import { RailList } from "../shell/FrameRail.js";
import { GitList } from "../shell/GitList.js";
import { Icon } from "../shell/icons.js";
import { usePins } from "../shell/pins.js";
import { Mark } from "../ui/bits.js";
import { BrainBits } from "./BrainBar.js";
import { Counts, useCountParts } from "./Counts.js";
import { frameKind } from "./kind.js";
import { Picker } from "./Picker.js";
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
          className="h-6 cursor-pointer px-2.5 text-[12px] font-medium text-grey-5 hover:text-paper aria-pressed:bg-paper aria-pressed:text-night"
        >
          {word}
        </button>
      ))}
    </fieldset>
  );
}

export function Bar({ children, lead }: { children: ReactNode; lead?: ReactNode }) {
  const path = useLocation({ select: (l) => l.pathname });
  const navigate = useNavigate();
  // Our own Brain's slug comes with who is signed in, and the Brain on screen is the one the page
  // asks for: the bar adds no call. The list of Brains is asked only when the picker opens.
  const ownSlug = useQuery(meQuery).data?.own_brain?.slug;
  const slug = scopeSlug(path, ownSlug);
  const brain =
    useQuery({ ...brainQuery(slug ?? "-"), enabled: slug !== null }).data?.brain ?? null;
  const kind = brain ? frameKind(brain) : "public";
  const scope: Scope = slug ? { type: "brain", slug, kind } : { type: "newworker" };
  const [chosen, setChosen] = useView(slug);
  const view: View = kind === "customer" ? chosen : "our";
  // Until the Brain has come, its kind is not known, so its tabs wait with it.
  const tabs = slug && !brain ? [] : tabsFor(scope, view);
  const active = activeTab(tabs, path);
  const parts = useCountParts(scope, view, ownSlug ?? null);
  const { isPinned, toggle } = usePins();
  const [menu, setMenu] = useState(false);
  const name = scope.type === "newworker" ? "newworker" : (brain?.name ?? "Beyin");

  // On a tab the other view does not have, the switch goes to the Map, which both have.
  function pickView(next: View) {
    setChosen(next);
    if (slug && !tabsFor({ type: "brain", slug, kind }, next).some((t) => t.to === path)) {
      void navigate({ to: "/brains/$slug", params: { slug } });
    }
  }

  return (
    <header className="relative z-30 flex-none border-b border-grey-2">
      <div className="flex h-bar items-center gap-3 pr-3 pl-3 max-[759px]:h-auto desk:gap-4 desk:pr-4 max-[759px]:flex-wrap max-[759px]:gap-y-0">
        <div className="flex h-bar min-w-0 flex-none items-center gap-3 max-[759px]:flex-1">
          {lead}
          <Link
            to="/"
            activeOptions={{ exact: true, includeSearch: false }}
            aria-label="HQ, ana sayfa"
            className="-mx-2 flex h-7 flex-none items-center px-2 hover:bg-grey-2"
          >
            <Mark className="size-[20px]" />
          </Link>
          <Picker scope={scope} name={name} />
        </div>
        {brain && scope.type === "brain" && (
          <div className="flex h-bar min-w-0 flex-none items-center gap-3 max-[759px]:hidden">
            <BrainBits brain={brain} their={view === "their"} />
            <button
              type="button"
              aria-pressed={isPinned("brain", brain.slug)}
              onClick={() =>
                toggle({
                  kind: "brain",
                  id: brain.slug,
                  name: brain.name,
                  to: `/brains/${brain.slug}`,
                })
              }
              className="num h-6 cursor-pointer border border-grey-3 px-2 text-grey-5 hover:text-paper aria-pressed:border-paper aria-pressed:text-paper"
            >
              {isPinned("brain", brain.slug) ? "Sabit" : "Sabitle"}
            </button>
          </div>
        )}
        <div className="h-bar min-w-0 flex-1 max-[759px]:order-last max-[759px]:h-9 max-[759px]:w-full max-[759px]:flex-none">
          <Tabs tabs={tabs} active={active} />
        </div>
        <div className="flex flex-none items-center gap-2 max-[759px]:ml-auto">
          <Counts parts={parts} className="max-[1099px]:hidden" />
          {kind === "customer" && <Switch view={view} onView={pickView} />}
          <GitList />
          <button
            type="button"
            aria-label="Menü"
            aria-expanded={menu}
            onClick={() => setMenu(!menu)}
            className="grid size-[34px] flex-none cursor-pointer place-items-center text-grey-6 hover:bg-grey-2 hover:text-paper aria-expanded:bg-grey-2 min-[760px]:hidden"
          >
            <Icon name="menu" />
          </button>
          {children}
        </div>
      </div>
      {menu && (
        <nav
          aria-label="Menü"
          className="absolute inset-x-0 z-30 max-h-[70vh] overflow-auto border-b border-grey-3 bg-night pb-2 min-[760px]:hidden"
        >
          <Counts parts={parts} className="px-4 py-3" />
          {brain && scope.type === "brain" && (
            <div className="flex items-center gap-3 px-4 pb-3">
              <BrainBits brain={brain} their={view === "their"} />
            </div>
          )}
          <RailList wide onGo={() => setMenu(false)} />
        </nav>
      )}
    </header>
  );
}
