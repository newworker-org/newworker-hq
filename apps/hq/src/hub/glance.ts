// What the main page works out from its answer, without a screen: the sentence at the top, the news worth a line, and the
// hours of each product.

import type { HubHome, HubNews, HubWait } from "@hq/contracts";
import { W } from "./words.js";

/** The state in one sentence. Only days and approvals: they wait for a yes. Otherwise they wait for the person. */
export function headline(waits: HubWait[]): string {
  if (waits.length === 0) return W.nothingWaits;
  const yes = waits.every((one) => one.kind === "date" || one.kind === "approval");
  return (yes ? W.waitYes : W.waitYou)(waits.length);
}

const thing = (on: HubNews["on"]) => `${on.kind}-${on.no}`;

/**
 * At most five lines since the last visit: the newest one of each thing, without what I did myself and without what
 * waits for me (it stands above, larger). On a first visit everything would be new, so nothing is said.
 */
export function newsLines({ news, waits }: Pick<HubHome, "news" | "waits">, me: string): HubNews[] {
  if (news.since === null) return [];
  const told = new Set(waits.map((one) => thing(one.on)));
  // A task that ended in a paper or a file of the same name is told by that.
  const papers = new Set(
    news.lines
      .filter(({ on }) => on.kind === "document" || on.kind === "file")
      .map(({ on }) => on.name),
  );
  const lines: HubNews[] = [];
  for (const one of news.lines) {
    if (told.has(thing(one.on))) continue;
    told.add(thing(one.on));
    if (one.on.kind === "task" && papers.has(one.on.name)) continue;
    if (one.by?.id !== me) lines.push(one);
  }
  return lines.slice(0, 5);
}

export type HoursLine = { key: string; product: string | null; name: string; hours: number[] };
/** One line for each product. A measure that belongs to no product keeps its own name. */
export function hoursByProduct(series: NonNullable<HubHome["hours"]>["series"]): HoursLine[] {
  const lines = new Map<string, HoursLine>();
  for (const one of series) {
    const key = one.product ?? `measure-${one.measure}`;
    const line = lines.get(key);
    if (line) line.hours = line.hours.map((n, i) => n + (one.hours[i] ?? 0));
    else lines.set(key, { key, product: one.product, name: one.name, hours: [...one.hours] });
  }
  return [...lines.values()];
}
