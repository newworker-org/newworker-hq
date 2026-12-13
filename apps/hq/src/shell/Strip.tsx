// The live strip at the bottom of every page (product/specs/frame.md, "The live strip"; the work area's
// bottom edge, designs/work-area.md parts 2, 9.4 and 11a.2: the system's pulse).
//   left    a square: grey and hard-blinking while something runs, hollow and still when quiet.
//           It is never yellow. It is also the strip's own handle: a click pins the strip open.
//           Then the work: tasks working now, and at the HQ what waits for its turn with the oldest wait
//           (GET /api/queues, per worker; inside a Brain ?brain= gives that Brain's own). A press
//           on one opens its list upward. Then the newest line. Inside a Brain all of it is that Brain's.
//           Then what is stuck (GET /api/queues `stuck`, CA2) in the risk colour; a press opens Sorunlar,
//           which lists my own stuck jobs with "Tekrar dene" (Stuck.tsx). Inside a Brain the wait and the
//           stuck count are that Brain's (?brain=).
//   middle  the teams of the view one is in (teams.ts): at the HQ ours, each with the company it
//           works for; inside our own Brain the same teams by name; in a customer's Brain that Brain's own
//           teams (GET /api/brains/:slug/teams, CA1). Six at most, then "+N ekip", which opens them all.
//   right   this place's numbers: at the HQ the Brains, their bilgi and dosya; inside a Brain its dosya
//           (its bilgi, bağ and boşluk and what waits are in the bar). Open clashes are left out: the only
//           count of them is a page of GET /api/queue, a second queue read on every page.
// New lines pop in (--nw-fast). Pointing grows the strip upward over the page into the deck
// (Deck.tsx: Şimdi, Sırada, Sorunlar; --nw-panel), and never moves the page. A press on a count opens
// the deck and the page moves up with it (the design thread's word on PR 294). Click pins it
// (Sabit: it takes its room, 240 px, and the page shrinks); the choice is kept in this browser. Esc
// lets go. Under 760 px the deck is a sheet from the bar to the strip. The feed asks only while the
// tab is in view (liveFeed.tsx).

import { isClosedLife } from "@hq/contracts";
import { useQuery } from "@tanstack/react-query";
import { useLocation } from "@tanstack/react-router";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  brainQueuesQuery,
  brainsQuery,
  brainTeamsQuery,
  meQuery,
  monthQuery,
  queuesQuery,
  teamsQuery,
} from "../api/queries.js";
import { scopeSlug } from "../frame/scope.js";
import { useView } from "../frame/View.js";
import { dollars, MONEY_ROLES } from "../ui/money.js";
import { workerWord } from "../ui/words.js";
import { age } from "../waiting/words.js";
import {
  Deck,
  type DeckTab,
  hour,
  PROBLEM_WORDS,
  RUNNING_MS,
  TeamMark,
  workingNow,
} from "./Deck.js";
import { useJobNamer } from "./jobNamer.js";
import { useJobs } from "./jobs.js";
import { useKeyboard } from "./keyboard.js";
import { type LiveStep, useLiveState } from "./liveFeed.js";
import { glide } from "./room.js";
import { stuckJobs, stuckNews } from "./Stuck.js";
import { stepLine } from "./stepLine.js";
import { type StripTeam, stripTeams, TEAM_WORKERS, teamLabel } from "./teams.js";
import { isWaitNote, useWait } from "./wait.js";
import { waitingWords } from "./waitWords.js";
import { useZone } from "./zone.js";

export { hour, RUNNING_MS };
/** How long the pointer rests before the strip grows (frame.md C13). */
export const POINT_MS = 400;

/** How long a failure stands in the strip before it is taken as seen (M8 of the walk of 7 Dec 2026). */
export const SEEN_MS = 8000;
const SEEN_KEY = "hq.strip.seen";

function readSeen(): Set<number> {
  try {
    return new Set<number>(JSON.parse(sessionStorage.getItem(SEEN_KEY) ?? "[]") as number[]);
  } catch {
    return new Set();
  }
}

/**
 * A step that failed or was held back is a line nobody can act on from the strip. It is said once, and
 * after SEEN_MS it leaves the strip; it stays in Sorunlar and in Geçmiş. The seen ones are kept for
 * the session, so a reload does not say them again.
 */
function useNewestLine(steps: readonly LiveStep[] | undefined): LiveStep | undefined {
  const [seen, setSeen] = useState<Set<number>>(readSeen);
  const newest = steps?.find(
    (s) => !isWaitNote(s) && !((s.state === "failed" || s.state === "blocked") && seen.has(s.seq)),
  );
  const seq = newest?.seq;
  const bad = newest !== undefined && (newest.state === "failed" || newest.state === "blocked");
  useEffect(() => {
    if (seq === undefined || !bad) return;
    const timer = setTimeout(() => {
      setSeen((last) => {
        const next = new Set(last).add(seq);
        try {
          sessionStorage.setItem(SEEN_KEY, JSON.stringify([...next].slice(-200)));
        } catch {
          // Nothing to keep the seen ones in: they leave this tab's strip anyway.
        }
        return next;
      });
    }, SEEN_MS);
    return () => clearTimeout(timer);
  }, [seq, bad]);
  return newest;
}

/** What the line says: who did what, on what, and for a step that did not go through, why (M8). */
function Line({ step }: { step: LiveStep }) {
  const why = step.reason ? PROBLEM_WORDS[step.reason] : undefined;
  return (
    <>
      <span className="num flex-none text-grey-5">{hour(step.at)}</span>
      <span className="flex-none font-medium">{workerWord(step.worker)}</span>
      <span className="min-w-0 truncate text-grey-6">
        {stepLine(step)}
        {step.state !== "ok" && why !== undefined ? ` (${why})` : ""}
        {step.brain_name ? ` · ${step.brain_name}` : ""}
      </span>
    </>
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

const f = (n: number) => n.toLocaleString("tr-TR");
const DECK_ID = "alt-serit-liste";

/** A count on the strip that opens its list upward: the number, then its words. */
function Pulse({
  n,
  words,
  risk = false,
  open,
  onOpen,
}: {
  n: number;
  words: string;
  risk?: boolean;
  open: boolean;
  onOpen: () => void;
}) {
  return (
    <button
      type="button"
      aria-expanded={open}
      aria-controls={DECK_ID}
      onClick={onOpen}
      className={`flex h-7 flex-none cursor-pointer items-center gap-1.5 px-2 whitespace-nowrap hover:bg-grey-2 aria-expanded:bg-grey-2 ${risk ? "text-risk" : "text-grey-6"}`}
    >
      <b className={`num font-medium ${risk ? "" : "text-paper"}`}>{f(n)}</b>
      {words}
    </button>
  );
}

/** The middle: the teams of the view, six at most, then "+N ekip". */
function Teams({
  shown,
  rest,
  onMore,
  open,
}: {
  shown: readonly StripTeam[];
  rest: readonly StripTeam[];
  onMore: () => void;
  open: boolean;
}) {
  if (shown.length === 0) return null;
  return (
    <ul aria-label="Ekipler" className="flex min-w-0 flex-none items-center gap-4 max-bar:hidden">
      {shown.map((team) => (
        <li key={team.key} className="flex min-w-0 items-center gap-2 whitespace-nowrap">
          <TeamMark team={team} />
          <span className={team.state === "idle" ? "text-grey-5" : "text-grey-6"}>
            {teamLabel(team)}
          </span>
        </li>
      ))}
      {rest.length > 0 && (
        <li>
          <button
            type="button"
            aria-expanded={open}
            aria-controls={DECK_ID}
            onClick={onMore}
            className="flex h-7 cursor-pointer items-center px-2 whitespace-nowrap text-grey-6 hover:bg-grey-2 aria-expanded:bg-grey-2"
          >
            +{rest.length} ekip
          </button>
        </li>
      )}
    </ul>
  );
}

/** The right: this place's numbers, each from its read; a number whose read has not answered is left out. */
function Numbers({ scope }: { scope: string | undefined }) {
  const brains = useQuery(brainsQuery).data?.brains;
  // Contract list 7, line 3: what today cost, the house's, so at the HQ only. The service sends null to a role
  // that may not see money, and then nothing is drawn.
  // Asked only of a money role, and again each minute so the figure keeps up with the day.
  const role = useQuery(meQuery).data?.person.role;
  const money = role !== undefined && MONEY_ROLES.includes(role);
  const today = useQuery({
    ...monthQuery,
    enabled: scope === undefined && money,
    refetchInterval: 60_000,
  }).data?.today_usd;
  const parts: { key: string; n: number | string; word: string }[] = [];
  if (scope === undefined) {
    if (brains) {
      const live = brains.filter((b) => !isClosedLife(b.life));
      parts.push({ key: "beyin", n: live.length, word: "Beyin" });
      parts.push({ key: "bilgi", n: live.reduce((sum, b) => sum + b.claims, 0), word: "bilgi" });
      if (live.some((b) => b.files !== undefined))
        parts.push({
          key: "dosya",
          n: live.reduce((sum, b) => sum + (b.files ?? 0), 0),
          word: "dosya",
        });
    }
  } else {
    const files = brains?.find((b) => b.slug === scope)?.files;
    if (files !== undefined) parts.push({ key: "dosya", n: files, word: "dosya" });
  }
  const spend = scope === undefined && typeof today === "number" ? today : null;
  if (parts.length === 0 && spend === null) return null;
  return (
    <p data-numbers="" className="flex-none whitespace-nowrap text-grey-5 max-desk:hidden">
      {parts.map((p, i) => (
        <span key={p.key}>
          {i > 0 && " · "}
          <b className="num font-medium text-paper">{typeof p.n === "number" ? f(p.n) : p.n}</b>{" "}
          {p.word}
        </span>
      ))}
      {spend !== null && parts.length > 0 && " · "}
      {spend !== null && (
        <span data-today-spend="">
          Bugün <b className="num font-medium text-paper">{dollars(spend)}</b>
        </span>
      )}
    </p>
  );
}

/** The left of the strip: the work now, and at the HQ the wait. The clock moves once a minute. */
function usePulse(scope: string | undefined) {
  // At the HQ every Brain's wait; inside a Brain only that Brain's (GET /api/queues?brain=, CA2).
  const all = useQuery({ ...queuesQuery, enabled: scope === undefined }).data;
  const own = useQuery({ ...brainQueuesQuery(scope ?? ""), enabled: scope !== undefined }).data;
  const reply = scope === undefined ? all : own;
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const tick = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(tick);
  }, []);
  const queues = reply?.queues;
  return {
    queues,
    // S1.6: the two counts are jobs (by root task) from the service, not tasks.
    working: reply?.jobs.running,
    queued:
      reply === undefined ? undefined : { n: reply.jobs.waiting, oldest: reply.jobs.waiting_since },
    /** How many open jobs are stuck, by the rule of "Tekrar dene"; undefined when the read does not say. */
    stuck: reply?.stuck,
    now,
  };
}

/**
 * The teams of the view: ours at the HQ (with their companies), ours by name in our own Brain, and in a
 * customer's Brain that Brain's own teams (GET /api/brains/:slug/teams, CA1), never another Brain's.
 */
function useStripTeams(
  steps: readonly LiveStep[] | undefined,
  scope: string | undefined,
  ownSlug: string | undefined,
  only: string | undefined,
) {
  const atHq = scope === undefined;
  const ours = atHq || (ownSlug !== undefined && scope === ownSlug);
  const teams = useQuery({ ...teamsQuery, enabled: ours && only === undefined }).data?.teams;
  const theirs = useQuery({ ...brainTeamsQuery(scope ?? ""), enabled: !ours }).data?.teams;
  const now = Date.now();
  const working = steps === undefined ? [] : workingNow(steps, now);
  if (!ours) {
    if (!theirs) return { shown: [], rest: [] };
    return stripTeams(
      // Yellow means alive: a team is working only while a step of its workers runs here now. An open
      // job that waits its turn or is stuck leaves the sign grey, so it never says more than "N iş sürüyor".
      theirs.map((t) => ({
        key: t.key,
        name: t.name,
        working:
          t.open_jobs > 0
            ? working.filter((s) => TEAM_WORKERS[t.key]?.includes(s.worker) ?? false).length
            : 0,
        waiting_for_person: 0,
      })),
      working,
      ownSlug,
      false,
    );
  }
  if (!teams || only !== undefined) return { shown: [], rest: [] };
  return stripTeams(teams, working, ownSlug, atHq);
}

export function Strip() {
  const { steps, only, scope, ownSlug } = useShown();
  const pulse = usePulse(scope);
  const teams = useStripTeams(steps, scope, ownSlug, only);
  const jobs = useJobs();
  // One name for one job: inside a Brain the depth, not the Brain's name (jobNamer.ts).
  const nameOf = useJobNamer(jobs);
  const stuck = (jobs === undefined ? [] : stuckJobs(jobs, pulse.now, scope)).map((s) => ({
    ...s,
    name: nameOf(s.job),
  }));
  const [tab, setTab] = useState<DeckTab>("now");
  // A press on a count opens its list upward; a second press on the same count closes it.
  const [opened, setOpened] = useState(false);
  const path = useLocation({ select: (l) => l.pathname });
  // A list opened by a press closes when the page changes.
  useEffect(() => {
    void path;
    setOpened(false);
  }, [path]);
  const { pin } = useKeyboard();
  const [mode, setMode] = useZone("deck");
  const pinned = mode === "pin";
  const setPinned = (on: boolean) => {
    setMode(on ? "pin" : "tuck");
    setOpened(false);
  };
  const [pointed, setPointed] = useState(false);
  const rest = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const { failed } = useLiveState();
  // A wait note is not a line of work, and a failure that was seen has left: the newest line is the newest other step.
  const newest = useNewestLine(steps);
  // Inside a Brain the reason is that Brain's own; in the all-Brains view it is named once.
  const wait = useWait(only, scope);
  const { running, reason } = wait;
  const grown = pinned || pointed || opened;
  // Opened by a press, or kept Sabit, the deck takes its room and the page above moves up with it
  // (the Map's foot: Ask field, area bar, key): nothing is left half hidden. Only a pointer resting on
  // the strip lies over the page for a moment, and leaves it as it was.
  const takes = pinned || opened;
  // My job that stopped moving is news: it takes the line unless a step came after it stopped.
  const firstStuck = stuck[0];
  const stuckLine =
    firstStuck !== undefined &&
    (newest === undefined || Date.parse(newest.at) < pulse.now - firstStuck.minutes * 60_000)
      ? stuckNews(firstStuck.name, firstStuck.minutes)
      : undefined;
  const openTab = (next: DeckTab) => {
    const closing = grown && tab === next;
    setTab(next);
    setOpened(!closing);
    if (closing) {
      clearTimeout(rest.current);
      setPointed(false);
    }
  };

  // Esc lets go of a deck the pointer has grown. A deck kept Sabit is a choice that stays: Esc never
  // takes it back (keyboard.tsx puts pins before the panel in the Esc order).
  const hover = (pointed || opened) && !pinned;
  useEffect(
    () =>
      hover
        ? pin(() => {
            setPointed(false);
            setOpened(false);
          })
        : undefined,
    [hover, pin],
  );

  // Sabit and Gizli change while the deck is grown: the page above takes or gives the room over
  // --nw-panel, not in one frame (room.ts).
  const deck = useRef<HTMLDivElement>(null);
  const spacer = useRef<HTMLDivElement>(null);
  const was = useRef(takes);
  useLayoutEffect(() => {
    const before = was.current;
    was.current = takes;
    if (before === takes || matchMedia?.("(max-width: 759px)").matches) return;
    glide(spacer.current, takes ? "take" : "give", deck.current?.offsetHeight ?? 0, "y");
  }, [takes]);
  useEffect(() => () => clearTimeout(rest.current), []);

  return (
    <footer
      className="relative flex flex-none flex-col border-t border-grey-2 bg-night"
      onPointerEnter={() => {
        clearTimeout(rest.current);
        rest.current = setTimeout(() => setPointed(true), POINT_MS);
      }}
      onPointerLeave={() => {
        clearTimeout(rest.current);
        setPointed(false);
      }}
    >
      {/* Grown, the deck. Pointed at, it lies over the page, upward, and stops at the panel's left
          edge at every width: where the panel lies over the page there is no room left. Sabit, it
          stands in the column above the strip and takes its room (the same height, 8 rows and a
          line). Under 760 px it is a sheet from the bar to the strip. */}
      <div ref={spacer} aria-hidden="true" data-spacer="" className="flex-none" />
      <div
        ref={deck}
        id={DECK_ID}
        data-grown={grown}
        className={`flex flex-col overflow-hidden border-grey-2 bg-night transition-[max-height] duration-(--nw-panel) ease-(--nw-ease) motion-reduce:transition-none max-rail:fixed max-rail:inset-x-0 max-rail:top-(--bar-h) max-rail:bottom-row max-rail:z-20 ${
          takes
            ? "relative"
            : "absolute right-0 bottom-full left-0 z-20 group-data-[panel=open]/frame:right-panel"
        } ${grown ? "max-h-[calc(8*var(--spacing-row)+1px)] border-t max-rail:max-h-none" : "max-h-0"}`}
      >
        <div inert={!grown} className="flex min-h-0 flex-col">
          <Deck
            steps={steps ?? []}
            failed={failed}
            wait={wait}
            queues={pulse.queues}
            teams={teams.rest.length > 0 ? [...teams.shown, ...teams.rest] : undefined}
            stuck={stuck}
            stuckTotal={pulse.stuck}
            tab={tab}
            onTab={setTab}
          />
        </div>
      </div>
      <div
        className={`flex h-row flex-none items-center gap-3 px-gutter ${takes ? "border-t border-grey-2" : ""}`}
      >
        <button
          type="button"
          aria-pressed={pinned}
          aria-label={`Canlı şerit: ${running ? "çalışıyor" : reason ? "sırada" : "sakin"}`}
          onClick={() => setPinned(!pinned)}
          className="-mx-2 flex h-7 flex-none cursor-pointer items-center gap-2 px-2 hover:bg-grey-2"
        >
          <i
            aria-hidden="true"
            className={`block size-square border border-grey-5 ${running ? "live-blink bg-grey-5" : ""}`}
          />
        </button>
        <div className="flex flex-none items-center gap-1 max-desk:hidden">
          {pulse.working !== undefined && (
            <Pulse
              n={pulse.working}
              words="iş sürüyor"
              open={grown && tab === "now"}
              onOpen={() => openTab("now")}
            />
          )}
          {pulse.queued !== undefined && (
            <Pulse
              n={pulse.queued.n}
              words={
                pulse.queued.oldest === null
                  ? "sırada"
                  : `sırada · en eski ${age(pulse.queued.oldest, new Date(pulse.now))}`
              }
              open={grown && tab === "queued"}
              onOpen={() => openTab("queued")}
            />
          )}
          {/* What is stuck, by the service's rule (CA2), in the risk colour; it opens Sorunlar. */}
          {pulse.stuck !== undefined && pulse.stuck > 0 && (
            <Pulse
              n={pulse.stuck}
              words="takıldı"
              risk
              open={grown && tab === "stops"}
              onOpen={() => openTab("stops")}
            />
          )}
        </div>
        <p className="flex min-w-0 flex-1 items-center gap-3" aria-live="off">
          {reason === "offline" ? (
            <span className="text-grey-6">{waitingWords("offline")}</span>
          ) : !running && reason ? (
            <span className="text-grey-6">{waitingWords(reason)}</span>
          ) : stuckLine ? (
            <span key={stuckLine} data-newest="" className="min-w-0 truncate text-risk">
              {stuckLine}
            </span>
          ) : newest ? (
            // A new line pops in: the key is its number, so each one is a new box.
            <span
              key={newest.seq}
              data-newest=""
              className="flex min-w-0 flex-1 items-center gap-3 transition-opacity duration-(--nw-fast) ease-(--nw-ease) starting:opacity-0"
            >
              <Line step={newest} />
            </span>
          ) : (
            <span className="text-grey-5">{steps === undefined ? "" : "Henüz bir satır yok."}</span>
          )}
        </p>
        <Teams
          shown={teams.shown}
          rest={teams.rest}
          open={grown && tab === "teams"}
          onMore={() => openTab("teams")}
        />
        <Numbers scope={scope} />
      </div>
    </footer>
  );
}
