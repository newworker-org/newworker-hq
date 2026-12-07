// Seni bekleyen (R7): at most ten decisions, ranked, a clash group once. Pure.

import type { QueueLine } from "../waiting/types.js";
import { parts } from "../waiting/words.js";
import { APPROVE_ORDER } from "./words.js";

export const WAITING_MAX = 10;

export type WaitRow =
  | { type: "group"; id: string; slug: string; lines: QueueLine[] }
  | { type: "line"; line: QueueLine };

const newest = (a: QueueLine, b: QueueLine) =>
  b.created_at.localeCompare(a.created_at) || b.id.localeCompare(a.id);

/** A line's fixed title is its stored one: the area part of a packed title (`short US area`), else the whole title. */
const titleRank = (line: QueueLine): number => {
  const at = APPROVE_ORDER.indexOf(parts(line).area ?? line.title);
  return at < 0 ? APPROVE_ORDER.length : at;
};

/**
 * `clash` and `approve` are the Brain's open items of each kind. Kept: the items made at or after the drop began
 * (the contract has no batch selector), without those that point at a change set (B10's). Ranked: clash groups first,
 * the group with most loaded items first; then single clashes; then the other items by their fixed title.
 */
export function rank(
  clash: readonly QueueLine[],
  approve: readonly QueueLine[],
  madeAt: string,
): WaitRow[] {
  const since = new Date(madeAt).getTime();
  const mine = (l: QueueLine) => new Date(l.created_at).getTime() >= since;
  const groups = new Map<string, QueueLine[]>();
  const single: QueueLine[] = [];
  for (const l of clash.filter(mine)) {
    if (l.group_id && l.brain) {
      const list = groups.get(l.group_id) ?? [];
      list.push(l);
      groups.set(l.group_id, list);
    } else single.push(l);
  }
  const rows: WaitRow[] = [...groups.entries()]
    .map(([id, lines]) => ({
      type: "group" as const,
      id,
      slug: (lines[0] as QueueLine).brain?.slug ?? "",
      lines: [...lines].sort(newest),
    }))
    .sort((a, b) => b.lines.length - a.lines.length || a.id.localeCompare(b.id));
  for (const line of single.sort(newest)) rows.push({ type: "line", line });
  const rest = approve
    .filter((l) => mine(l) && l.points_at?.type !== "change_set")
    .sort((a, b) => titleRank(a) - titleRank(b) || newest(a, b));
  for (const line of rest) rows.push({ type: "line", line });
  return rows;
}
