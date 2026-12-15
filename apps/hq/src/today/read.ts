// What waits, read whole: every open item of the HQ (or of one Brain), page after page, so the four steps, their counts
// and Hepsi are counted from the same lines. A clash group of more than one clash stands as one entry.

import { useQueries, useQuery } from "@tanstack/react-query";
import { api } from "../api/client.js";
import { clashGroupQuery } from "../api/queries.js";
import type { ClashGroupData, QueueLine } from "../waiting/types.js";
import { type Step, stepOf } from "./steps.js";

/** At most this many pages of 50 are read; past them the counts say "+". */
export const PAGES = 20;
const PAGE = 50;

export async function readAll(
  brain?: string,
  pages: number = PAGES,
): Promise<{ items: QueueLine[]; total: number | null; cut: boolean }> {
  const items: QueueLine[] = [];
  let before: string | undefined;
  let beforeId: string | undefined;
  let total: number | null = null;
  for (let page = 0; page < pages; page++) {
    const reply = await api.queue({
      ...(brain ? { brain } : {}),
      limit: PAGE,
      ...(before !== undefined && beforeId !== undefined ? { before, before_id: beforeId } : {}),
    });
    if (page === 0) total = reply.lines ?? reply.total ?? null;
    items.push(...reply.items);
    if (reply.next === null || reply.next_id == null) return { items, total, cut: false };
    before = reply.next;
    beforeId = reply.next_id;
  }
  return { items, total, cut: true };
}

/** One card's worth: a line, or a clash group of `n` clashes (its first line stands for it). */
export type Entry = {
  id: string;
  line: QueueLine;
  step: Step;
  /** A clash group: how many open clashes it holds, and its read. */
  group?: { id: string; n: number; data: ClashGroupData | undefined };
};

/** Keyed under ["queue", "list", …], so a decision marks it old (refreshAfterDecision) and it is read again. */
export function useWaiting(brain?: string) {
  // The pages follow one another (each page's cursor comes from the one before), so many waiting items are many
  // round trips. The first page is read on its own and drawn at once, its counts with "+"; the whole read replaces it.
  const first = useQuery({
    queryKey: ["queue", "list", { today: true, brain: brain ?? null, first: true }],
    queryFn: () => readAll(brain, 1),
  });
  const whole = useQuery({
    queryKey: ["queue", "list", { today: true, brain: brain ?? null }],
    queryFn: () => readAll(brain),
  });
  const read = {
    data: whole.data ?? first.data,
    isError: whole.isError && first.isError,
    isFetching: whole.isFetching || first.isFetching,
    refetch: () => Promise.all([first.refetch(), whole.refetch()]),
  };
  const items = read.data?.items ?? [];
  const keys: [string, string][] = [];
  for (const l of items) {
    if (l.kind === "clash" && l.group_id && l.brain && !keys.some(([g]) => g === l.group_id))
      keys.push([l.group_id, l.brain.slug]);
  }
  const groupReads = useQueries({
    queries: keys.map(([gid, slug]) => ({ ...clashGroupQuery(slug, gid), retry: false })),
  });
  const groups = new Map(keys.map(([gid], i) => [gid, groupReads[i]?.data]));
  return { read, entries: entriesOf(items, groups) };
}

/** Oldest first; a group of more than one clash is one entry, where its first line stood. */
export function entriesOf(
  items: readonly QueueLine[],
  groups: ReadonlyMap<string, ClashGroupData | undefined> = new Map(),
): Entry[] {
  const open = [...items].sort((a, b) => a.created_at.localeCompare(b.created_at));
  const out: Entry[] = [];
  const made = new Set<string>();
  for (const l of open) {
    const gid = l.kind === "clash" ? l.group_id : null;
    if (!gid) {
      out.push({ id: l.id, line: l, step: stepOf(l) });
      continue;
    }
    if (made.has(gid)) continue;
    made.add(gid);
    const data = groups.get(gid);
    if (data?.group.open === 0) continue;
    const loaded = open.filter((x) => x.group_id === gid).length;
    const n = data?.group.open ?? loaded;
    out.push(
      n <= 1
        ? { id: l.id, line: l, step: stepOf(l) }
        : { id: gid, line: l, step: stepOf(l), group: { id: gid, n, data } },
    );
  }
  return out;
}

/** How many items an entry stands for (a group: its clashes). */
export const weight = (e: Entry): number => e.group?.n ?? 1;

/**
 * Line E4: "Sorulara bak" on an upload walks its files in turn. The upload's entry stands for its file lines, each one
 * its own entry in the window (a file's id is its record id).
 */
export function expandUploads(list: readonly Entry[]): Entry[] {
  return list.flatMap((e) => {
    const up = e.line.upload;
    if (e.line.kind !== "upload" || !up) return [e];
    return up.rows.map(({ title, ...file }) => ({
      id: file.record_id,
      step: e.step,
      line: {
        id: file.record_id,
        kind: "file" as const,
        title,
        state: "open" as const,
        created_at: e.line.created_at,
        brain: e.line.brain,
        points_at: { type: "record" as const, id: file.record_id },
        file,
      },
    }));
  });
}
