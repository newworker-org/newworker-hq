// One Brain: its bar (frame/BrainBar.tsx) and its Map (map/BrainMapView.tsx) filling the rest.
// Home ("Bugün" until page 5b builds it) is our own Brain, in the same frame.

import type { BrainCard } from "@hq/contracts";
import { useQueryClient } from "@tanstack/react-query";
import { Link, useParams } from "@tanstack/react-router";
import { type DragEvent, useEffect, useRef, useState } from "react";
import { brainQuery, brainsQuery, useAsked, useBrainMap } from "../api/queries.js";
import { AskBar } from "../frame/AskBar.js";
import { BrainBar } from "../frame/BrainBar.js";
import { frameKind } from "../frame/kind.js";
import { BrainMapView } from "../map/BrainMapView.js";
import { forView, healthLine } from "../map/place.js";
import type { MapView } from "../map/types.js";
import { button, middle, Page } from "../ui/bits.js";
import { Empty, Unready } from "../ui/states.js";
import { Alive } from "../upload/Alive.js";
import { fromDrop } from "../upload/collect.js";
import { EklePanel } from "../upload/EklePanel.js";
import { useUpload } from "../upload/useUpload.js";

export function NotFound() {
  return (
    <Page title="Not found">
      <div>
        {/* "exact": this link is a way out, not a mark of where you are. */}
        <Link to="/brains" activeOptions={{ exact: true }} className={button()}>
          BRAINS
        </Link>
      </div>
    </Page>
  );
}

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
 * One Brain in the frame: its bar (frame/BrainBar.tsx), and the Map filling the rest with Sor as one
 * bar at its bottom right. Biz / Onlar lives here, so the bar and the Map see the same view.
 */
function BrainPlace({ brain }: { brain: BrainCard }) {
  const [chosen, setView] = useState<MapView>("our");
  const view: MapView = frameKind(brain) === "customer" ? chosen : "our";
  const asked = useBrainMap(brain.slug);
  const map = asked.data;
  const upload = useUpload(brain.slug);
  // Back in a Brain with a drop in hand: the panel shows again.
  const [panel, setPanel] = useState(upload.items.length > 0);
  const [over, setOver] = useState(false);
  const [stirring, setStirring] = useState(false);
  const queries = useQueryClient();
  const canAdd = brain.state !== "archived";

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
    void fromDrop(e.dataTransfer).then((found) => upload.add(found.picked, found.hidden));
  };
  return (
    <div className="flex h-full flex-col">
      <BrainBar
        brain={brain}
        health={map ? healthLine(forView(map, view)) : null}
        view={view}
        onView={setView}
      />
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
            <BrainMapView map={map} view={view} />
          </div>
        )}
        {canAdd && !panel && (
          <button
            type="button"
            onClick={() => setPanel(true)}
            className={`${button(true)} absolute top-3 right-gutter z-20`}
          >
            EKLE
            {upload.moving && <Alive className="live-blink ml-2" />}
          </button>
        )}
        {panel && <EklePanel upload={upload} name={brain.name} onClose={() => setPanel(false)} />}
        {over && (
          <div
            data-drop=""
            className="pointer-events-none absolute inset-3 z-30 flex items-center justify-center border border-paper"
          >
            <p className="bg-night px-4 py-2 text-[17px] font-medium">
              Bırak, {brain.name} Beynine eklensin.
            </p>
          </div>
        )}
        <AskBar slug={brain.slug} name={brain.name} />
      </div>
    </div>
  );
}

export function Home() {
  const asked = useAsked(brainsQuery);
  const own = asked.data?.brains.find((b) => b.kind === "own");
  if (!own) {
    return (
      <Page title="Bugün">
        {asked.data ? (
          <Empty what="Kendi Beynimiz henüz burada değil." />
        ) : (
          <Unready asked={asked} />
        )}
      </Page>
    );
  }
  return <BrainPlace key={own.slug} brain={own} />;
}
