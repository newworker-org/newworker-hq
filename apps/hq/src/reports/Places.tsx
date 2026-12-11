// The routes' components: whole Brain, a group, a thing, and our own Brain's report.

import { Navigate, useParams, useSearch } from "@tanstack/react-router";
import { brainsQuery, reportListQuery, useAsked } from "../api/queries.js";
import { useView } from "../frame/View.js";
import { NotFound } from "../places/Brain.js";
import { Waiting } from "../sheets/parts.js";
import { WORDS as SHEET_WORDS } from "../sheets/words.js";
import { middle, useTitle } from "../ui/bits.js";
import { Failed, Unready } from "../ui/states.js";
import { kindName } from "./kinds.js";
import { OneReport } from "./OneReport.js";
import { Raporlar } from "./Raporlar.js";
import { ReportPage } from "./ReportPage.js";
import { WORDS } from "./words.js";

/** Raporlar: every report of the Brain as cards (P.2). */
export function BrainReport() {
  const { slug } = useParams({ from: "/brains/$slug/reports" });
  return <Raporlar key={slug} slug={slug} />;
}

/** One report on its own page (the window's Tam sayfa). */
export function OneReportPage() {
  const { slug, id } = useParams({ from: "/brains/$slug/reports/$id" });
  const [view] = useView(slug);
  const list = useAsked(reportListQuery(slug));
  const line = list.data?.reports.find((r) => r.id === id);
  useTitle(line ? WORDS.number(line.number) : WORDS.list);
  if (list.data === undefined) {
    return (
      <div data-middle="" className={`${middle} px-gutter pt-4 pb-12 desk:pt-gutter`}>
        <Waiting asked={list} />
      </div>
    );
  }
  if (line === undefined) {
    return (
      <div data-middle="" className={`${middle} px-gutter pt-4 pb-12 desk:pt-gutter`}>
        <Failed what={SHEET_WORDS.gone} />
      </div>
    );
  }
  return (
    <div data-middle="" className={`${middle} grid gap-gutter px-gutter pt-4 pb-12 desk:pt-gutter`}>
      <h1 tabIndex={-1} className="text-title leading-[1.1] font-medium tracking-[-0.01em]">
        {`${WORDS.number(line.number)} · ${kindName(line.kind, list.data.made)}`}
      </h1>
      <OneReport key={id} slug={slug} id={id} made={list.data.made} theirs={view === "their"} />
    </div>
  );
}

export function GroupReport() {
  const { slug, key } = useParams({ from: "/brains/$slug/reports/group/$key" });
  const { baski } = useSearch({ from: "/brains/$slug/reports/group/$key" });
  return (
    <ReportPage key={`${slug}:${key}`} slug={slug} aim={{ scope: "group", key }} baski={baski} />
  );
}

export function ThingReport() {
  const { slug, id } = useParams({ from: "/brains/$slug/reports/thing/$id" });
  const { baski } = useSearch({ from: "/brains/$slug/reports/thing/$id" });
  return (
    <ReportPage key={`${slug}:${id}`} slug={slug} aim={{ scope: "thing", key: id }} baski={baski} />
  );
}

/** "/report", the old address of our own Brain's report: forwards to /brains/<our slug>/reports. */
export function OwnReport() {
  const { baski } = useSearch({ from: "/report" });
  const asked = useAsked(brainsQuery);
  const own = asked.data?.brains.find((b) => b.kind === "own");
  if (!own) {
    return asked.data ? <NotFound /> : <Unready asked={asked} />;
  }
  // An old link to one edition opens that report's own page.
  return baski ? (
    <Navigate to="/brains/$slug/reports/$id" params={{ slug: own.slug, id: baski }} replace />
  ) : (
    <Navigate to="/brains/$slug/reports" params={{ slug: own.slug }} replace />
  );
}
