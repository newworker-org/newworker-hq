// One Brain: its bar with the name, and its Map (map/BrainMapView.tsx) filling the rest.
// Home is our own Brain, shown with the same bar.

import type { BrainCard } from "@hq/contracts";
import { Link, useParams } from "@tanstack/react-router";
import { brainQuery, brainsQuery, useAsked, useBrainMap } from "../api/queries.js";
import { BrainMapView } from "../map/BrainMapView.js";
import { button, Count, H1, middle, Page, useTitle } from "../ui/bits.js";
import { Empty, Unready } from "../ui/states.js";

const STATES: Record<BrainCard["state"], string> = {
  ours: "BİZİM",
  target: "HEDEF",
  prospect: "ADAY",
  customer: "MÜŞTERİ",
  sector: "SEKTÖR",
  archived: "ARŞİVDE",
};

/**
 * The bar under the top bar. Home passes "own" and gets no state.
 * A long name wraps, it is never cut. On the phone the bar is up to two lines:
 * the name, then the state and the counts.
 */
function BrainBar({ brain, own = false }: { brain: BrainCard; own?: boolean }) {
  useTitle(own ? "Ana sayfa" : brain.name);
  return (
    <div className="border-b border-grey-2">
      <div
        data-middle=""
        className={`${middle} flex min-h-sub flex-wrap items-center gap-x-3 gap-y-1.5 px-gutter pt-1.5 pb-[5px] desk:flex-nowrap`}
      >
        <H1 className="min-w-0 font-medium break-words max-desk:w-full max-desk:pt-1">
          {brain.name}
        </H1>
        {!own && (
          <span className="lbl flex-none border border-grey-2 px-1.5 pt-1 pb-[3px] text-grey-6">
            {STATES[brain.state]}
          </span>
        )}
        <p className="num flex h-7 flex-none items-center gap-2 text-grey-6 desk:ml-auto">
          <Count n={brain.claims} word="bilgi" />
          <span aria-hidden="true" className="text-grey-3">
            ·
          </span>
          <Count n={brain.gaps} word="eksik" />
        </p>
      </div>
    </div>
  );
}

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
  return (
    <div className="flex h-full flex-col">
      <BrainBar brain={asked.data.brain} />
      <BrainMapPlace slug={slug} />
    </div>
  );
}

/**
 * The Map fills the rest of the page. The Brain bar and the frame around it are page 5a's task 3.
 * The view is ours until the frame's Biz / Onlar switch exists.
 */
function BrainMapPlace({ slug }: { slug: string }) {
  const asked = useBrainMap(slug);
  if (asked.data === undefined) {
    return (
      <div data-middle="" className={`${middle} p-gutter`}>
        <Unready asked={asked} />
      </div>
    );
  }
  return (
    <div className="min-h-0 flex-1">
      <BrainMapView map={asked.data} view="our" />
    </div>
  );
}

export function Home() {
  const asked = useAsked(brainsQuery);
  const own = asked.data?.brains.find((b) => b.kind === "own");
  if (!own) {
    return (
      <Page title="Ana sayfa">
        {asked.data ? (
          <Empty what="Kendi Beynimiz henüz burada değil." />
        ) : (
          <Unready asked={asked} />
        )}
      </Page>
    );
  }
  return (
    <div className="flex h-full flex-col">
      <BrainBar brain={own} own />
      <BrainMapPlace slug={own.slug} />
    </div>
  );
}
