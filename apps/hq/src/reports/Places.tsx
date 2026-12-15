// The routes' components: whole Brain, a group, a thing, and our own Brain's report.

import { isReportSheet } from "@hq/contracts";
import { Navigate, useParams, useSearch } from "@tanstack/react-router";
import { brainsQuery, reportListQuery, reportQuery, useAsked } from "../api/queries.js";
import { useView } from "../frame/View.js";
import { NotFound } from "../places/Brain.js";
import { Waiting } from "../sheets/parts.js";
import { useTitle } from "../ui/bits.js";
import { Unready } from "../ui/states.js";
import { OneReport } from "./OneReport.js";
import { Raporlar } from "./Raporlar.js";
import { ReportPage } from "./ReportPage.js";
import { WORDS } from "./words.js";

/** Raporlar: every report of the Brain as cards (P.2). */
export function BrainReport() {
  const { slug } = useParams({ from: "/brains/$slug/reports" });
  const { baski } = useSearch({ from: "/brains/$slug/reports" });
  // An old link to one edition opens that report's own page.
  if (baski)
    return <Navigate to="/brains/$slug/reports/$id" params={{ slug, id: baski }} replace />;
  return <Raporlar key={slug} slug={slug} />;
}

/** One report on its own page (the window's Tam sayfa): one reading column of 720, centred. An older edition's id
 * (from an old ?baski= link) opens here too: the service finds it, the list need not hold it. */
export function OneReportPage() {
  const { slug, id } = useParams({ from: "/brains/$slug/reports/$id" });
  const [view] = useView(slug);
  const list = useAsked(reportListQuery(slug, view));
  const line = list.data?.reports.find((r) => r.id === id);
  useTitle(line ? WORDS.number(line.number) : WORDS.list);
  // A sheet needs its own width (its container tunes itself up to 2,200); the old form keeps its 720 column.
  const body = useAsked(reportQuery(slug, id, view)).data?.report.body;
  const wide = body !== undefined && isReportSheet(body);
  return (
    <div
      className={`mx-auto grid w-full ${wide ? "max-w-[2200px]" : "max-w-[720px]"} grid-cols-1 content-start gap-gutter px-gutter pt-4 pb-12 desk:pt-gutter`}
    >
      {list.data === undefined ? (
        <Waiting asked={list} />
      ) : (
        <OneReport key={id} slug={slug} id={id} made={list.data.made} page />
      )}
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
