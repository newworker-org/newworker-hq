// A report body as the old page reads it. Since contract line D-R1 (migration 0090) a body may be a sheet; until its
// own page is built (task R6) the old page shows a sheet's headline as the lead and nothing else.

import { isReportSheet, type ReportBody, type ReportView } from "@hq/contracts";

export function oldForm(body: ReportView["body"]): ReportBody {
  if (!isReportSheet(body)) return body;
  return { lead: body.headline, notable: [], people: [], changed: [], gaps: [], next: [] };
}
