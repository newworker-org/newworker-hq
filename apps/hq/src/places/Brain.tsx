// One Brain: its bar with the name and the three views, and its sections on the left.
// Home is our own Brain, shown with the same bar.

import type { BrainCard, sectionCount } from "@hq/contracts";
import { useQuery } from "@tanstack/react-query";
import { Link, Outlet, useParams } from "@tanstack/react-router";
import type { z } from "zod";
import { failureCode } from "../api/client.js";
import { brainQuery, brainsQuery } from "../api/queries.js";
import { button, Count, NoAnswer, Note, Page, placeLink } from "../ui/bits.js";

const STATES: Record<BrainCard["state"], string> = {
  ours: "OURS",
  target: "TARGET",
  prospect: "PROSPECT",
  customer: "CUSTOMER",
  sector: "SECTOR",
  archived: "ARCHIVED",
};

const TABS = [
  { to: "/brains/$slug", label: "CLOUD" },
  { to: "/brains/$slug/report", label: "REPORT" },
  { to: "/brains/$slug/sources", label: "SOURCES" },
] as const;

/** The bar under the top bar. Home passes "own" and gets no state and no views. */
function BrainBar({ brain, own = false }: { brain: BrainCard; own?: boolean }) {
  return (
    <div className="flex h-sub items-center justify-between gap-2 border-b border-line px-gutter desk:gap-5">
      <div className="flex min-w-0 items-center gap-2 desk:gap-3">
        <h1 className="truncate font-semibold">{brain.name}</h1>
        {!own && (
          <>
            <span className="lbl border border-line px-1.5 pt-1 pb-[3px] text-quiet max-desk:hidden">
              {STATES[brain.state]}
            </span>
            <nav aria-label="Brain views" className="flex flex-none border-l border-line pl-1.5">
              {TABS.map((tab) => (
                <Link
                  key={tab.to}
                  to={tab.to}
                  params={{ slug: brain.slug }}
                  activeOptions={{ exact: true }}
                  className={`${placeLink} px-[7px] desk:px-2.5`}
                >
                  {tab.label}
                </Link>
              ))}
            </nav>
          </>
        )}
      </div>
      <p
        className={`num flex flex-none items-center gap-2 text-quiet ${own ? "" : "max-desk:hidden"}`}
      >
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
            {/* The colour is data. It is drawn only when it is a plain six-digit colour. */}
            <i
              aria-hidden="true"
              className="size-3 border-faint"
              style={
                /^#[0-9a-f]{6}$/i.test(section.color)
                  ? { background: section.color }
                  : { borderWidth: 1 }
              }
            />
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
        <Link to="/brains" className={button()}>
          BRAINS
        </Link>
      </div>
    </Page>
  );
}

export function Brain() {
  const { slug } = useParams({ from: "/brains/$slug" });
  const found = useQuery(brainQuery(slug));
  if (found.isPending) return null;
  if (found.isError) {
    if (failureCode(found.error) === "not_found") return <NotFound />;
    return (
      <Page title="Brain">
        <NoAnswer onRetry={() => void found.refetch()} />
      </Page>
    );
  }
  return (
    <>
      <BrainBar brain={found.data.brain} />
      <div className="grid gap-gutter p-gutter desk:grid-cols-[var(--spacing-left)_minmax(0,1fr)]">
        <Sections sections={found.data.sections} />
        <Outlet />
      </div>
    </>
  );
}

export function Home() {
  const brains = useQuery(brainsQuery);
  if (brains.isPending) return null;
  if (brains.isError) {
    return (
      <Page title="Home">
        <NoAnswer onRetry={() => void brains.refetch()} />
      </Page>
    );
  }
  const own = brains.data.brains.find((b) => b.kind === "own");
  if (!own) {
    return (
      <Page title="Home">
        <Note>Our own Brain is not here yet.</Note>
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
