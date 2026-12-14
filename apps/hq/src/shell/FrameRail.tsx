// The left strip (SPEC A4): starters, my jobs, Sabit. 72 px slim, 264 widened by its foot control (StripView.tsx draws it).
// Widening is the foot control only (kept in this browser) and it pushes the page; only the cards grow over it.
// Under 760 px there is no rail column: RailList (teams and pins) is in the bar's menu.

import { Menu as BaseMenu } from "@base-ui/react/menu";
import { isClosedLife } from "@hq/contracts";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import { type ReactNode, useEffect, useState, useSyncExternalStore } from "react";
import { api } from "../api/client.js";
import { brainsQuery, meQuery, teamsQuery } from "../api/queries.js";
import { openSor } from "../ask/sorWindow.js";
import { BUILT } from "../frame/built.js";
import { openJob } from "../places/JobWindow.js";
import { openTeam } from "../team/TeamWindow.js";
import { LAYER } from "../ui/layers.js";
import { MenuRow, popupBox } from "../ui/parts/Menu.js";
import { colourOf } from "../ui/parts/Swatch.js";
import { openIsler } from "./Isler.js";
import { Icon } from "./icons.js";
import { useJobNamer } from "./jobNamer.js";
import { jobTiles, queuedLine, queuedSince, type Tile, useJobs } from "./jobs.js";
import { useHandled, useKeyboard } from "./keyboard.js";
import { usePanel } from "./panel.js";
import { type Pin, type PinKind, usePins } from "./pins.js";
import { type PinView, type PlusOption, StripView } from "./StripView.js";
import { tileView } from "./stripWords.js";
import { TEAMS } from "./teams.js";
import { useWait } from "./wait.js";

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
      {kind === "team" && <b className="num font-medium">E</b>}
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

/** A starter: icon (20) with its word under it (slim) or beside it with its key (wide). The word always shows. */
const starterRow = (wide: boolean) =>
  `flex w-full cursor-pointer items-center -outline-offset-2 transition-colors duration-(--nw-fast) hover:bg-grey-2 active:bg-grey-3 active:transition-none ${
    wide
      ? "h-11 gap-3 px-4 text-left text-name"
      : "h-14 flex-col justify-center gap-1 lbl text-grey-6 hover:text-paper"
  }`;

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
    openSor();
  };
  const into = (verb: string, slug: string) => {
    pendingVerb = { verb, slug };
    void navigate({ to: "/brains/$slug", params: { slug } });
  };
  const starters = [
    { id: "ask", word: "Sor", key: ",", label: "Sor", icon: "ask" as const, run: ask, here: true },
    {
      id: "add",
      word: "Ekle",
      key: "E",
      // The page keeps its own "Ekle" button; this one says where it adds, so the two never share a name.
      label: "Beyne ekle",
      icon: "plus" as const,
      run: () => keyboard.run("add"),
      here: canAdd,
    },
    {
      id: "send-agent",
      word: "İş ver",
      key: "",
      label: "İş ver",
      icon: "go" as const,
      run: () => keyboard.run("send-agent"),
      here: canSend,
    },
  ];
  return (
    <ul data-starters="" className="flex flex-none flex-col">
      {starters.map((s) => {
        const face = (
          <>
            <span aria-hidden="true" className="flex flex-none text-paper">
              <Icon name={s.icon} size={20} />
            </span>
            <span className={wide ? "min-w-0 flex-1 truncate font-medium" : ""}>{s.word}</span>
            {wide && s.key && (
              <kbd className="lbl flex h-5 min-w-5 items-center justify-center border border-grey-3 px-1 text-grey-5">
                {s.key}
              </kbd>
            )}
          </>
        );
        if (s.here)
          return (
            <li key={s.id}>
              <button
                type="button"
                data-starter={s.id}
                {...(s.id === "ask" ? { "data-sor": "" } : {})}
                aria-label={s.label}
                onClick={s.run}
                className={starterRow(wide)}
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
                className={`${starterRow(wide)} data-[popup-open]:bg-grey-2`}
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

/** Two letters of a Brain's name for its square, as the name writes them: "Örnek Lojistik" gives "ÖL". */
export function twoLetters(name: string): string {
  const words = name.trim().split(/\s+/);
  const a = words[0]?.charAt(0) ?? "";
  const b = words.length > 1 ? (words[1]?.charAt(0) ?? "") : (words[0]?.charAt(1) ?? "");
  return a + b;
}

/**
 * The left strip (SPEC A4), connected: 72 px, or 264 when widened by its foot control (kept in this browser).
 * Widening pushes the page; only the cards grow over it. Pins are made, seen and removed here only.
 */
export function FrameRail({ children }: { children?: ReactNode }) {
  const wide = usePinnedRail();
  const jobs = useJobs();
  const me = useQuery(meQuery).data?.person.id;
  const nameOf = useJobNamer(jobs);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { pins, toggle } = usePins();
  const brains = useOpenBrains();
  const teams = useQuery(teamsQuery).data?.teams;
  const [opened, setOpened] = useState<ReadonlySet<string>>(() => new Set());
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const tick = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(tick);
  }, []);

  const { tiles, more } = jobs ? jobTiles(jobs, now, opened, me) : { tiles: [], more: 0 };
  const views = tiles.map((t) => tileView(t, nameOf(t.job), now));
  const count = tiles.length + more;
  // A job opens in its window over the page, as every other thing the strip opens (his word of 14 Dec).
  const goJob = (id: string) => {
    const t = tiles.find((x) => x.job.id === id);
    const from = document.querySelector<HTMLElement>(`[data-job-id="${CSS.escape(id)}"] button`);
    openJob(id, {
      name: t ? nameOf(t.job) : undefined,
      running: t !== undefined && t.state !== "done",
      from,
    });
  };

  const pinViews: PinView[] = pins
    .filter((p) => p.kind === "brain" || p.kind === "team")
    .map((p) => {
      if (p.kind === "team") {
        const now = teams?.find((t) => t.key === p.id);
        const tr = (n: number) => n.toLocaleString("tr-TR");
        return {
          key: `team:${p.id}`,
          name: p.name,
          two: "",
          team: true,
          colour: null,
          sub: now
            ? teamParts(now.working, now.waiting_for_person, now.running, now.queued).join(" · ") ||
              "Boşta"
            : "",
          figs: now
            ? [
                { n: tr(now.running ?? now.working), label: "Çalışıyor", tone: "" as const },
                { n: tr(now.queued ?? 0), label: "Sırada", tone: "" as const },
                {
                  n: tr(now.waiting_for_person),
                  label: "Bekliyor",
                  tone: now.waiting_for_person > 0 ? ("y" as const) : ("" as const),
                },
              ]
            : [],
        };
      }
      const b = brains.find((x) => x.slug === p.id);
      return {
        key: `brain:${p.id}`,
        name: p.name,
        two: twoLetters(p.name),
        team: false,
        colour: colourOf(p.id),
        sub: b ? `${b.claims.toLocaleString("tr-TR")} bilgi` : "",
        figs: b
          ? [
              { n: b.claims.toLocaleString("tr-TR"), label: "Bilgi", tone: "" as const },
              {
                n: (b.waiting ?? 0).toLocaleString("tr-TR"),
                label: "Bekleyen",
                tone: (b.waiting ?? 0) > 0 ? ("y" as const) : ("" as const),
              },
              { n: b.gaps.toLocaleString("tr-TR"), label: "Boşluk", tone: "" as const },
            ]
          : [],
      };
    });
  const pinOf = (key: string): Pin => {
    const [kind, id] = [key.slice(0, key.indexOf(":")), key.slice(key.indexOf(":") + 1)];
    return kind === "team"
      ? { kind: "team", id, name: TEAMS.find((t) => t.key === id)?.name ?? id, to: "/teams" }
      : {
          kind: "brain",
          id,
          name: brains.find((b) => b.slug === id)?.name ?? id,
          to: `/brains/${id}`,
        };
  };
  const plus: PlusOption[] = [
    ...brains.map((b) => ({
      key: `brain:${b.slug}`,
      label: b.name,
      sub: "Beyin",
      pinned: pins.some((p) => p.kind === "brain" && p.id === b.slug),
    })),
    ...TEAMS.map((t) => ({
      key: `team:${t.key}`,
      label: t.name,
      sub: "Ekip",
      pinned: pins.some((p) => p.kind === "team" && p.id === t.key),
    })),
  ];

  return (
    <section
      aria-label="Hızlı erişim"
      data-rail={wide ? "wide" : "slim"}
      data-pinned={wide ? "" : undefined}
      className={`relative z-20 hidden flex-none transition-[width] duration-(--nw-panel) ease-(--nw-ease) motion-reduce:transition-none rail:block ${wide ? "w-[264px]" : "w-[72px]"}`}
    >
      <div
        className={`absolute inset-y-0 left-0 flex flex-col overflow-hidden border-r border-grey-2 bg-night transition-[width] duration-(--nw-panel) ease-(--nw-ease) motion-reduce:transition-none ${wide ? "w-[264px]" : "w-[72px]"}`}
      >
        <StripView
          wide={wide}
          onWiden={() => writePinned(!wide)}
          starters={<Starters wide={wide} />}
          tiles={views}
          count={count}
          more={more}
          onIsler={() => openIsler()}
          onTile={(id) => {
            const t = tiles.find((x) => x.job.id === id);
            if (t?.state === "done") setOpened((was) => new Set(was).add(id));
            goJob(id);
          }}
          onTeam={(team) => openTeam(team.slug, team.key)}
          onTileAct={(id, act) => {
            const job = jobs?.find((j) => j.id === id);
            if (act === "retry") {
              void api
                .retryJob(id)
                .then(() => queryClient.invalidateQueries({ queryKey: ["jobs"] }));
            } else if (act === "remove") setOpened((was) => new Set(was).add(id));
            else if (act === "map" && job?.brain)
              void navigate({ to: "/brains/$slug", params: { slug: job.brain.slug } });
            else {
              if (act === "result") setOpened((was) => new Set(was).add(id));
              goJob(id);
            }
          }}
          pins={pinViews}
          onPin={(key) => {
            const p = pinOf(key);
            void navigate({ to: p.to });
          }}
          onUnpin={(key) => toggle(pinOf(key))}
          plus={plus}
          onTogglePin={(key) => toggle(pinOf(key))}
        />
        {children}
      </div>
    </section>
  );
}
