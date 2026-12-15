// Local copy until contract R0 merges; then import from @hq/contracts.
// The shape of a report body of form "sheet" (docs: 14-reports-build.md, "The shape a report body takes").

export type SheetStyle = "profil" | "is" | "gorus";

export type TopicKey =
  | "sirket-ozeti"
  | "kimlik"
  | "pazar"
  | "operasyon"
  | "ag"
  | "insanlar"
  | "para-ve-kurallar"
  | "bizim-gorusumuz"
  | "yukleme"
  | "grup-ya-da-sey";

/** One sentence and the facts it rests on. */
export type Line = { text: string; claims: string[] };

/** A tile: a number with its label. A value that is not sourced is null and shows as a dash. */
export type Figure = {
  key: string;
  label: string;
  value: string | null;
  unit?: string;
  date?: string;
  claims: string[];
};

/** A connected reading ("okuma"): a chain of labelled steps from two or more kinds of source. */
export type Reading = {
  text: string;
  chain: { kind: string; label: string }[];
  claims: string[];
};

export type TimelineData = { events: { date: string; label: string; claims: string[] }[] };
export type ShareData = {
  of: string;
  parts: { label: string; pct: number; area?: string; claims: string[] }[];
};
export type RankedData = {
  columns: string[];
  /** `bar` is a fraction of the longest bar, 0 to 1. */
  rows: { cells: (string | null)[]; bar?: number; thing?: string; claims: string[] }[];
};
export type LinksData = {
  center: { id: string; name: string; area: string };
  around: { id: string; name: string; area: string; rel: string }[];
  total: number;
};
export type QuoteData = { text: string; who: string; date: string; claims: string[] };
export type AreasData = { rows: { area: string; count: number }[]; total: number };

export type Block =
  | { kind: "timeline"; title: Line; data: TimelineData }
  | { kind: "share"; title: Line; data: ShareData }
  | { kind: "ranked"; title: Line; data: RankedData }
  | { kind: "links"; title: Line; data: LinksData }
  | { kind: "quote"; title: Line; data: QuoteData }
  | { kind: "areas"; title: Line; data: AreasData };

export type ReportSheet = {
  form: "sheet";
  style: SheetStyle;
  topic: TopicKey;
  headline: Line;
  under: Line[];
  figures: Figure[];
  readings: Reading[];
  blocks: Block[];
  /** From the second edition on. */
  changed?: Line[];
  /** "Bizim görüşümüz": ours only, never in a guest edition. */
  view?: { lines: Line[]; next: Line[] };
  /** The İş style's step line, a count at each step. */
  steps?: { label: string; count: number }[];
  sources: { kind: string; count: number }[];
};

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
