// One Brain: its bar (frame/BrainBar.tsx) and its Map (map/BrainMapView.tsx) filling the rest.
// Our own Brain is a Brain like any other, at /brains/<its slug>; the old address /map forwards there.

import type { BrainCard } from "@hq/contracts";
import { isClosedLife } from "@hq/contracts";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, Navigate, useParams } from "@tanstack/react-router";
import { type DragEvent, useEffect, useRef, useState } from "react";
import {
  brainQuery,
  brainsQuery,
  meQuery,
  roundsQuery,
  useAsked,
  useBrainMap,
} from "../api/queries.js";
import { AskBar } from "../frame/AskBar.js";
import { frameKind } from "../frame/kind.js";
import { useView } from "../frame/View.js";
import { BrainMapView } from "../map/BrainMapView.js";
import type { MapView } from "../map/types.js";
import { useLiveRound } from "../research/live/useLiveRound.js";
import { notEnded } from "../research/Rounds.js";
import { BrainResearch } from "../research/StartWindow.js";
import { useJobs } from "../shell/jobs.js";
import { useVerb } from "../shell/keyboard.js";
import { useWait } from "../shell/wait.js";
import { button, H1, middle, Page, useTitle } from "../ui/bits.js";
import { MONEY_ROLES } from "../ui/money.js";
import { Empty, Unready } from "../ui/states.js";
import { Alive } from "../upload/Alive.js";
import { fromDrop } from "../upload/collect.js";
import { EklePanel } from "../upload/EklePanel.js";
import { closeEkle, openEkle, useEkleOpen } from "../upload/ekleWindow.js";
import { useUpload } from "../upload/useUpload.js";

export function NotFound() {
  return (
    <Page title="Sayfa bulunamadı">
      <div className="grid gap-3">
        <p>Bu adreste bir sayfa yok.</p>
        {/* "exact": this link is a way out, not a mark of where you are. */}
        <Link to="/today" activeOptions={{ exact: true }} className={button()}>
          Bugün
        </Link>
      </div>
    </Page>
  );
}

/** While a round runs, the Map is read again at most this often (R2.3). */
const MAP_EVERY_MS = 20_000;
const MAP_AFTER_MS = 6_000;

export function Brain() {
  const { slug } = useParams({ from: "/brains/$slug" });
  const asked = useAsked(brainQuery(slug));
  if (asked.data === undefined) {
    if (asked.code === "not_found") return <NotFound />;
    return (
      <Page title="Beyin">
        <Unready asked={asked} />
      </Page>
    );
  }
  return <BrainPlace key={slug} brain={asked.data.brain} />;
}

/**
 * One Brain in the frame: the Map filling the page, with Sor as one bar at its bottom right. The
 * bar above the page (frame/Bar.tsx) holds its name, tabs and counts. Biz / Onlar is kept in
 * frame/View.tsx, so the bar and the Map see the same view. The page's heading is the Brain's name.
 */
export function BrainPlace({ brain }: { brain: BrainCard }) {
  const [chosen] = useView(brain.slug);
  const view: MapView = frameKind(brain) === "customer" ? chosen : "our";
  const asked = useBrainMap(brain.slug);
  const map = asked.data;
  const upload = useUpload(brain.slug);
  const working = useWait(brain.slug).running;
  // The Ekle window. Closed or folded, a drop that runs goes on. Back on the page (the strip's job tile
  // leads here) with a pick still to decide on or a drop still running, it opens again.
  const [panel, setPanel] = useEkleOpen(brain.slug);
  const pending = useRef(upload.planned !== null || upload.moving || upload.stalled);
  useEffect(() => {
    if (pending.current) openEkle(brain.slug);
    return () => closeEkle(brain.slug);
  }, [brain.slug]);
  const [over, setOver] = useState(false);
  const [stirring, setStirring] = useState(false);
  const queries = useQueryClient();
  const canAdd = !isClosedLife(brain.life);
  // Ekle on the left strip, and its key, open the same panel as the button.
  useVerb("add", () => setPanel(true), canAdd);
  // Only a company Brain is researched, and only in Biz.
  const canResearch = canAdd && brain.kind === "company" && view === "our";
  // The newest open round, from the list BrainResearch keeps asked (the same query): while it runs, the Map shows it.
  const rounds = useQuery({ ...roundsQuery(brain.slug), enabled: canResearch }).data?.rounds;
  // A round waiting for a person (its cap, a gate) has not ended: the Map keeps showing it, standing still.
  const openRound = canResearch ? (rounds?.find(notEnded)?.task_id ?? null) : null;
  const polled = useLiveRound(brain.slug, openRound);
  // Why it stands still comes from its job: a step a cap stopped waits for a person (every role reads the jobs).
  const job = useJobs()?.find((j) => j.id === openRound);
  const halt =
    job?.state === "person"
      ? job.wait?.reason === "cap"
        ? ("cap" as const)
        : ("person" as const)
      : null;
  // A round waiting for a person on a card (not its cap) offers Cevapla: that card, opened in Bugün.
  const item = halt === "person" ? job?.wait?.item_id : null;
  const answer = item ? `/brains/${brain.slug}/today?is=${item}` : null;
  // A round stopped at its own cap: a person who sees money lifts it on the card it waits on (Bugün); the rest close it.
  const role = useQuery(meQuery).data?.person.role;
  const lifts = halt === "cap" && role !== undefined && MONEY_ROLES.includes(role);
  const capItem = lifts ? job?.wait?.item_id : null;
  const lift = capItem ? `/brains/${brain.slug}/today?is=${capItem}` : null;
  const live = { ...polled, halt, answer, lift };

  // While a round runs, ask for the Map again at most once in MAP_EVERY_MS when its facts came: new topics take
  // their place, and the pops that landed are drawn by the Map itself (Pops drops its copies).
  const roundFacts = polled.events.filter((e) => !e.standing && e.kind === "fact").length;
  const mapAsked = useRef<{ facts: number; at: number; timer?: ReturnType<typeof setTimeout> }>({
    facts: 0,
    at: 0,
  });
  const factsNow = useRef(roundFacts);
  factsNow.current = roundFacts;
  // Leaving the page drops a pending read.
  useEffect(() => () => clearTimeout(mapAsked.current.timer), []);
  // A new round on this page counts from nothing.
  const askedFor = useRef(openRound);
  if (askedFor.current !== openRound) {
    askedFor.current = openRound;
    clearTimeout(mapAsked.current.timer);
    mapAsked.current = { facts: 0, at: 0 };
  }
  // A throttle: once set, the timer fires even while more facts come; it reads the Map with all of them.
  useEffect(() => {
    const asked = mapAsked.current;
    if (roundFacts <= asked.facts || asked.timer !== undefined) return;
    // Not before the newest pops had their 4 s of yellow on the layer.
    const wait = Math.max(MAP_AFTER_MS, asked.at + MAP_EVERY_MS - Date.now());
    asked.timer = setTimeout(() => {
      mapAsked.current = { facts: factsNow.current, at: Date.now() };
      void queries.invalidateQueries({ queryKey: ["brains", brain.slug] });
    }, wait);
  }, [roundFacts, queries, brain.slug]);

  // New bilgi has landed: ask for the Map again, and let it answer once (no loop).
  const seen = useRef(upload.claims);
  useEffect(() => {
    if (upload.claims > seen.current) {
      void queries.invalidateQueries({ queryKey: ["brains", brain.slug] });
      setStirring(true);
    }
    seen.current = upload.claims;
  }, [upload.claims, queries, brain.slug]);

  const carries = (e: DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes("Files");
  const drop = (e: DragEvent) => {
    if (!canAdd || !carries(e)) return;
    e.preventDefault();
    setOver(false);
    setPanel(true);
    void fromDrop(e.dataTransfer).then((found) => upload.plan(found.picked, found.hidden));
  };
  useTitle(brain.kind === "own" ? "newworker" : brain.name);
  return (
    <div className="flex h-full flex-col">
      <H1 className="sr-only">{brain.name}</H1>
      {/* biome-ignore lint/a11y/noStaticElementInteractions: a drop target; the same is done by the Ekle button */}
      <div
        className="relative min-h-0 flex-1"
        onDragOver={(e) => {
          if (!canAdd || !carries(e)) return;
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false);
        }}
        onDrop={drop}
      >
        {map === undefined ? (
          <div data-middle="" className={`${middle} p-gutter`}>
            <Unready asked={asked} />
          </div>
        ) : (
          <div
            data-stirring={stirring ? "" : undefined}
            onAnimationEnd={() => setStirring(false)}
            className="h-full data-[stirring]:map-stir"
          >
            <BrainMapView
              map={map}
              view={view}
              live={openRound ? live : undefined}
              end={
                <>
                  {canResearch && <BrainResearch brain={brain} />}
                  {canAdd && !panel && (
                    <button type="button" onClick={() => setPanel(true)} className={button(true)}>
                      Ekle
                      {upload.moving && working && <Alive className="live-blink ml-2" />}
                    </button>
                  )}
                </>
              }
            />
          </div>
        )}
        {canAdd && !panel && map === undefined && (
          <button
            type="button"
            onClick={() => setPanel(true)}
            className={`${button(true)} absolute top-3 right-gutter z-20`}
          >
            Ekle
            {upload.moving && working && <Alive className="live-blink ml-2" />}
          </button>
        )}
        {canAdd && (
          <EklePanel
            upload={upload}
            name={brain.name}
            slug={brain.slug}
            open={panel}
            onClose={() => setPanel(false)}
            onFold={() => setPanel(false)}
          />
        )}
        {over && (
          <div
            data-drop=""
            className="pointer-events-none absolute inset-3 z-30 flex items-center justify-center border border-paper"
          >
            <p className="bg-night px-4 py-2 text-head font-medium">
              Bırak, {brain.name} Beynine eklensin.
            </p>
          </div>
        )}
        <AskBar slug={brain.slug} name={brain.name} />
      </div>
    </div>
  );
}

/** "/map", the old address of our own Brain's Map: forwards to /brains/<our slug>, which is a Brain like any other. */
export function Home() {
  const asked = useAsked(brainsQuery);
  const own = asked.data?.brains.find((b) => b.kind === "own");
  if (!own) {
    return (
      <Page title="Harita">
        {asked.data ? (
          <Empty what="Kendi Beynimiz henüz burada değil." />
        ) : (
          <Unready asked={asked} />
        )}
      </Page>
    );
  }
  return <Navigate to="/brains/$slug" params={{ slug: own.slug }} replace />;
}
