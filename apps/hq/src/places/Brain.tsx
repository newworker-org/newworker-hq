// One Brain: its bar (frame/BrainBar.tsx) and its Map (map/BrainMapView.tsx) filling the rest.
// Home ("Bugün" until page 5b builds it) is our own Brain, in the same frame.

import type { BrainCard } from "@hq/contracts";
import { Link, useParams } from "@tanstack/react-router";
import { brainQuery, brainsQuery, useAsked, useBrainMap } from "../api/queries.js";
import { AskBar } from "../frame/AskBar.js";
import { frameKind } from "../frame/kind.js";
import { useView } from "../frame/View.js";
import { BrainMapView } from "../map/BrainMapView.js";
import type { MapView } from "../map/types.js";
import { button, H1, middle, Page, useTitle } from "../ui/bits.js";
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
 * One Brain in the frame: the Map filling the page, with Sor as one bar at its bottom right. The
 * bar above the page (frame/Bar.tsx) holds its name, tabs and counts. Biz / Onlar is kept in
 * frame/View.tsx, so the bar and the Map see the same view. The page's heading is the Brain's name.
 */
export function BrainPlace({ brain }: { brain: BrainCard }) {
  const [chosen] = useView(brain.slug);
  const view: MapView = frameKind(brain) === "customer" ? chosen : "our";
  const asked = useBrainMap(brain.slug);
  const map = asked.data;
  useTitle(brain.kind === "own" ? "Harita" : brain.name);
  return (
    <div className="flex h-full flex-col">
      <H1 className="sr-only">{brain.name}</H1>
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

/** Home and Harita of newworker: our own Brain's Map (Bugün is its own place, see Soon.tsx). */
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
  return <BrainPlace key={own.slug} brain={own} />;
}
