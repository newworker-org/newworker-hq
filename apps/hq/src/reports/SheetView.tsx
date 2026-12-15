// A report whose body is a sheet (D-R1), as the report window and the report's own page show it: the sheet
// with its head from the report's row, and a press on a source chip opening its fact in the side panel, as
// a source square of the old form does (Lines). "+N" opens the rest as a short list under the sheet.

import type { ReportSheet, ReportView } from "@hq/contracts";
import { useCallback, useMemo, useState } from "react";
import { brainQuery, useAsked } from "../api/queries.js";
import { usePanel } from "../shell/panel.js";
import { dotDay, kindName, type Made } from "./kinds.js";
import { Source } from "./Lines.js";
import { Sheet } from "./sheet/Sheet.js";
import type { SheetMeta } from "./sheet/types.js";
import { WORDS } from "./words.js";

export function SheetView({
  slug,
  report,
  body,
  made,
}: {
  slug: string;
  report: Pick<ReportView, "number" | "kind" | "edition" | "written_at" | "room">;
  body: ReportSheet;
  made: Made;
}) {
  const panel = usePanel();
  const brain = useAsked(brainQuery(slug)).data?.brain;
  const [rest, setRest] = useState<string[]>([]);
  const guest = report.kind === "guest" || report.room;
  const meta: SheetMeta = useMemo(
    () => ({
      number: report.number == null ? "" : WORDS.number(report.number),
      kindName: report.kind == null ? "" : kindName(report.kind, made),
      brain: brain?.name ?? "",
      edition: report.edition,
      date: dotDay(report.written_at),
    }),
    [report.number, report.kind, report.edition, report.written_at, brain?.name, made],
  );
  const onClaims = useCallback(
    (ids: string[]) => {
      const [first] = ids;
      if (first === undefined) return;
      if (ids.length === 1) {
        setRest([]);
        panel.open("fact", { slug, id: first });
      } else setRest(ids);
    },
    [panel, slug],
  );
  return (
    <>
      <Sheet body={body} meta={meta} onClaims={onClaims} guest={guest} />
      {rest.length > 0 && (
        <ul
          aria-label={WORDS.moreSourcesLabel(rest.length)}
          className="mx-auto w-full max-w-[1080px]"
        >
          {rest.map((id) => (
            <Source key={id} slug={slug} id={id} />
          ))}
        </ul>
      )}
    </>
  );
}
