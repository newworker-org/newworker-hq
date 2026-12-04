// One Brain: its bar (frame/BrainBar.tsx) and its Map (map/BrainMapView.tsx) filling the rest.
// Home ("Bugün" until page 5b builds it) is our own Brain, in the same frame.

import type { BrainCard } from "@hq/contracts";
import { Link, useParams } from "@tanstack/react-router";
import { useState } from "react";
import { brainQuery, brainsQuery, useAsked, useBrainMap } from "../api/queries.js";
import { AskBar } from "../frame/AskBar.js";
import { BrainBar } from "../frame/BrainBar.js";
import { frameKind } from "../frame/kind.js";
import { BrainMapView } from "../map/BrainMapView.js";
import { forView, healthLine } from "../map/place.js";
import type { MapView } from "../map/types.js";
import { button, middle, Page } from "../ui/bits.js";
import { Empty, Unready } from "../ui/states.js";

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
  return (
    <div className="flex h-full flex-col">
      <BrainBar
        brain={brain}
        health={map ? healthLine(forView(map, view)) : null}
        view={view}
        onView={setView}
      />
      <div className="relative min-h-0 flex-1">
        {map === undefined ? (
          <div data-middle="" className={`${middle} p-gutter`}>
            <Unready asked={asked} />
          </div>
        ) : (
          <BrainMapView map={map} view={view} />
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
