// What a search gives back, whichever engine made it.

import type { Engine } from "./config.js";

export type SearchResult = {
  rank: number;
  title: string;
  /** The address as the engine gave it. */
  url: string;
  /** Where the engine gives one (serper does, the Claude tool does not). */
  snippet: string | null;
  /** The page's date or age where the engine gives it, as it gave it. */
  pageDate: string | null;
};

export type SearchOptions = {
  /** Two letters. The default of config/web-search.yaml when left out. */
  country?: string;
  /** Two letters. "en" for a foreign source. */
  lang?: string;
};

export type SearchWhere = { country: string; lang: string; engine: Engine };

/** One line a result takes in the text of a lookup record: rank, title, address, date, snippet. */
export function resultLine(r: SearchResult): string {
  const flat = (t: string) => t.replace(/\s+/g, " ").trim();
  const parts = [`${r.rank}.`, flat(r.title), r.url, r.pageDate ? flat(r.pageDate) : "-"];
  if (r.snippet) parts.push(flat(r.snippet));
  return parts.join(" | ");
}
