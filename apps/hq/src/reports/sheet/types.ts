// The sheet's types are the contract's (packages/contracts, D-R1): this file only names the parts of a
// `ReportSheet` the components take, and keeps `SheetMeta`, which the contract has no such thing for.

import type { ReportBlock, ReportSheet, ReportStyle } from "@hq/contracts";

export type { ReportBlock, ReportSheet, ReportStyle };

type Of<K extends ReportBlock["kind"]> = Extract<ReportBlock, { kind: K }>["data"];

/** One sentence and the facts it rests on. */
export type Line = ReportSheet["headline"];
export type Figure = ReportSheet["figures"][number];
export type Reading = ReportSheet["readings"][number];
export type TimelineData = Of<"timeline">;
export type ShareData = Of<"share">;
export type RankedData = Of<"ranked">;
export type LinksData = Of<"links">;
export type QuoteData = Of<"quote">;
export type AreasData = Of<"areas">;

/** What the head says; it comes from the report row, not from the body. */
export type SheetMeta = {
  number: string;
  kindName: string;
  brain: string;
  edition: number;
  /** gün.ay.yıl */
  date: string;
  facts?: number;
  /** gün.ay.yıl */
  newest?: string;
};
