// One report, as the report window and its own page (Tam sayfa) show it (plan 4, task P.2; plan 1's R5.1 window
// part). The head names its number and kind (the window's own head, or the page's title); the line under it the
// day; then the lead, the sections, Bilmediklerimiz, and
// for us the groups, whose older pages open from here. Every line opens its source (Lines).

import { isReportSheet } from "@hq/contracts";
import { groupsQuery, mapQuery, reportListQuery, reportQuery, useAsked } from "../api/queries.js";
import { useView } from "../frame/View.js";
import { Cut, Waiting } from "../sheets/parts.js";
import { Button } from "../ui/parts/Button.js";
import type { ReportKind } from "../ui/parts/Card.js";
import { dotDay, HIDDEN_LEAD, kindName, type Made } from "./kinds.js";
import { Lines } from "./Lines.js";
import { savePdf } from "./pdf.js";
import { GroupList } from "./ReportPage.js";
import { SheetView } from "./SheetView.js";
import { Unknowns } from "./Unknowns.js";
import { WORDS } from "./words.js";

export function OneReport({
  slug,
  id,
  made,
  page = false,
}: {
  slug: string;
  id: string;
  made: Made;
  /** Its own page (Tam sayfa): the head is the page's title, with the way back to Raporlar. */
  page?: boolean;
}) {
  // The view is read here, not handed in: a window open while Biz turns to Onlar asks again as Onlar.
  const [view] = useView(slug);
  const theirs = view === "their";
  const asked = useAsked(reportQuery(slug, id, view));
  // Its line in Raporlar says whether its PDF is kept yet (the list asks again while one is being printed).
  const mine = useAsked(reportListQuery(slug, view)).data?.reports.find((r) => r.id === id);
  const map = useAsked(mapQuery(slug));
  const groups = useAsked({ ...groupsQuery(slug), enabled: !theirs }).data?.groups;
  const report = asked.data?.report;
  if (report === undefined) return <Waiting asked={asked} />;
  const kind = (report.kind ?? "our_view") as ReportKind;
  const number = report.number ?? null;
  const body = isReportSheet(report.body) ? null : report.body;
  const sheet = isReportSheet(report.body) ? report.body : null;
  const section = (title: string, lines: readonly { text: string; claims: readonly string[] }[]) =>
    lines.length === 0 ? null : (
      <section aria-label={title} className="grid gap-1 border-t border-grey-2 pt-4">
        <h2 className="lbl text-grey-5">{title}</h2>
        <Lines slug={slug} lines={lines} />
      </section>
    );
  return (
    <article data-report={id} className="grid gap-6">
      {page && (
        <header className="flex items-start gap-3">
          <h1
            tabIndex={-1}
            className="min-w-0 flex-1 text-title leading-[1.1] font-medium tracking-[-0.01em]"
          >
            {WORDS.head(number === null ? "" : WORDS.number(number), kindName(kind, made))}
          </h1>
          <Button
            kind="icon"
            size="M"
            icon="close"
            label={WORDS.list}
            href={`/brains/${slug}/reports`}
          />
        </header>
      )}
      <p className="num flex items-center gap-3 text-num text-grey-5">
        <span>{dotDay(report.written_at)}</span>
        {mine?.pdf ? (
          <Button
            kind="quiet"
            size="S"
            label={WORDS.pdf}
            onPress={() =>
              void savePdf(mine.pdf as string, number === null ? WORDS.list : WORDS.number(number))
            }
          />
        ) : (
          mine?.printing && <span className="lbl-plain">{WORDS.pdfPrinting}</span>
        )}
      </p>
      {sheet !== null && <SheetView slug={slug} report={report} body={sheet} made={made} />}
      {body !== null && body.lead.text !== HIDDEN_LEAD && (
        <Cut text={body.lead.text} className="max-w-[62ch] text-[18px] leading-[1.62]" />
      )}
      {body !== null && section(WORDS.sections.notable, body.notable)}
      {/* A guest edition goes outside the company: no person's name, on screen as in its PDF. */}
      {body !== null && kind !== "guest" && section(WORDS.sections.people, body.people)}
      {body !== null && section(WORDS.sections.changed, body.changed)}
      {body !== null && section(WORDS.sections.next, body.next)}
      <Unknowns slug={slug} gaps={body?.gaps ?? []} holes={map.data?.holes ?? null} />
      {!theirs && groups !== undefined && groups.length > 0 && (
        <GroupList slug={slug} groups={groups} />
      )}
    </article>
  );
}
