// One report, as the report window and its own page (Tam sayfa) show it (plan 4, task P.2; plan 1's R5.1 window
// part). The line under the head names its number, kind and day; then the lead, the sections, Bilmediklerimiz, and
// for us the groups, whose older pages open from here. Every line opens its source (Lines).

import { groupsQuery, mapQuery, reportQuery, useAsked } from "../api/queries.js";
import { Cut, Waiting } from "../sheets/parts.js";
import type { ReportKind } from "../ui/parts/Card.js";
import { dotDay, HIDDEN_LEAD, kindName, type Made } from "./kinds.js";
import { Lines } from "./Lines.js";
import { GroupList } from "./ReportPage.js";
import { Unknowns } from "./Unknowns.js";
import { WORDS } from "./words.js";

export function OneReport({
  slug,
  id,
  made,
  theirs,
}: {
  slug: string;
  id: string;
  made: Made;
  /** Onlar: the customer's view, which has no group pages. */
  theirs: boolean;
}) {
  const asked = useAsked(reportQuery(slug, id));
  const map = useAsked(mapQuery(slug));
  const groups = useAsked({ ...groupsQuery(slug), enabled: !theirs }).data?.groups;
  const report = asked.data?.report;
  if (report === undefined) return <Waiting asked={asked} />;
  const kind = (report.kind ?? "our_view") as ReportKind;
  const number = report.number ?? null;
  const body = report.body;
  const section = (title: string, lines: readonly { text: string; claims: readonly string[] }[]) =>
    lines.length === 0 ? null : (
      <section aria-label={title} className="grid gap-1 border-t border-grey-2 pt-4">
        <h2 className="lbl text-grey-5">{title}</h2>
        <Lines slug={slug} lines={lines} />
      </section>
    );
  return (
    <article data-report={id} className="grid gap-6">
      <p className="num text-num text-grey-5">
        {WORDS.windowLine(
          number === null ? "" : WORDS.number(number),
          kindName(kind, made),
          dotDay(report.written_at),
        )}
      </p>
      {body.lead.text !== HIDDEN_LEAD && (
        <Cut text={body.lead.text} className="max-w-[62ch] text-[18px] leading-[1.62]" />
      )}
      {section(WORDS.sections.notable, body.notable)}
      {section(WORDS.sections.people, body.people)}
      {section(WORDS.sections.changed, body.changed)}
      {section(WORDS.sections.next, body.next)}
      <Unknowns slug={slug} gaps={body.gaps} holes={map.data?.holes ?? null} />
      {!theirs && groups !== undefined && groups.length > 0 && (
        <GroupList slug={slug} groups={groups} />
      )}
    </article>
  );
}
