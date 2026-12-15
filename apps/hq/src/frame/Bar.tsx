// The top bar (screen book sitting 1, A1): 48 high, three zones, the same at 1,536 and 2,570 wide.
//   left    the mark (home to the HQ's Bugün, tip "HQ · Bugün"); the one scope switch: "Bütün Beyinler ⌄"
//           at the HQ, the Brain's square and name inside one (A2, sheet 01 of 14 Dec); on a public Brain
//           the Dış Beyin chip
//   middle  the place's tabs, centred on the screen; if they would touch a side zone, centred between
//           the zones. The 2 px line slides to the new tab in 180
//   right   "N bekliyor" (the number yellow; inside a Brain that Brain's only), Biz | Onlar on a
//           customer's Brain, search, the account. No Sabitle, no Ekle, no Araştır
// Under it, inside a Brain that is not ours and not in Onlar, the Brain line: 2 px in the Brain's
// colour, drawn left to right in 320 when the Brain is entered. The dashed band is gone; the page
// gains its height.
// Onlar shows the frame as the company's people see it: no mark link, no switch, the name
// only, their tabs, no Brain line, no count.
// Under 1,100 px the count goes into the menu (≡); under 760 px the tabs take a second row.

import type { BrainCard } from "@hq/contracts";
import { isClosedLife } from "@hq/contracts";
import { useQuery } from "@tanstack/react-query";
import { Link, useLocation, useNavigate } from "@tanstack/react-router";
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import { brainQuery, brainsQuery, reportListQuery } from "../api/queries.js";
import { NEW_BRAIN_EVENT } from "../research/newBrainEvent.js";
import { RailList } from "../shell/FrameRail.js";
import { GitList } from "../shell/GitList.js";
import { Icon } from "../shell/icons.js";
import { Mark } from "../ui/bits.js";
import { BrainLine } from "../ui/parts/BrainButton.js";
import { HqMenu, type MenuChoice, type ScopeBrain } from "../ui/parts/HqMenu.js";
import { type MenuBrain, menuRows } from "../ui/parts/hqMenuRows.js";
import { publicOf } from "../ui/parts/PublicTag.js";
import { colourOf } from "../ui/parts/Swatch.js";
import { LiveBrainButton, LiveDisChip, type OpenBrain, useScopeBrain } from "./BrainOpen.js";
import { askBrainWindow } from "./BrainWindow.js";
import { Counts, useCountParts } from "./Counts.js";
import { type FrameKind, frameKind, PHASE_LIST, PHASE_WORD } from "./kind.js";
import { opened, useRecent } from "./recent.js";
import { activeTab, keepTab, type Scope, scopeSlug, tabsFor, type View } from "./scope.js";
import { Tabs } from "./Tabs.js";
import { useView } from "./View.js";

/** Biz and Onlar: only on a customer's Brain. */
function Switch({ view, onView }: { view: View; onView: (v: View) => void }) {
  return (
    <fieldset aria-label="Kimin gözünden" className="mx-1 flex h-8 flex-none border border-grey-3">
      {(
        [
          ["our", "Biz"],
          ["their", "Onlar"],
        ] as const
      ).map(([v, word], i) => (
        <button
          key={v}
          type="button"
          aria-pressed={view === v}
          onClick={() => onView(v)}
          className={`h-full cursor-pointer px-3 text-body font-medium text-grey-5 transition-colors hover:bg-grey-2 hover:text-paper active:bg-grey-3 active:transition-none aria-pressed:bg-grey-3 aria-pressed:text-paper ${i > 0 ? "border-l border-grey-3" : ""}`}
        >
          {word}
        </button>
      ))}
    </fieldset>
  );
}

/** "3 bekliyor": what waits for a person; opens Bugün. Nothing when nothing waits. */
export function Waiting({ n, to, of }: { n: number | string | null; to: string; of?: string }) {
  if (n === null || n === 0) return null;
  return (
    <Link
      to={to}
      data-counts=""
      title={of ? `${n} bekliyor ${of}` : undefined}
      className="flex h-8 flex-none items-center gap-1.5 px-2.5 text-body font-medium whitespace-nowrap text-grey-6 transition-colors hover:bg-grey-2 active:bg-grey-3 active:transition-none max-bar:hidden"
    >
      <b className="font-medium text-yellow">{n}</b> bekliyor
    </Link>
  );
}

/**
 * The three zones. The tabs stand centred on the screen; when the left or right zone would come within
 * 24 of them they are centred between the zones instead (`data-tight`).
 */
export function BarZones({
  left,
  middle,
  right,
}: {
  left: ReactNode;
  middle: ReactNode;
  right: ReactNode;
}) {
  const row = useRef<HTMLDivElement>(null);
  const [tight, setTight] = useState(false);
  useLayoutEffect(() => {
    const el = row.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    // What each zone's content takes, measured the same way in both layouts, so the choice never swings.
    const check = () => {
      const [l, m, r] = Array.from(el.children) as HTMLElement[];
      if (!l || !m || !r) return;
      const box = el.getBoundingClientRect();
      const lastLeft = l.lastElementChild?.getBoundingClientRect();
      const firstRight = r.firstElementChild?.getBoundingClientRect();
      const leftEnd = lastLeft ? lastLeft.right - box.left : 0;
      const rightStart = firstRight ? firstRight.left - box.left : box.width;
      const mid = (m.firstElementChild as HTMLElement | null)?.scrollWidth ?? 0;
      const x = (box.width - mid) / 2;
      const next = mid > 0 && (x < leftEnd + 24 || x + mid > rightStart - 24);
      setTight((was) => (was === next ? was : next));
    };
    check();
    const watch = new ResizeObserver(check);
    watch.observe(el);
    for (const child of Array.from(el.children)) watch.observe(child);
    return () => watch.disconnect();
  });
  return (
    <div
      ref={row}
      data-tight={tight ? "" : undefined}
      className={`grid h-bar items-center pr-3 max-rail:flex max-rail:h-auto max-rail:flex-wrap ${
        tight
          ? "grid-cols-[auto_minmax(0,1fr)_auto]"
          : "grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]"
      }`}
    >
      <div className="flex h-bar min-w-0 items-center max-rail:flex-1">{left}</div>
      <div
        className={`flex h-bar min-w-0 justify-center max-rail:order-last max-rail:h-9 max-rail:w-full max-rail:justify-start ${tight ? "justify-self-center" : ""}`}
      >
        {middle}
      </div>
      <div className="flex h-bar min-w-0 items-center justify-end gap-1">{right}</div>
    </div>
  );
}

/** The mark: home to the HQ's Bugün. In Onlar it is only the mark. */
export function MarkBox({ link }: { link: boolean }) {
  const box = "flex h-bar w-rail flex-none items-center justify-center";
  if (!link)
    return (
      <span className={box}>
        <Mark className="size-[22px]" />
      </span>
    );
  return (
    <Link
      to="/today"
      activeOptions={{ exact: true, includeSearch: false }}
      aria-label="HQ · Bugün"
      title="HQ · Bugün"
      className={`${box} transition-colors -outline-offset-2 hover:bg-grey-2 active:bg-grey-3 active:transition-none`}
    >
      <Mark className="size-[22px]" />
    </Link>
  );
}

/** A Brain as a row of the HQ menu. */
export function menuBrain(b: BrainCard): MenuBrain {
  const own = b.kind === "own";
  const health = b.health?.word;
  return {
    id: b.id,
    slug: b.slug,
    name: b.name,
    ours: own,
    colour: own ? null : colourOf(b.id),
    phase: b.phase ? PHASE_LIST.indexOf(b.phase) : null,
    word: own ? "Bizim Beyin" : b.phase ? PHASE_WORD[b.phase] : "",
    health: health === "izle" || health === "zayif" ? health : null,
    public: publicOf(b.share, Date.now()),
  };
}

/** The scope switch as the app reads it: the Brains are asked once the menu opens. */
function LiveHqMenu(props: {
  brain: BrainCard | null;
  path: string;
  kind: FrameKind;
  onOpenBrain?: OpenBrain | undefined;
}) {
  // The hook of the Brain's phase cannot be asked at the HQ, so each level has its own caller.
  return props.brain ? (
    <InBrainMenu {...props} brain={props.brain} />
  ) : (
    <ScopeMenu {...props} scopeBrain={null} />
  );
}

function InBrainMenu(props: {
  brain: BrainCard;
  path: string;
  kind: FrameKind;
  onOpenBrain?: OpenBrain | undefined;
}) {
  const scopeBrain = useScopeBrain(props.brain);
  return <ScopeMenu {...props} scopeBrain={scopeBrain} />;
}

function ScopeMenu({
  brain,
  scopeBrain,
  path,
  kind,
  onOpenBrain,
}: {
  brain: BrainCard | null;
  scopeBrain: ScopeBrain | null;
  path: string;
  kind: FrameKind;
  onOpenBrain?: OpenBrain | undefined;
}) {
  const navigate = useNavigate();
  const [asked, setAsked] = useState(false);
  const brainsRead = useQuery({ ...brainsQuery, enabled: asked });
  const brains = brainsRead.data?.brains;
  const recent = useRecent();
  const live = (brains ?? []).filter((b) => !isClosedLife(b.life));
  // The Brain you are in leads the list even when the list has not come or has closed it.
  const here = brain ? menuBrain(brain) : null;
  const menuBrains = live.map(menuBrain);
  if (here && !menuBrains.some((b) => b.slug === here.slug)) menuBrains.push(here);
  const rows = (text: string) =>
    menuRows({
      brains: menuBrains,
      recent,
      text,
      here: brain ? { brain: brain.slug } : "hq",
      phaseWords: PHASE_LIST.map((p) => PHASE_WORD[p]),
    });
  function go(c: MenuChoice) {
    if (c.type === "new") {
      // On Beyinler already the address does not change, so the page is also told: every use opens it.
      const moved = navigate({ to: "/brains", search: { yeni: 1 } });
      window.dispatchEvent(new Event(NEW_BRAIN_EVENT));
      return moved;
    }
    if (c.type === "card") {
      if (onOpenBrain) onOpenBrain(c.brain.slug, "kart");
      else askBrainWindow(c.brain.slug, "kart");
      return undefined;
    }
    if (c.type === "hq") return navigate({ to: keepTab(path, { type: "hq" }) });
    if (c.type === "brain") {
      const card = live.find((b) => b.slug === c.brain.slug);
      const target: Scope = {
        type: "brain",
        slug: c.brain.slug,
        kind: card ? frameKind(card) : kind,
      };
      return navigate({ to: keepTab(path, target) });
    }
    return undefined;
  }
  return (
    <HqMenu
      rows={rows}
      brain={scopeBrain}
      onGo={go}
      onOpenChange={(o) => o && setAsked(true)}
      loading={asked && brainsRead.isPending}
    />
  );
}

export function Bar({
  children,
  lead,
  onOpenBrain,
}: {
  children: ReactNode;
  lead?: ReactNode;
  /** The seam to the Brain window (the next task). Left out: the company card and Yol open. */
  onOpenBrain?: OpenBrain;
}) {
  const path = useLocation({ select: (l) => l.pathname });
  const navigate = useNavigate();
  // The Brain on screen is the one the page asks for: the bar adds no call for it.
  const slug = scopeSlug(path);
  const brain =
    useQuery({ ...brainQuery(slug ?? "-"), enabled: slug !== null }).data?.brain ?? null;
  const kind = brain ? frameKind(brain) : "public";
  const scope: Scope = slug ? { type: "brain", slug, kind } : { type: "hq" };
  const [chosen, setChosen] = useView(slug);
  const view: View = kind === "customer" ? chosen : "our";
  const their = kind === "customer" && view === "their";
  // Until the Brain has come, its kind is not known, so its tabs wait with it.
  // Raporlar shows its count: the same list the page reads, so it costs one call per Brain.
  const reports = useQuery({
    ...reportListQuery(slug ?? "-", view),
    enabled: slug !== null && brain !== null,
  }).data?.reports.length;
  const tabs = slug && !brain ? [] : tabsFor(scope, view, undefined, { reports });
  const active = activeTab(tabs, path);
  const parts = useCountParts(scope, view);
  const waiting = parts.find((p) => p.key === "bekliyor");
  const [menu, setMenu] = useState(false);
  const header = useRef<HTMLElement>(null);
  const today = slug ? `/brains/${slug}/today` : "/today";

  // Son açılan: a Brain entered goes first.
  useEffect(() => {
    if (brain) opened(brain.slug);
  }, [brain]);

  // The narrow menu lets go on Esc and on a press outside the bar.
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

  const left = (
    <>
      {lead}
      <MarkBox link={!their} />
      {!their && (!slug || brain) && (
        <LiveHqMenu brain={brain} path={path} kind={kind} onOpenBrain={onOpenBrain} />
      )}
      {brain && <LiveBrainButton brain={brain} their={their} />}
      {brain && kind === "public" && <LiveDisChip key={brain.slug} brain={brain} />}
    </>
  );
  const right = (
    <>
      {!their && (
        <Waiting
          n={waiting ? waiting.n : null}
          to={today}
          {...(waiting?.of ? { of: waiting.of } : {})}
        />
      )}
      {kind === "customer" && <Switch view={view} onView={pickView} />}
      <GitList />
      <button
        type="button"
        aria-label="Menü"
        aria-expanded={menu}
        onClick={() => setMenu(!menu)}
        className="grid size-8 flex-none cursor-pointer place-items-center text-grey-6 hover:bg-grey-2 hover:text-paper aria-expanded:bg-grey-2 bar:hidden"
      >
        <Icon name="menu" />
      </button>
      {children}
    </>
  );

  return (
    <header ref={header} className="relative z-30 flex-none border-b border-grey-2 bg-night">
      <BarZones left={left} middle={<Tabs tabs={tabs} active={active} />} right={right} />
      {brain && !their && kind !== "own" && (
        <span className="absolute inset-x-0 top-full -mt-px block">
          <BrainLine key={brain.id} colour={colourOf(brain.id)} />
        </span>
      )}
      {menu && (
        <nav
          aria-label="Menü"
          className="absolute inset-x-0 z-30 max-h-[70vh] overflow-auto border-b border-grey-3 bg-night pb-2 bar:hidden"
        >
          {!their && <Counts parts={parts} to={today} className="px-4 py-3" />}
          {/* From 760 px the rail is a column of its own. */}
          <div className="rail:hidden">
            <RailList wide onGo={() => setMenu(false)} />
          </div>
        </nav>
      )}
    </header>
  );
}
