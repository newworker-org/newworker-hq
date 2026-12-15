// "Önemli değişiklikler": the ten most important updates, from `changed` of the summary. A line at rest is its
// text. Pointing opens it over its neighbours, a click or the Tab key pins it, Esc lets go (design/README.md, 4).
// A line that carries two facts (new, then old) shows "Önce" and "Sonra" side by side; one fact shows one.

import type { ReportBody, ReportView } from "@hq/contracts";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { claimQuery } from "../api/queries.js";
import { oldForm } from "../reports/old-form";
import { usePanel } from "../shell/panel.js";
import { button } from "../ui/bits.js";
import { trDay } from "../ui/dates.js";
import { readDates } from "../ui/read-dates.js";
import { REST_MS } from "../waiting/Item.js";
import { type Counts, n as count } from "./counts.js";
import { W } from "./words.js";

const day = (d: string) => `${trDay(d)} ${d.slice(0, 4)}`;

function Fact({ slug, id, label }: { slug: string; id: string; label?: string }) {
  const panel = usePanel();
  const read = useQuery(claimQuery(slug, id));
  const claim = read.data?.claim;
  if (read.isError) return <p className="text-grey-6">Bilgi okunamadı.</p>;
  if (!claim) return <p className="text-grey-6">Okunuyor.</p>;
  const when =
    claim.true_from || claim.true_to
      ? `${claim.true_from ? day(claim.true_from) : "…"} – ${claim.true_to ? day(claim.true_to) : "…"}`
      : null;
  const page = claim.passage?.page;
  return (
    <div className="grid min-w-0 content-start gap-2">
      {label && <p className="lbl text-grey-5">{label}</p>}
      <p className="line-clamp-3 leading-normal">{readDates(claim.body)}</p>
      {when && <p className="num text-grey-5">{when}</p>}
      {claim.source && (
        <p className="num truncate text-grey-5">
          {claim.source.title}
          {page != null && `, s. ${page}`}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <button type="button" className={button()} onClick={() => panel.open("fact", { slug, id })}>
          {W.openFact}
        </button>
        {claim.source && (
          <button
            type="button"
            className={button()}
            onClick={() => {
              if (claim.source) panel.open("source", { slug, id: claim.source.id });
            }}
          >
            {W.openSource}
          </button>
        )}
      </div>
    </div>
  );
}

function ChangeLine({
  slug,
  line,
  open,
  dim,
  onPoint,
  onPin,
}: {
  slug: string;
  line: ReportBody["changed"][number];
  open: boolean;
  dim: boolean;
  onPoint: (id: string | null) => void;
  onPin: (id: string) => void;
}) {
  const key = line.claims.join("+") || line.text;
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const [after, before] = line.claims;
  return (
    <li
      data-change={key}
      data-open={open ? "" : undefined}
      className={`relative border-t border-grey-2 ${open ? "z-10" : ""}`}
      onPointerEnter={(e) => {
        if (e.pointerType === "touch") return;
        clearTimeout(timer.current);
        timer.current = setTimeout(() => onPoint(key), REST_MS);
      }}
      onPointerLeave={() => {
        clearTimeout(timer.current);
        onPoint(null);
      }}
      onFocus={() => onPin(key)}
    >
      <button
        type="button"
        aria-expanded={open}
        onClick={() => onPin(key)}
        className={`flex min-h-9 w-full cursor-pointer items-center px-pad py-1.5 text-left -outline-offset-2 outline-paper focus-visible:outline-2 ${open ? "bg-grey-1" : ""} ${dim ? "text-grey-5" : ""}`}
      >
        <span className="line-clamp-2">{line.text}</span>
      </button>
      {open && (
        <div className="absolute inset-x-0 top-full z-10 max-h-[calc(100vh-16rem)] overflow-y-auto border border-grey-3 bg-grey-1 p-pad">
          {after === undefined ? (
            <p className="text-grey-6">{line.text}</p>
          ) : before === undefined ? (
            <Fact slug={slug} id={after} />
          ) : (
            <div className="grid gap-gutter desk:grid-cols-2">
              <Fact slug={slug} id={before} label={W.before} />
              <Fact slug={slug} id={after} label={W.after} />
            </div>
          )}
        </div>
      )}
    </li>
  );
}

export function Changes({
  slug,
  summary,
  counts,
}: {
  slug: string;
  summary: ReportView | null;
  counts: Counts;
}) {
  const lines = (summary ? oldForm(summary.body).changed : []).slice(0, 10);
  const [pinned, setPinned] = useState<string | null>(null);
  const [hot, setHot] = useState<string | null>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setPinned(null);
        setHot(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  if (lines.length === 0) return null;
  const opened = pinned ?? hot;
  const updated = count(counts, "change:updated");
  return (
    <section aria-label={W.changes} className="grid gap-2">
      <h2 className="text-head font-medium">{W.changes}</h2>
      <ul className="border-b border-grey-2">
        {lines.map((line) => {
          const key = line.claims.join("+") || line.text;
          return (
            <ChangeLine
              key={key}
              slug={slug}
              line={line}
              open={opened === key}
              dim={opened !== null && opened !== key}
              onPoint={setHot}
              onPin={setPinned}
            />
          );
        })}
      </ul>
      {updated > lines.length && <p className="text-grey-5">{W.totalUpdates(updated)}</p>}
    </section>
  );
}
