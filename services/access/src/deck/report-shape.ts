// What a report's PDF is printed from (plan 4, task P.3), without the page itself: the API reads these to find a
// kept file, and must not pull the page's fonts into its bundle (it never prints). The page: report-page.ts.

import type { ReportBody } from "@hq/contracts";

export type PrintKind = "guest" | "first" | "our_view";
export type Made = "research" | "files";

/** The words a customer gets for a lead that rests on a fact only we see (auth/face.ts): nothing is drawn for it. */
export const HIDDEN_LEAD = "—";

export type PrintReport = {
  number: number | null;
  kind: PrintKind;
  written_at: string;
  body: ReportBody;
};
