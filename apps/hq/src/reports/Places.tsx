// The routes' components: whole Brain, a group, a thing, and our own Brain's report.

import { useParams, useSearch } from "@tanstack/react-router";
import { brainsQuery, useAsked } from "../api/queries.js";
import { NotFound } from "../places/Brain.js";
import { Unready } from "../ui/states.js";
import { ReportPage } from "./ReportPage.js";

export function BrainReport() {
  const { slug } = useParams({ from: "/brains/$slug/reports" });
  const { baski } = useSearch({ from: "/brains/$slug/reports" });
  return <ReportPage key={`${slug}:${baski}`} slug={slug} aim={{ scope: "brain" }} baski={baski} />;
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

/** "/report": our own Brain's whole-Brain report, as "/map" is its Map. */
export function OwnReport() {
  const { baski } = useSearch({ from: "/report" });
  const asked = useAsked(brainsQuery);
  const own = asked.data?.brains.find((b) => b.kind === "own");
  if (!own) {
    return asked.data ? <NotFound /> : <Unready asked={asked} />;
  }
  return <ReportPage key={own.slug} slug={own.slug} aim={{ scope: "brain" }} baski={baski} />;
}
