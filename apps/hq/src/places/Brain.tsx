// One Brain: its bar with the name, and its sections on the left.
// Home is our own Brain, shown with the same bar.

import type { BrainCard, sectionCount } from "@hq/contracts";
import { Link, useParams } from "@tanstack/react-router";
import type { z } from "zod";
import { brainQuery, brainsQuery, useAsked } from "../api/queries.js";
import { button, Count, H1, Note, Page, Unready, useTitle } from "../ui/bits.js";

const STATES: Record<BrainCard["state"], string> = {
  ours: "OURS",
  target: "TARGET",
  prospect: "PROSPECT",
  customer: "CUSTOMER",
  sector: "SECTOR",
  archived: "ARCHIVED",
};

/**
 * The bar under the top bar. Home passes "own" and gets no state.
 * A long name wraps, it is never cut. On the phone the bar is up to two lines:
 * the name, then the state and the counts.
 */
function BrainBar({ brain, own = false }: { brain: BrainCard; own?: boolean }) {
  useTitle(own ? "Home" : brain.name);
  return (
    <div className="flex min-h-sub flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-line px-gutter pt-1.5 pb-[5px] desk:flex-nowrap">
      <H1 className="min-w-0 font-semibold break-words max-desk:w-full max-desk:pt-1">
        {brain.name}
      </H1>
      {!own && (
        <>
          <span className="lbl flex-none border border-line px-1.5 pt-1 pb-[3px] text-quiet">
            {STATES[brain.state]}
          </span>
        </>
      )}
      <p className="num flex h-7 flex-none items-center gap-2 text-quiet desk:ml-auto">
        <Count n={brain.claims} one="claim" />
        <span aria-hidden="true" className="text-faint">
          ·
        </span>
        <Count n={brain.gaps} one="gap" />
      </p>
    </div>
  );
}

/** The sections of a Brain in their order, each with its colour mark and its count of claims. */
function Sections({ sections }: { sections: readonly z.infer<typeof sectionCount>[] }) {
  const inOrder = [...sections].sort((a, b) => a.pos - b.pos);
  return (
    <section aria-label="Sections" className="self-start border border-line bg-panel">
      <h2 className="lbl flex h-row items-center border-b border-line px-pad text-quiet">BRAIN</h2>
      <ul>
        {inOrder.map((section) => (
          <li
            key={section.code}
            className="box-content grid h-row grid-cols-[12px_minmax(0,1fr)_auto] items-center gap-2.5 border-line px-pad not-first:border-t"
          >
            {/* index.css fills the mark when the colour is one of the six section colours. */}
            <i aria-hidden="true" className="section-mark" data-color={section.color} />
            <span className="truncate font-medium">{section.name}</span>
            <span className="num text-quiet">{section.claims}</span>
          </li>
        ))}
      </ul>
    </section>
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
      <Page title="Brain">
        <Unready asked={asked} />
      </Page>
    );
  }
  return (
    <>
      <BrainBar brain={asked.data.brain} />
      <div className="grid gap-gutter p-gutter desk:grid-cols-[var(--spacing-left)_minmax(0,1fr)]">
        <Sections sections={asked.data.sections} />
      </div>
    </>
  );
}

export function Home() {
  const asked = useAsked(brainsQuery);
  const own = asked.data?.brains.find((b) => b.kind === "own");
  if (!own) {
    return (
      <Page title="Home">
        {asked.data ? <Note>Our own Brain is not here yet.</Note> : <Unready asked={asked} />}
      </Page>
    );
  }
  return (
    <>
      <BrainBar brain={own} own />
      <div className="p-gutter">
        <Note>No cloud yet.</Note>
      </div>
    </>
  );
}
