// The rail (left): the person's own quick reach, the same inside every Brain. Slim at 48 px: the
// teams by their two-letter mark, then the person's pins by a mark shape for each kind. When the
// pointer rests on it (200 ms) it opens to 220 px with each name, what the team is doing now and
// what waits. Open, it pushes the page (the design thread: nothing may sit half hidden under it), and
// it leaves 300 ms after the pointer does. Sabit (the pin icon) keeps it at 220 px; the choice is kept in
// this browser. On top: the starters (Sor, Ekle, İş ver) and my jobs (shell/jobs.ts).
// Keyboard (focus by keyboard inside opens it and keeps it open; a press that left focus behind does not) and touch (the chevron) reach it too. Under 760 px there is no
// rail column: the same list is in the menu of the bar (RailList is used there as well).

import { Menu as BaseMenu } from "@base-ui/react/menu";
import { isClosedLife } from "@hq/contracts";
import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import { type ReactNode, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { brainsQuery, meQuery, teamsQuery } from "../api/queries.js";
import { BUILT } from "../frame/built.js";
import { LAYER } from "../ui/layers.js";
import { MenuRow, popupBox } from "../ui/parts/Menu.js";
import { Icon } from "./icons.js";
import { useJobNamer } from "./jobNamer.js";
import { jobTiles, queuedLine, queuedSince, type Tile, useJobs } from "./jobs.js";
import { useHandled, useKeyboard } from "./keyboard.js";
import { usePanel } from "./panel.js";
import { type Pin, type PinKind, usePins } from "./pins.js";
import { TEAMS } from "./teams.js";
import { useWait } from "./wait.js";

/** Pointer rest before it opens, and leave before it closes (ms). */
export const REST_MS = 200;
export const LEAVE_MS = 300;
const STORE = "hq.rail";

// Sabit is read by the rail and by the frame (which gives the page its room), so it is one store.
// The browser's storage is the truth; the variable holds it only where storage is refused.
let fallback = false;
const watchers = new Set<() => void>();
function readPinned(): boolean {
  try {
    return localStorage.getItem(STORE) === "pin";
  } catch {
    return fallback;
  }
}
function writePinned(pinned: boolean) {
  fallback = pinned;
  try {
    localStorage.setItem(STORE, pinned ? "pin" : "slim");
  } catch {
    // No storage: the choice lasts until the page closes.
  }
  for (const watcher of watchers) watcher();
}
/** True while the rail is kept open (Sabit). Kept in this browser. */
export function usePinnedRail(): boolean {
  return useSyncExternalStore(
    (watcher) => {
      watchers.add(watcher);
      return () => void watchers.delete(watcher);
    },
    readPinned,
    () => false,
  );
}

/**
 * What a team holds now, in words: "1 bekliyor · 2 çalışıyor · 34 sırada", or "34 açık iş" when the counts are
 * not given. The part that needs the person comes first: the line is cut at its end, never at its start.
 */
export function teamParts(
  working: number,
  waits: number,
  running?: number,
  queued?: number,
): string[] {
  const tr = (n: number) => n.toLocaleString("tr-TR");
  const wait = waits > 0 ? `${tr(waits)} bekliyor` : "";
  const split = running !== undefined && queued !== undefined;
  return (
    split
      ? [
          wait,
          running > 0 ? `${tr(running)} çalışıyor` : "",
          queued > 0 ? `${tr(queued)} sırada` : "",
        ]
      : [wait, working > 0 ? `${tr(working)} açık iş` : ""]
  ).filter(Boolean);
}

/** What a team holds, said in words for a screen reader: "Araştırma, 2 çalışıyor, 34 sırada, 1 bekliyor". */
export function teamLabel(
  name: string,
  working: number | null,
  waits: number | null,
  running?: number,
  queued?: number,
): string {
  if (working === null || waits === null) return name;
  const parts = teamParts(working, waits, running, queued);
  return parts.length === 0 ? `${name}, boşta` : [name, ...parts].join(", ");
}

const box = "relative grid size-8 flex-none place-items-center border border-grey-3 text-grey-6";

/** One shape for each kind of pin: a Brain, a task, a saved question. */
export function PinMark({ kind }: { kind: PinKind }) {
  return (
    <span aria-hidden="true" data-kind={kind} className={box}>
      {kind === "brain" && <i className="block size-2.5 border border-grey-6" />}
      {kind === "task" && <i className="block h-0.5 w-3.5 bg-grey-6" />}
      {kind === "question" && <b className="num font-medium">?</b>}
    </span>
  );
}

/** The teams and the pins as a list, slim or wide. `onGo` lets a menu close after a link. */
export function RailList({ wide, onGo }: { wide: boolean; onGo?: () => void }) {
  // What each team holds now. Until the teams route answers, the numbers are left out.
  const held = useQuery(teamsQuery).data?.teams;
  const { pins } = usePins();
  // The yellow corner: a team that needs the person or has work alive now; open tasks alone do not light it.
  const { running } = useWait();
  const navigate = useNavigate();
  const shown = BUILT.railTeams ? TEAMS : [];
  const item =
    "flex h-10 items-center gap-3 px-2 -outline-offset-2 hover:bg-grey-2 aria-[current=page]:bg-grey-2";
  return (
    <ul className="flex min-h-0 flex-col py-1">
      {shown.map((team) => {
        const now = held?.find((t) => t.key === team.key);
        const working = now?.working ?? 0;
        const waits = now?.waiting_for_person ?? 0;
        // Yellow: the team needs the person, or one of its own tasks is held by a runner now. Never for
        // "sırada" alone. Without the split counts, the frame's own "a worker wrote a step just now" decides.
        const lit =
          now?.running !== undefined && now.queued !== undefined
            ? waits > 0 || now.running > 0
            : working > 0 && running;
        return (
          <li key={team.key}>
            {/* No page shows one team yet, so no team is "the one being shown": a plain link, never aria-current. */}
            <a
              href="/teams"
              aria-label={teamLabel(
                team.name,
                now ? working : null,
                now ? waits : null,
                now?.running,
                now?.queued,
              )}
              onClick={(event) => {
                if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
                event.preventDefault();
                onGo?.();
                void navigate({ to: "/teams" });
              }}
              className={item}
            >
              <span aria-hidden="true" data-team={team.mark} className={`${box} num font-medium`}>
                {team.mark}
                {lit && (
                  <i
                    data-working=""
                    className="absolute -top-px -right-px block size-[7px] bg-yellow"
                  />
                )}
                {waits > 0 && !wide && (
                  <b className="num absolute -right-px -bottom-px min-w-3 bg-paper px-[3px] text-lbl leading-3 font-medium text-night">
                    {waits}
                  </b>
                )}
              </span>
              <span className={`min-w-0 flex-1 ${wide ? "" : "sr-only"}`}>
                <span className="block truncate font-medium">{team.name}</span>
                {now && (
                  <span className="block truncate text-num text-grey-5">
                    {teamParts(working, waits, now.running, now.queued).join(" · ") || "Boşta"}
                  </span>
                )}
              </span>
            </a>
          </li>
        );
      })}
      {shown.length === 0 && pins.length === 0 && wide && (
        <li className="px-2 py-3 text-grey-5">Sabitlenmiş bir şey yok.</li>
      )}
      {shown.length > 0 && pins.length > 0 && (
        <li role="presentation" className="my-1 border-t border-grey-2" aria-hidden="true" />
      )}
      {pins.map((pin: Pin) => (
        <li key={`${pin.kind}:${pin.id}`}>
          <Link to={pin.to} aria-label={pin.name} onClick={onGo} className={item}>
            <PinMark kind={pin.kind} />
            <span className={`min-w-0 flex-1 truncate font-medium ${wide ? "" : "sr-only"}`}>
              {pin.name}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

const row =
  "flex h-10 w-full cursor-pointer items-center gap-3 px-2 text-left -outline-offset-2 hover:bg-grey-2";

/**
 * A verb picked at the HQ level, and the Brain it was picked for, waiting for that Brain's page to give
 * the verb its handler. Starters runs it then; leaving that Brain first forgets it, so it never fires
 * later on another page.
 */
let pendingVerb: { verb: string; slug: string } | null = null;

/** The Brains a starter at the HQ level can go into: those not closed, in the list's order. */
function useOpenBrains() {
  const brains = useQuery(brainsQuery).data?.brains ?? [];
  return brains.filter((b) => !isClosedLife(b.life));
}

/**
 * The three starters at the top: Sor, Ekle, İş ver. Sor is everywhere, as its key (",") is. Where the
 * screen on show can do Ekle or İş ver (it gave their verb a handler), a press does it. At the HQ
 * level, where no Brain is open, the press opens the list of Brains: a pick goes into that Brain and
 * opens its Ekle or İş ver there. So a press never lands on nothing.
 */
export function Starters({ wide }: { wide: boolean }) {
  const panel = usePanel();
  const keyboard = useKeyboard();
  const navigate = useNavigate();
  const canAdd = useHandled("add");
  const canSend = useHandled("send-agent");
  const brains = useOpenBrains();
  const here = useRouterState({
    select: (state) => /^\/brains\/([^/]+)/.exec(state.location.pathname)?.[1] ?? null,
  });
  useEffect(() => {
    const pending = pendingVerb;
    if (pending === null) return;
    if (here !== null && decodeURIComponent(here) !== pending.slug) {
      pendingVerb = null;
      return;
    }
    const { verb } = pending;
    if ((verb === "add" && canAdd) || (verb === "send-agent" && canSend)) {
      pendingVerb = null;
      keyboard.run(verb);
    }
  }, [canAdd, canSend, keyboard, here]);
  const ask = () => {
    if (panel.state.open && panel.state.current?.kind === "conversation") {
      document.querySelector<HTMLElement>("[data-ask-field]")?.focus();
    } else panel.open("conversation", { text: "" });
  };
  const into = (verb: string, slug: string) => {
    pendingVerb = { verb, slug };
    void navigate({ to: "/brains/$slug", params: { slug } });
  };
  const starters = [
    { id: "ask", word: "Sor", label: "Sor", icon: "ask" as const, run: ask, here: true },
    {
      id: "add",
      word: "Ekle",
      // The page keeps its own "Ekle" button; this one says where it adds, so the two never share a name.
      label: "Beyne ekle",
      icon: "plus" as const,
      run: () => keyboard.run("add"),
      here: canAdd,
    },
    {
      id: "send-agent",
      word: "İş ver",
      label: "İş ver",
      icon: "go" as const,
      run: () => keyboard.run("send-agent"),
      here: canSend,
    },
  ];
  return (
    <ul data-starters="" className="flex flex-none flex-col border-b border-grey-2 py-1">
      {starters.map((s) => {
        const face = (
          <>
            <span aria-hidden="true" className={`${box} text-paper`}>
              <Icon name={s.icon} />
            </span>
            <span className={`min-w-0 flex-1 truncate font-medium ${wide ? "" : "sr-only"}`}>
              {s.word}
            </span>
          </>
        );
        if (s.here)
          return (
            <li key={s.id}>
              <button
                type="button"
                data-starter={s.id}
                aria-label={s.label}
                title={wide ? undefined : s.word}
                onClick={s.run}
                className={row}
              >
                {face}
              </button>
            </li>
          );
        // At the HQ level: which Brain first. With no Brain open to go into, nothing is drawn.
        if (brains.length === 0) return null;
        return (
          <li key={s.id}>
            <BaseMenu.Root>
              <BaseMenu.Trigger
                data-starter={s.id}
                aria-label={s.label}
                title={wide ? undefined : s.word}
                className={`${row} data-[popup-open]:bg-grey-2`}
              >
                {face}
              </BaseMenu.Trigger>
              <BaseMenu.Portal>
                <BaseMenu.Positioner
                  side="right"
                  sideOffset={4}
                  align="start"
                  className={LAYER.menu}
                >
                  <BaseMenu.Popup className={popupBox}>
                    <p className="lbl flex h-6 items-center px-3 text-grey-5">
                      {s.id === "add" ? "Hangi Beyne eklensin?" : "Hangi Beyinde iş verilsin?"}
                    </p>
                    <div className="max-h-[288px] overflow-y-auto">
                      {/* İş ver lives on a company Brain's page; Ekle on any open one. */}
                      {brains
                        .filter((b) => s.id === "add" || b.kind === "company")
                        .map((b) => (
                          <BaseMenu.Item
                            key={b.slug}
                            onClick={() => into(s.id, b.slug)}
                            render={<MenuRow>{b.name}</MenuRow>}
                          />
                        ))}
                    </div>
                  </BaseMenu.Popup>
                </BaseMenu.Positioner>
              </BaseMenu.Portal>
            </BaseMenu.Root>
          </li>
        );
      })}
    </ul>
  );
}

/** The slim square of a running or finished job shows its kind; stuck and waiting show their state. */
const KIND_ICON: Record<Tile["job"]["kind"], Parameters<typeof Icon>[0]["name"]> = {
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

/** What a job tile says under its name: stuck minutes first, then who it waits for, then progress. */
export function tileLine(tile: Tile, now: number = Date.now()): string {
  if (tile.state === "stuck") return `Takıldı · ${tile.minutes ?? 0} dk`;
  if (tile.state === "person") return "Sizi bekliyor";
  if (tile.state === "done")
    return tile.job.state === "done"
      ? "Bitti"
      : tile.job.state === "failed"
        ? "Hata verdi"
        : "Durdu";
  if (tile.job.state === "queued") return queuedLine(queuedSince(tile.job), now);
  const at = tile.job.at;
  return at && at.total > 0 ? `Çalışıyor · ${at.done}/${at.total}` : "Çalışıyor";
}

/**
 * My jobs, under the starters: at most five tiles, then "+N" to Geçmiş. A finished tile leaves once
 * opened (kept in this tab) or after a day. A stuck job keeps its sign with the risk mark; its minutes
 * are in its words (and the slim rail's hover word), in the risk colour.
 */
export function MyJobs({ wide }: { wide: boolean }) {
  const jobs = useJobs();
  const me = useQuery(meQuery).data?.person.id;
  // Inside a Brain a tile names what differs (a round's depth), not the Brain (jobNamer.ts).
  const nameOf = useJobNamer(jobs);
  const [opened, setOpened] = useState<ReadonlySet<string>>(() => new Set());
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const tick = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(tick);
  }, []);
  if (!jobs) return null;
  const { tiles, more } = jobTiles(jobs, now, opened, me);
  if (tiles.length === 0) return null;
  return (
    <ul
      aria-label="İşlerim"
      data-jobs=""
      className="flex flex-none flex-col border-b border-grey-2 py-1"
    >
      {tiles.map((tile) => {
        const line = tileLine(tile, now);
        const name = nameOf(tile.job);
        return (
          <li
            key={tile.job.id}
            data-job={tile.state}
            data-kind={tile.job.kind}
            data-job-id={tile.job.id}
          >
            <Link
              to="/jobs/$id"
              params={{ id: tile.job.id }}
              aria-label={`${name}: ${line}`}
              title={wide ? undefined : `${name} · ${line}`}
              onClick={() =>
                tile.state === "done" && setOpened((was) => new Set(was).add(tile.job.id))
              }
              className={row}
            >
              <span aria-hidden="true" className={box}>
                {tile.state === "person" ? (
                  <i className="block size-2.5 bg-yellow" />
                ) : (
                  <span className={tile.state === "done" ? "text-grey-4" : "text-grey-6"}>
                    <Icon name={KIND_ICON[tile.job.kind]} />
                  </span>
                )}
                {/* A stuck job keeps its sign and gets the risk mark; its minutes are in the words. */}
                {tile.state === "stuck" && (
                  <i data-risk="" className="absolute top-0.5 right-0.5 block size-1.5 bg-risk" />
                )}
              </span>
              <span className={`min-w-0 flex-1 ${wide ? "" : "sr-only"}`}>
                <span className="block truncate font-medium">{name}</span>
                <span
                  className={`block truncate text-num ${tile.state === "stuck" ? "text-risk" : "text-grey-5"}`}
                >
                  {line}
                </span>
              </span>
            </Link>
          </li>
        );
      })}
      {more > 0 && (
        <li>
          <Link to="/live" aria-label={`${more} iş daha`} className={row}>
            <span aria-hidden="true" className={`${box} num text-lbl`}>
              +{more}
            </span>
            <span className={`min-w-0 flex-1 truncate text-grey-5 ${wide ? "" : "sr-only"}`}>
              {more} iş daha
            </span>
          </Link>
        </li>
      )}
    </ul>
  );
}

/**
 * Whether the last thing the person did was press a key (not a pointer). :focus-visible says it in a
 * browser, but a press that left its focus on a link is the case to tell apart, so the last input is
 * followed here, on the document.
 */
function useKeyboardLast() {
  const keyed = useRef(false);
  useEffect(() => {
    const key = () => {
      keyed.current = true;
    };
    const pointer = () => {
      keyed.current = false;
    };
    document.addEventListener("keydown", key, true);
    document.addEventListener("pointerdown", pointer, true);
    return () => {
      document.removeEventListener("keydown", key, true);
      document.removeEventListener("pointerdown", pointer, true);
    };
  }, []);
  return keyed;
}

export function FrameRail({ children }: { children?: ReactNode }) {
  const pinned = usePinnedRail();
  const [peek, setPeek] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const root = useRef<HTMLElement>(null);
  // A press gives focus too. Only focus that comes by the keyboard opens the rail by itself.
  const pressed = useRef(false);
  const keyed = useKeyboardLast();
  const wide = pinned || peek;

  const later = (on: boolean, ms: number) => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setPeek(on), ms);
  };
  useEffect(() => () => clearTimeout(timer.current), []);

  // A peek that was opened by a tap or a key lets go on a press outside, and on Esc.
  useEffect(() => {
    if (!peek) return;
    const away = (event: Event) => {
      if (!root.current?.contains(event.target as Node)) setPeek(false);
    };
    const esc = (event: KeyboardEvent) => event.key === "Escape" && setPeek(false);
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", esc);
    };
  }, [peek]);

  return (
    <section
      ref={root}
      aria-label="Hızlı erişim"
      data-rail={wide ? "wide" : "slim"}
      data-pinned={pinned ? "" : undefined}
      onPointerEnter={(e) => e.pointerType !== "touch" && later(true, REST_MS)}
      onPointerLeave={(e) => {
        if (e.pointerType === "touch") return;
        // Keyboard focus inside keeps it open: that person is still there. A press that left its
        // focus behind does not.
        if (keyed.current && root.current?.contains(document.activeElement)) {
          clearTimeout(timer.current);
        } else later(false, LEAVE_MS);
      }}
      onPointerDown={() => {
        pressed.current = true;
        setTimeout(() => {
          pressed.current = false;
        }, 0);
      }}
      onFocus={() => {
        if (pressed.current) return;
        clearTimeout(timer.current);
        setPeek(true);
      }}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) later(false, LEAVE_MS);
      }}
      className={`relative z-20 hidden flex-none transition-[width] duration-(--nw-panel) ease-(--nw-ease) motion-reduce:transition-none rail:block ${wide ? "w-[220px]" : "w-12"}`}
    >
      {/* The panel is as wide as the rail's state; a peek is wider than its place and lies over the page. */}
      <div
        className={`absolute inset-y-0 left-0 flex flex-col overflow-hidden border-r border-grey-2 bg-night transition-[width] duration-(--nw-panel) ease-(--nw-ease) motion-reduce:transition-none ${wide ? "w-[220px]" : "w-12"}`}
      >
        <Starters wide={wide} />
        <MyJobs wide={wide} />
        <nav
          aria-label={BUILT.railTeams ? "Ekipler ve sabitler" : "Sabitler"}
          className="min-h-0 flex-1 overflow-y-auto"
        >
          <RailList wide={wide} />
        </nav>
        {children}
        <div className="flex h-10 flex-none items-center justify-between border-t border-grey-2 px-1">
          <button
            type="button"
            aria-label={wide ? "Daralt" : "Genişlet"}
            title={wide ? "Daralt" : "Genişlet"}
            aria-expanded={wide}
            onClick={() => {
              clearTimeout(timer.current);
              if (pinned) {
                writePinned(false);
                setPeek(false);
              } else setPeek(!peek);
            }}
            className="grid size-8 cursor-pointer place-items-center text-grey-5 hover:bg-grey-2 hover:text-paper"
          >
            <Icon name="chevron" className={wide ? "rotate-180" : ""} />
          </button>
          {wide && (
            <button
              type="button"
              aria-label={pinned ? "Sabit" : "Sabitle"}
              title={pinned ? "Açık kalıyor" : "Açık tut"}
              aria-pressed={pinned}
              onClick={() => writePinned(!pinned)}
              className="grid size-8 cursor-pointer place-items-center text-grey-5 hover:bg-grey-2 hover:text-paper aria-pressed:text-paper"
            >
              <Icon name="pin" filled={pinned} />
            </button>
          )}
        </div>
      </div>
    </section>
  );
}
