// The bottom strip of every page (screen book, sitting 1, A6 with part E): 32 high, three zones, one purpose each.
// Each zone starts with its label (capitals, grey-5), is one button with one hover ground, and opens one thing; 24 px
// between zones (12 each side), a 1 px grey-2 line between them.
//   İŞLER          "● 2 sürüyor · 14 sırada · en eski 2 dk", "⚠ 1 takıldı" in risk when something is stuck, then the
//                  live sentence of the newest running job, cut with "…". The counts are jobs (GET /api/queues `jobs`,
//                  S1.6), the stuck count is CA2's; inside a Brain all of it is that Brain's (?brain=). Quiet:
//                  "Sessiz · süren iş yok". A press opens the deck (Deck.tsx: Şimdi, Sırada, Sorunlar) as it did before:
//                  the seam where İşler (A5, a later task) comes in.
//   EKİPLER        the teams of the view by name (teams.ts): at the HQ ours, inside a Brain that Brain's (CA1). A working
//                  team has the live blink, one waiting for a person a yellow square, a paused one is grey-5. Six, then
//                  "+N ekip". A press grows the team list upward, 400 wide: each row its name, what it does, its state
//                  and "Aç" (the team's page today; the team window, B5, is a later task), and the foot
//                  "Bu ekiplere iş ver →" (İş ver, where the page on show can start one).
//   BU BEYİN       (at the HQ BÜTÜN BEYİNLER) "228 bilgi · 33 dosya · 3 çelişki" (the clash number yellow), a divider,
//                  "Bugün 2,40 $" (our seats, the house only: the one figure of today a read gives), and "?" for the key
//                  map. A press grows the numbers upward as a small table.
// No "Bakım" line: upkeep is after v1. Lists grow in 180, Esc lets go, a press outside closes them, counts change in
// place. A number no read gives is left out, never made up. Under 760 px the deck is a sheet from the bar to the strip.
// The feed asks only while the tab is in view (liveFeed.tsx).

import { isClosedLife } from "@hq/contracts";
import { useQuery } from "@tanstack/react-query";
import { Link, useLocation } from "@tanstack/react-router";
import { type ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  brainQueuesQuery,
  brainsQuery,
  brainTeamsQuery,
  meQuery,
  monthQuery,
  queueQuery,
  queuesQuery,
  teamsQuery,
} from "../api/queries.js";
import { BUILT } from "../frame/built.js";
import { scopeSlug } from "../frame/scope.js";
import { useView } from "../frame/View.js";
import { LAYER } from "../ui/layers.js";
import { dollars, MONEY_ROLES } from "../ui/money.js";
import { Button } from "../ui/parts/Button.js";
import { type Colour, colourOf, LINE_BG } from "../ui/parts/Swatch.js";
import { press } from "../ui/parts/state.js";
import { workerWord } from "../ui/words.js";
import { age } from "../waiting/words.js";
import { Deck, type DeckTab, hour, RUNNING_MS, workingNow } from "./Deck.js";
import { Icon } from "./icons.js";
import { useJobNamer } from "./jobNamer.js";
import { useJobs } from "./jobs.js";
import { useHandled, useKeyboard } from "./keyboard.js";
import { type LiveStep, useLiveState } from "./liveFeed.js";
import { glide } from "./room.js";
import { stuckJobs } from "./Stuck.js";
import { stepLine } from "./stepLine.js";
import { STRIP_TEAMS, type StripTeam, stripTeams, TEAM_WORKERS } from "./teams.js";
import { useWait } from "./wait.js";
import { waitingWords } from "./waitWords.js";
import { useZone } from "./zone.js";

export { hour, RUNNING_MS };

const f = (n: number) => n.toLocaleString("tr-TR");
const DECK_ID = "alt-serit-liste";
const LIST_ID = "alt-serit-acilan";

/** What the İŞLER zone says: jobs (S1.6), the oldest wait already in words ("2 dk"), and the stuck count (CA2). */
export type StripJobs = { running: number; waiting: number; oldest: string | null; stuck: number };
/** Where the strip stands: the HQ, or one Brain (its colour square, paper for our own). */
export type StripPlace = { kind: "hq" } | { kind: "brain"; name: string; colour: Colour | "own" };
/** This place's numbers; a number whose read has not answered is left out. `todayUsd` only for our seats, at the HQ. */
export type StripNumbers = {
  claims?: number;
  files?: number;
  clashes?: number;
  todayUsd?: number;
};
/** A Brain's row in the HQ's numbers table. */
export type StripBrain = {
  slug: string;
  name: string;
  colour: Colour | "own";
  claims: number;
  files?: number;
};
/** The list a zone grows upward. */
export type StripList = "teams" | "nums";

const zone =
  "flex h-8 min-w-0 cursor-pointer items-center gap-3 px-3 whitespace-nowrap text-grey-6 -outline-offset-2 transition-colors duration-(--nw-fast) ease-(--nw-ease) hover:bg-grey-2 prs:bg-grey-3 prs:transition-none aria-expanded:bg-grey-2";
// The labels are typed in sentence case: the app never types a label in capitals (look.test.ts, SW5), where the
// preview draws them in capitals.
const label = "flex-none text-num font-medium text-grey-5";
/** Yellow, named once: alive or needs you (the live and waiting squares, the open clashes). */
const YELLOW = { bg: "bg-yellow", text: "text-yellow" } as const;
const grows = `absolute bottom-full ${LAYER.strip} w-[400px] max-w-[calc(100vw-16px)] border border-b-0 border-grey-3 bg-grey-1 text-name [clip-path:inset(0)] transition-[clip-path] duration-(--nw-fast) ease-(--nw-ease) starting:[clip-path:inset(100%_0_0_0)] motion-reduce:transition-none`;

/** A square of 8: alive (yellow, blinking), needs a person (yellow), quiet (a grey edge). */
function Mark({ kind }: { kind: "live" | "needs" | "quiet" }) {
  return (
    <i
      aria-hidden="true"
      data-mark={kind}
      className={`block size-2 flex-none ${
        kind === "live"
          ? `live-blink ${YELLOW.bg}`
          : kind === "needs"
            ? YELLOW.bg
            : "border border-grey-5"
      }`}
    />
  );
}

function BrainSquare({ colour }: { colour: Colour | "own" }) {
  return (
    <i
      aria-hidden="true"
      className={`block size-2 flex-none ${colour === "own" ? "bg-paper" : LINE_BG[colour]}`}
    />
  );
}

/** A team's state in one word, as its row in the list says it. */
export const TEAM_WORDS: Record<StripTeam["state"], string> = {
  working: "çalışıyor",
  person: "sizi bekliyor",
  paused: "duraklatıldı",
  idle: "hazır",
};

const teamMark = (state: StripTeam["state"]) =>
  state === "working" ? <Mark kind="live" /> : state === "person" ? <Mark kind="needs" /> : null;

/** The team list, grown upward from EKİPLER. */
function TeamList({
  teams,
  place,
  teamHref,
  onGive,
}: {
  teams: readonly StripTeam[];
  place: StripPlace;
  teamHref?: (key: string) => string | undefined;
  onGive?: () => void;
}) {
  return (
    <section id={LIST_ID} aria-label="Ekipler" data-list="teams" className={`${grows} left-0`}>
      <header className="flex h-12 items-center justify-between gap-3 border-b border-grey-2 px-4">
        <span className={label}>Ekipler</span>
        <PlaceName place={place} />
      </header>
      <ul className="max-h-[448px] overflow-auto">
        {teams.map((team) => {
          const href = teamHref?.(team.key);
          return (
            <li
              key={team.key}
              data-team={team.key}
              className="flex min-h-14 items-center gap-3 border-b border-grey-2 px-4 py-2"
            >
              <span className="flex w-2 flex-none justify-center">{teamMark(team.state)}</span>
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span
                  className={`truncate ${team.state === "paused" ? "text-grey-5" : "font-medium"}`}
                >
                  {team.name}
                </span>
                {team.line && <span className="truncate text-num text-grey-5">{team.line}</span>}
              </span>
              <span
                className={`flex-none text-num ${team.state === "working" ? "text-grey-6" : "text-grey-5"}`}
              >
                {TEAM_WORDS[team.state]}
              </span>
              {href && <Button size="S" label="Aç" href={href} />}
            </li>
          );
        })}
      </ul>
      {onGive && (
        <button
          type="button"
          {...press}
          onClick={onGive}
          className="flex h-12 w-full cursor-pointer items-center gap-3 px-4 font-medium text-paper -outline-offset-2 transition-colors duration-(--nw-fast) hover:bg-grey-2 prs:bg-grey-3 prs:transition-none"
        >
          <span className="flex-1 text-left">Bu ekiplere iş ver</span>
          <Icon name="go" />
        </button>
      )}
    </section>
  );
}

function PlaceName({ place }: { place: StripPlace }) {
  return (
    <span className="flex min-w-0 items-center gap-1.5 text-grey-5">
      {place.kind === "brain" ? (
        <>
          <BrainSquare colour={place.colour} />
          <span className="truncate">{place.name}</span>
        </>
      ) : (
        "şu an"
      )}
    </span>
  );
}

/** The numbers, grown upward as a small table: the three figures, today's money, and at the HQ the Brains. */
function NumberTable({
  place,
  numbers,
  brains,
}: {
  place: StripPlace;
  numbers: StripNumbers;
  brains?: readonly StripBrain[];
}) {
  const figs = [
    ["bilgi", numbers.claims, ""],
    ["dosya", numbers.files, ""],
    ["çelişki", numbers.clashes, numbers.clashes ? YELLOW.text : ""],
  ] as const;
  const shown = figs.filter(([, n]) => n !== undefined);
  const top = brains ? [...brains].sort((a, b) => b.claims - a.claims).slice(0, 4) : [];
  const anyFiles = brains?.some((b) => b.files !== undefined) ?? false;
  const cols = anyFiles ? "grid-cols-[minmax(0,1fr)_64px_48px]" : "grid-cols-[minmax(0,1fr)_64px]";
  const row = `grid h-8 items-center gap-4 px-4 ${cols}`;
  return (
    <section id={LIST_ID} aria-label="Sayılar" data-list="nums" className={`${grows} right-0`}>
      <header className="flex h-12 items-center justify-between gap-3 border-b border-grey-2 px-4">
        <span className={label}>{place.kind === "hq" ? "Bütün beyinler" : "Bu Beyin"}</span>
        <PlaceName place={place} />
      </header>
      {shown.length > 0 && (
        <dl
          className={`grid gap-px border-b border-grey-2 bg-grey-2 ${
            shown.length === 3 ? "grid-cols-3" : shown.length === 2 ? "grid-cols-2" : "grid-cols-1"
          }`}
        >
          {shown.map(([word, n, tone]) => (
            <div key={word} className="flex flex-col-reverse gap-1.5 bg-grey-1 p-4">
              <dt className={label}>{word}</dt>
              <dd className={`text-figure leading-none font-medium ${tone}`}>{f(n ?? 0)}</dd>
            </div>
          ))}
        </dl>
      )}
      {numbers.todayUsd !== undefined && (
        <div className="border-b border-grey-2 py-2 last:border-b-0">
          <p className="flex h-8 items-center px-4">
            <span className={label}>Bugün</span>
          </p>
          <p className="flex h-8 items-center justify-between gap-4 px-4 text-grey-6">
            gider · bizim koltuklar
            <b className="font-medium text-paper">{dollars(numbers.todayUsd)}</b>
          </p>
        </div>
      )}
      {top.length > 0 && brains && (
        <div className="py-2">
          <p className={`${row} ${label}`}>
            <span>Beyin</span>
            <span className="text-right">bilgi</span>
            {anyFiles && <span className="text-right">dosya</span>}
          </p>
          {top.map((b) => (
            <Link
              key={b.slug}
              to="/brains/$slug"
              params={{ slug: b.slug }}
              className={`${row} text-grey-6 -outline-offset-2 transition-colors duration-(--nw-fast) hover:bg-grey-2 prs:bg-grey-3 prs:transition-none`}
            >
              <span className="flex min-w-0 items-center gap-2 text-paper">
                <BrainSquare colour={b.colour} />
                <span className="truncate">{b.name}</span>
              </span>
              <b className="text-right font-medium text-paper">{f(b.claims)}</b>
              {anyFiles && (
                <b className="text-right font-medium text-paper">
                  {b.files === undefined ? "" : f(b.files)}
                </b>
              )}
            </Link>
          ))}
          {brains.length > top.length && (
            <Link
              to="/brains"
              className="flex h-8 items-center justify-between gap-4 px-4 text-grey-5 -outline-offset-2 transition-colors duration-(--nw-fast) hover:bg-grey-2"
            >
              {f(brains.length - top.length)} Beyin daha
              <Icon name="go" />
            </Link>
          )}
        </div>
      )}
    </section>
  );
}

/**
 * The strip as drawn, from what the reads gave: the bench draws it with samples, the frame with the reads
 * (Strip below). Nothing in it asks the service.
 */
export function StripView({
  jobs,
  live,
  teams,
  place,
  teamsOf = place,
  numbers,
  brains,
  list,
  onList,
  deckOpen = false,
  onJobs,
  onKeys,
  teamHref,
  onGive,
}: {
  /** Undefined until GET /api/queues answers: the zone shows its label only. */
  jobs: StripJobs | undefined;
  /** The newest running job's sentence, or a line that says why nothing moves (offline). */
  live?: ReactNode;
  teams: readonly StripTeam[];
  place: StripPlace;
  /** Whose teams the list names in its head: at the HQ our own Brain's (ours), else the place. */
  teamsOf?: StripPlace;
  numbers: StripNumbers;
  /** At the HQ, the Brains for the numbers table. */
  brains?: readonly StripBrain[];
  list: StripList | null;
  onList: (list: StripList | null) => void;
  /** The deck İŞLER opens is open. */
  deckOpen?: boolean;
  onJobs?: () => void;
  /** "?": the key map. Left out where there is none. */
  onKeys?: () => void;
  teamHref?: (key: string) => string | undefined;
  onGive?: () => void;
}) {
  const quiet = jobs !== undefined && jobs.running === 0 && jobs.waiting === 0 && jobs.stuck === 0;
  const shown = teams.slice(0, STRIP_TEAMS);
  const more = teams.length - shown.length;
  const toggle = (which: StripList) => onList(list === which ? null : which);
  const hasNumbers =
    numbers.claims !== undefined || numbers.files !== undefined || numbers.clashes !== undefined;
  const parts: ReactNode[] = [];
  if (numbers.claims !== undefined)
    parts.push(
      <span key="bilgi">
        <b className="font-medium text-paper">{f(numbers.claims)}</b> bilgi
      </span>,
    );
  if (numbers.files !== undefined)
    parts.push(
      <span key="dosya">
        <b className="font-medium text-paper">{f(numbers.files)}</b> dosya
      </span>,
    );
  if (numbers.clashes !== undefined)
    parts.push(
      <span key="celiski">
        <b
          data-clashes=""
          className={`font-medium ${numbers.clashes > 0 ? YELLOW.text : "text-paper"}`}
        >
          {f(numbers.clashes)}
        </b>{" "}
        çelişki
      </span>,
    );
  return (
    <div className="grid h-8 grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center text-num text-grey-6 min-[2200px]:text-name">
      <div className="flex min-w-0">
        <button
          type="button"
          {...press}
          data-zone="jobs"
          aria-expanded={deckOpen}
          aria-controls={DECK_ID}
          onClick={onJobs}
          className={`${zone} max-w-full pl-4`}
        >
          <span className={label}>İşler</span>
          {jobs === undefined ? null : quiet ? (
            <span className="flex flex-none items-center gap-1.5 text-grey-5">
              <Mark kind="quiet" />
              Sessiz · süren iş yok
            </span>
          ) : (
            <>
              <span data-jobs="" className="flex flex-none items-center gap-1.5">
                <Mark kind={jobs.running > 0 ? "live" : "quiet"} />
                {/* Each figure and its words stand apart by the gap, as the preview draws them. */}
                <b className="font-medium text-paper">{f(jobs.running)}</b>
                <span> sürüyor · </span>
                <b className="font-medium text-paper">{f(jobs.waiting)}</b>
                <span>
                  {" "}
                  sırada
                  {jobs.waiting > 0 && jobs.oldest !== null ? ` · en eski ${jobs.oldest}` : ""}
                </span>
              </span>
              {jobs.stuck > 0 && (
                <span data-stuck="" className="flex flex-none items-center gap-1.5 text-risk">
                  <Icon name="warn" size={14} />
                  <b className="font-medium">{f(jobs.stuck)}</b>
                  <span> takıldı</span>
                </span>
              )}
            </>
          )}
          {live !== undefined && live !== null && (
            <span data-live="" className="min-w-0 truncate text-grey-5">
              {live}
            </span>
          )}
        </button>
      </div>
      <div className="relative flex min-w-0">
        {teams.length > 0 && (
          <>
            <button
              type="button"
              {...press}
              data-zone="teams"
              aria-expanded={list === "teams"}
              aria-controls={list === "teams" ? LIST_ID : undefined}
              onClick={() => toggle("teams")}
              className={`${zone} gap-4 border-x border-grey-2`}
            >
              <span className={label}>Ekipler</span>
              {shown.map((team) => (
                <span
                  key={team.key}
                  data-team={team.key}
                  data-state={team.state}
                  className={`flex items-center gap-1.5 ${
                    team.state === "working" || team.state === "person"
                      ? "text-paper"
                      : team.state === "paused"
                        ? "text-grey-5"
                        : "text-grey-6"
                  }`}
                >
                  {teamMark(team.state)}
                  {team.name}
                  {team.state !== "idle" && (
                    <span className="sr-only"> ({TEAM_WORDS[team.state]})</span>
                  )}
                </span>
              ))}
              {more > 0 && <span className="text-grey-5">+{f(more)} ekip</span>}
            </button>
            {list === "teams" && (
              <TeamList teams={teams} place={teamsOf} teamHref={teamHref} onGive={onGive} />
            )}
          </>
        )}
      </div>
      <div className="flex min-w-0 justify-end">
        <div className="relative flex min-w-0">
          {(hasNumbers || numbers.todayUsd !== undefined) && (
            <button
              type="button"
              {...press}
              data-zone="nums"
              aria-expanded={list === "nums"}
              aria-controls={list === "nums" ? LIST_ID : undefined}
              onClick={() => toggle("nums")}
              className={`${zone} border-l border-grey-2`}
            >
              <span className={label}>{place.kind === "hq" ? "Bütün beyinler" : "Bu Beyin"}</span>
              {parts.length > 0 && (
                <span data-numbers="">
                  {parts.map((p, i) => (
                    <span key={(p as { key: string }).key}>
                      {i > 0 && " · "}
                      {p}
                    </span>
                  ))}
                </span>
              )}
              {numbers.todayUsd !== undefined && (
                <>
                  {parts.length > 0 && (
                    <i aria-hidden="true" className="block h-4 w-px flex-none bg-grey-3" />
                  )}
                  <span data-today-spend="">
                    Bugün <b className="font-medium text-paper">{dollars(numbers.todayUsd)}</b>
                  </span>
                </>
              )}
            </button>
          )}
          {list === "nums" && <NumberTable place={place} numbers={numbers} brains={brains} />}
        </div>
        {onKeys && (
          <button
            type="button"
            {...press}
            aria-label="Kısayollar"
            title="Kısayollar  ?"
            onClick={onKeys}
            className="grid h-8 w-8 flex-none cursor-pointer place-items-center border-l border-grey-2 text-grey-6 -outline-offset-2 transition-colors duration-(--nw-fast) hover:bg-grey-2 hover:text-paper prs:bg-grey-3 prs:transition-none"
          >
            <Icon name="help" size={14} />
          </button>
        )}
      </div>
    </div>
  );
}

/**
 * What the strip and the deck show. In a customer's Onlar view they are that customer's own: only the
 * steps of the Brain on screen, never another Brain's names or work.
 */
function useShown(): {
  steps: readonly LiveStep[] | undefined;
  only: string | undefined;
  scope: string | undefined;
  view: "our" | "their";
  ownSlug: string | undefined;
} {
  const { steps } = useLiveState();
  const path = useLocation({ select: (l) => l.pathname });
  const ownSlug = useQuery(meQuery).data?.own_brain?.slug;
  const slug = scopeSlug(path, ownSlug);
  const [view] = useView(slug);
  const only = slug !== null && view === "their" ? slug : undefined;
  return useMemo(
    () => ({
      // Inside a Brain the strip is that Brain's (the design thread's word on W2.1); at the HQ, every Brain's.
      steps: slug === null ? steps : steps?.filter((s) => s.brain_slug === slug),
      only,
      scope: slug ?? undefined,
      view,
      ownSlug,
    }),
    [steps, only, slug, view, ownSlug],
  );
}

/** The left of the strip: the jobs now, what waits and since when, what is stuck. The clock moves once a minute. */
function usePulse(scope: string | undefined) {
  // At the HQ every Brain's; inside a Brain only that Brain's (GET /api/queues?brain=, CA2).
  const all = useQuery({ ...queuesQuery, enabled: scope === undefined }).data;
  const own = useQuery({ ...brainQueuesQuery(scope ?? ""), enabled: scope !== undefined }).data;
  const reply = scope === undefined ? all : own;
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const tick = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(tick);
  }, []);
  const jobs: StripJobs | undefined =
    reply === undefined
      ? undefined
      : {
          // S1.6: the counts are jobs (by root task) from the service, not tasks.
          running: reply.jobs.running,
          waiting: reply.jobs.waiting,
          oldest: reply.jobs.waiting_since ? age(reply.jobs.waiting_since, new Date(now)) : null,
          // CA2: how many open jobs are stuck; a reply without it says nothing is known, drawn as none.
          stuck: reply.stuck ?? 0,
        };
  return { queues: reply?.queues, jobs, stuck: reply?.stuck, now };
}

/**
 * The teams of the view: ours at the HQ and in our own Brain, and in a customer's Brain that Brain's own teams
 * (GET /api/brains/:slug/teams, CA1), never another Brain's.
 */
function useStripTeams(
  steps: readonly LiveStep[] | undefined,
  scope: string | undefined,
  ownSlug: string | undefined,
  only: string | undefined,
): StripTeam[] {
  const atHq = scope === undefined;
  const ours = atHq || (ownSlug !== undefined && scope === ownSlug);
  const teams = useQuery({ ...teamsQuery, enabled: ours && only === undefined }).data?.teams;
  const theirs = useQuery({ ...brainTeamsQuery(scope ?? ""), enabled: !ours }).data?.teams;
  const now = Date.now();
  const working = steps === undefined ? [] : workingNow(steps, now);
  if (!ours) {
    if (!theirs) return [];
    const { shown, rest } = stripTeams(
      // Yellow means alive: a team is working only while a step of its workers runs here now. An open
      // job that waits its turn or is stuck leaves the sign quiet, so it never says more than "N sürüyor".
      theirs.map((t) => ({
        key: t.key,
        name: t.name,
        line: t.line,
        paused: t.paused !== null && t.paused !== undefined,
        working:
          t.open_jobs > 0
            ? working.filter((s) => TEAM_WORKERS[t.key]?.includes(s.worker) ?? false).length
            : 0,
        waiting_for_person: t.waiting ?? 0,
      })),
      working,
      ownSlug,
      false,
    );
    return [...shown, ...rest];
  }
  if (!teams || only !== undefined) return [];
  const { shown, rest } = stripTeams(teams, working, ownSlug, false);
  return [...shown, ...rest];
}

/** The right of the strip: this place's numbers, each from its read; one whose read has not answered is left out. */
function useNumbers(scope: string | undefined): {
  place: StripPlace;
  numbers: StripNumbers;
  brains: StripBrain[] | undefined;
} {
  const brains = useQuery(brainsQuery).data?.brains;
  // The open clashes: the total of Bekleyen's clash items (C7), one line asked for, here or in every Brain.
  const clashes = useQuery(
    queueQuery(
      scope === undefined ? { kind: "clash", limit: 1 } : { brain: scope, kind: "clash", limit: 1 },
    ),
  ).data?.total;
  // Contract list 7, line 3: what today cost, the house's, so at the HQ only, and only for a money role.
  // Asked again each minute so the figure keeps up with the day.
  const role = useQuery(meQuery).data?.person.role;
  const money = role !== undefined && MONEY_ROLES.includes(role);
  const today = useQuery({
    ...monthQuery,
    enabled: scope === undefined && money,
    refetchInterval: 60_000,
  }).data?.today_usd;
  const colour = (b: { id: string; kind: string }): Colour | "own" =>
    b.kind === "own" ? "own" : colourOf(b.id);
  if (scope === undefined) {
    const live = brains?.filter((b) => !isClosedLife(b.life));
    const anyFiles = live?.some((b) => b.files !== undefined) ?? false;
    return {
      place: { kind: "hq" },
      numbers: {
        claims: live?.reduce((sum, b) => sum + b.claims, 0),
        files: anyFiles ? live?.reduce((sum, b) => sum + (b.files ?? 0), 0) : undefined,
        clashes,
        todayUsd: money && typeof today === "number" ? today : undefined,
      },
      brains: live?.map((b) => ({
        slug: b.slug,
        name: b.name,
        colour: colour(b),
        claims: b.claims,
        files: b.files,
      })),
    };
  }
  const card = brains?.find((b) => b.slug === scope);
  return {
    place: card ? { kind: "brain", name: card.name, colour: colour(card) } : { kind: "hq" },
    numbers: { claims: card?.claims, files: card?.files, clashes },
    brains: undefined,
  };
}

export function Strip() {
  const { steps, only, scope, ownSlug } = useShown();
  const pulse = usePulse(scope);
  const teams = useStripTeams(steps, scope, ownSlug, only);
  const { place, numbers, brains } = useNumbers(scope);
  const ownName = useQuery(meQuery).data?.own_brain?.name;
  const jobs = useJobs();
  // One name for one job: inside a Brain the depth, not the Brain's name (jobNamer.ts).
  const nameOf = useJobNamer(jobs);
  const stuck = (jobs === undefined ? [] : stuckJobs(jobs, pulse.now, scope)).map((s) => ({
    ...s,
    name: nameOf(s.job),
  }));
  const [tab, setTab] = useState<DeckTab>("now");
  // İŞLER opens the deck; EKİPLER and the numbers grow their own list. One open at a time.
  const [opened, setOpened] = useState(false);
  const [list, setList] = useState<StripList | null>(null);
  const path = useLocation({ select: (l) => l.pathname });
  // What a press opened closes when the page changes.
  useEffect(() => {
    void path;
    setOpened(false);
    setList(null);
  }, [path]);
  const keyboard = useKeyboard();
  const { pin } = keyboard;
  const [mode] = useZone("deck");
  const pinned = mode === "pin";
  const { failed } = useLiveState();
  // Inside a Brain the reason is that Brain's own; in the all-Brains view it is named once.
  const wait = useWait(only, scope);
  const grown = pinned || opened;

  // Esc lets go of the open list first, then of a deck a press opened. A deck kept Sabit is a choice that stays:
  // Esc never takes it back (keyboard.tsx puts pins before the panel in the Esc order).
  const letGo = list !== null || (opened && !pinned);
  useEffect(
    () =>
      letGo
        ? pin(() => {
            if (list !== null) setList(null);
            else setOpened(false);
          })
        : undefined,
    [letGo, list, pin],
  );

  // A press outside the open list closes it.
  const foot = useRef<HTMLElement>(null);
  useEffect(() => {
    if (list === null) return;
    const away = (event: PointerEvent) => {
      if (!foot.current?.contains(event.target as Node)) setList(null);
    };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [list]);

  // Opened or kept Sabit, the deck takes its room and the page above moves up with it over --nw-panel (room.ts).
  const deck = useRef<HTMLDivElement>(null);
  const spacer = useRef<HTMLDivElement>(null);
  const was = useRef(grown);
  useLayoutEffect(() => {
    const before = was.current;
    was.current = grown;
    if (before === grown || matchMedia?.("(max-width: 759px)").matches) return;
    glide(spacer.current, grown ? "take" : "give", deck.current?.offsetHeight ?? 0, "y");
  }, [grown]);

  // The newest running job's sentence: who works now, on what, and at the HQ for which Brain.
  const newest = steps === undefined ? undefined : workingNow(steps, Date.now())[0];
  const live =
    wait.reason === "offline" ? (
      waitingWords("offline")
    ) : newest ? (
      <span
        key={newest.seq}
        className="transition-opacity duration-(--nw-fast) ease-(--nw-ease) starting:opacity-0"
      >
        {workerWord(newest.worker)} · {stepLine(newest)}
        {scope === undefined && newest.brain_name ? ` · ${newest.brain_name}` : ""}
      </span>
    ) : !wait.running && wait.reason ? (
      // Nothing runs, and the loop said why it waits (a model down, a cap): that, in its words.
      waitingWords(wait.reason)
    ) : undefined;

  const teamHref = (key: string) => {
    const slug = scope ?? ownSlug;
    return BUILT.teams && slug
      ? `/brains/${encodeURIComponent(slug)}/teams/${encodeURIComponent(key)}`
      : undefined;
  };
  // İş ver, where the page on show can start one (it gave the verb a handler).
  const canGive = useHandled("send-agent");

  return (
    <footer ref={foot} className="relative flex flex-none flex-col border-t border-grey-2 bg-night">
      {/* Opened by İŞLER, or kept Sabit, the deck stands in the column above the strip and takes its room
          (8 rows and a line). Under 760 px it is a sheet from the bar to the strip. */}
      <div ref={spacer} aria-hidden="true" data-spacer="" className="flex-none" />
      <div
        ref={deck}
        id={DECK_ID}
        data-grown={grown}
        className={`relative flex flex-col overflow-hidden border-grey-2 bg-night transition-[max-height] duration-(--nw-panel) ease-(--nw-ease) motion-reduce:transition-none max-rail:fixed max-rail:inset-x-0 max-rail:top-(--bar-h) max-rail:bottom-row max-rail:z-20 ${
          grown ? "max-h-[calc(8*var(--spacing-row)+1px)] border-b max-rail:max-h-none" : "max-h-0"
        }`}
      >
        <div inert={!grown} className="flex min-h-0 flex-col">
          <Deck
            steps={steps ?? []}
            failed={failed}
            wait={wait}
            queues={pulse.queues}
            stuck={stuck}
            stuckTotal={pulse.stuck}
            tab={tab}
            onTab={setTab}
          />
        </div>
      </div>
      <StripView
        jobs={pulse.jobs}
        live={live}
        teams={teams}
        place={place}
        teamsOf={
          ownName && scope === undefined ? { kind: "brain", name: ownName, colour: "own" } : place
        }
        numbers={numbers}
        brains={brains}
        list={list}
        onList={(next) => {
          setList(next);
          if (next !== null && !pinned) setOpened(false);
        }}
        deckOpen={grown}
        onJobs={() => {
          setList(null);
          // What is stuck is what needs a hand: the deck opens on Sorunlar then, else on Şimdi.
          const want: DeckTab = (pulse.jobs?.stuck ?? 0) > 0 || stuck.length > 0 ? "stops" : "now";
          if (opened && tab === want) setOpened(false);
          else {
            setTab(want);
            setOpened(true);
          }
        }}
        onKeys={keyboard.openKeyMap}
        teamHref={teamHref}
        onGive={
          canGive
            ? () => {
                setList(null);
                keyboard.run("send-agent");
              }
            : undefined
        }
      />
    </footer>
  );
}
