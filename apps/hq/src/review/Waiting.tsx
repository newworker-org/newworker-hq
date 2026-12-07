// "Seni bekleyen" (R7): at most ten decisions of this drop, ranked, a clash group once. Each is decided in place
// with B8B's own line and form (waiting/Item, waiting/ClashGroup); this file only picks what to show.

import { useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { clashGroupQuery, queueQuery } from "../api/queries.js";
import { Failed } from "../ui/states.js";
import { ClashGroup } from "../waiting/ClashGroup.js";
import { Item, LEAVE_MS } from "../waiting/Item.js";
import type { ClashGroupData, QueueLine } from "../waiting/types.js";
import { type Counts, n as count } from "./counts.js";
import { rank, WAITING_MAX, type WaitRow } from "./rank.js";
import { W } from "./words.js";

const READ = 50;
/** The least time between two re-reads of the lists while the drop runs. */
export const waitingTiming = { readMs: 30_000 };

export function Waiting({
  slug,
  madeAt,
  counts,
  batchKey,
  running = false,
}: {
  slug: string;
  madeAt: string;
  counts: Counts;
  /** The key of the batch query, read again after a decision. */
  batchKey: readonly unknown[];
  /** The drop is still being read: the two lists are read again when the counts change. */
  running?: boolean;
}) {
  const queries = useQueryClient();
  const clash = useQuery(queueQuery({ brain: slug, kind: "clash", limit: READ }));
  const approve = useQuery(queueQuery({ brain: slug, kind: "approve", limit: READ }));
  const [leaving, setLeaving] = useState<ReadonlySet<string>>(new Set());
  const [gone, setGone] = useState<ReadonlySet<string>>(new Set());
  const [pinned, setPinned] = useState<string | null>(null);
  const [hot, setHot] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  useEffect(() => () => timers.current.forEach(clearTimeout), []);

  // While the drop runs the page reads the two lists again when the counts of waiting facts or clashes change,
  // at most once in 30 s. At rest it reads nothing by itself.
  const watched = `${count(counts, "facts:proposed")}|${count(counts, "change:clash")}`;
  const lastWatched = useRef(watched);
  const pending = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastRead = useRef(0);
  lastRead.current = Math.max(clash.dataUpdatedAt, approve.dataUpdatedAt);
  const readAgain = useRef(() => {});
  readAgain.current = () => {
    void clash.refetch();
    void approve.refetch();
  };
  useEffect(() => {
    if (!running || lastWatched.current === watched) {
      lastWatched.current = watched;
      return;
    }
    lastWatched.current = watched;
    if (pending.current !== null) return;
    const wait = Math.max(0, waitingTiming.readMs - (Date.now() - lastRead.current));
    pending.current = setTimeout(() => {
      pending.current = null;
      readAgain.current();
    }, wait);
  }, [watched, running]);
  useEffect(
    () => () => {
      if (pending.current !== null) clearTimeout(pending.current);
    },
    [],
  );
  // When the drop comes to rest its counts are final: one last read.
  const wasRunning = useRef(running);
  useEffect(() => {
    if (wasRunning.current && !running) readAgain.current();
    wasRunning.current = running;
  }, [running]);

  const all = useMemo(
    () => rank(clash.data?.items ?? [], approve.data?.items ?? [], madeAt),
    [clash.data, approve.data, madeAt],
  );
  const more = clash.data?.next != null || approve.data?.next != null;

  const refresh = useCallback(() => {
    void queries.invalidateQueries({ queryKey: ["queue"] });
    void queries.invalidateQueries({ queryKey: ["brains", slug] });
    void queries.invalidateQueries({ queryKey: batchKey });
  }, [queries, slug, batchKey]);

  const leave = useCallback(
    (ids: string[], row?: string) => {
      setLeaving((s) => new Set([...s, ...ids]));
      setPinned((p) => (p !== null && (ids.includes(p) || p === row) ? null : p));
      setHot((h) => (h !== null && (ids.includes(h) || h === row) ? null : h));
      timers.current.push(
        setTimeout(() => {
          setGone((g) => new Set([...g, ...ids]));
          setLeaving((s) => new Set([...s].filter((id) => !ids.includes(id))));
          refresh();
        }, LEAVE_MS),
      );
    },
    [refresh],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setPinned(null);
      setHot(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const rows: WaitRow[] = all.filter((r) => {
    if (r.type === "line") return !gone.has(r.line.id);
    return r.lines.some((l) => !gone.has(l.id));
  });
  const shown = rows.slice(0, WAITING_MAX);
  const groupIds = shown.flatMap((r) => (r.type === "group" ? [r.id] : []));
  const reads = useQueries({
    queries: groupIds.map((id) => ({ ...clashGroupQuery(slug, id), retry: false })),
  });
  const data = new Map<string, ClashGroupData | undefined>(
    groupIds.map((id, i) => [id, reads[i]?.data]),
  );
  // A group that the service says has nothing open is not a decision any more.
  const live = shown.filter((r) => r.type === "line" || data.get(r.id)?.group.open !== 0);

  const facts = live.reduce(
    (sum, r) => sum + (r.type === "line" ? 1 : (data.get(r.id)?.group.open ?? r.lines.length)),
    0,
  );
  const rest = Math.max(0, count(counts, "facts:proposed") - facts);
  const total = rows.length;
  const opened = pinned ?? hot;
  const heading =
    total === 0 ? W.waiting(0) : W.waiting(`${total.toLocaleString("tr-TR")}${more ? "+" : ""}`);

  if ((clash.isError || approve.isError) && !clash.data && !approve.data) {
    return (
      <section aria-label="Seni bekleyen" className="grid gap-2">
        <h2 className="text-head font-medium">{W.waiting(0)}</h2>
        <Failed
          what="Bekleyen işler okunamadı."
          onRetry={() => {
            void clash.refetch();
            void approve.refetch();
          }}
        />
      </section>
    );
  }
  const pin = (id: string) => setPinned(id);
  return (
    <section aria-label="Seni bekleyen" className="grid gap-2">
      <h2 className="text-head font-medium">
        {clash.isPending || approve.isPending ? W.waiting("…") : heading}
      </h2>
      {notice !== null && (
        <p role="status" className="text-grey-6">
          {notice}
        </p>
      )}
      {live.length === 0 && !clash.isPending && !approve.isPending ? (
        <p className="text-grey-6">{W.waitingNone}</p>
      ) : (
        <ul aria-label="Bekleyen işler" className="border-b border-grey-2">
          {live.map((row) =>
            row.type === "line" ? (
              <Item
                key={row.line.id}
                line={row.line}
                open={opened === row.line.id}
                dim={opened !== null && opened !== row.line.id}
                pinned={pinned === row.line.id}
                leaving={leaving.has(row.line.id)}
                onPoint={setHot}
                onPin={pin}
                onGone={(id, said) => {
                  setNotice(said ?? null);
                  leave([id], id);
                }}
              />
            ) : (
              <ClashGroup
                key={row.id}
                slug={slug}
                groupId={row.id}
                data={data.get(row.id)}
                loaded={row.lines}
                open={opened === row.id}
                dim={opened !== null && opened !== row.id}
                pinned={pinned === row.id}
                leaving={row.lines.every((l) => leaving.has(l.id))}
                gone={gone}
                onPoint={setHot}
                onPin={pin}
                onGone={(id, said) => {
                  setNotice(said ?? null);
                  leave([id]);
                }}
                onGroupDecided={(gid, kept, others) => {
                  const keep = new Set(kept.map((k: QueueLine) => k.id));
                  const closing = row.lines.filter((l) => !keep.has(l.id)).map((l) => l.id);
                  setNotice(null);
                  if (kept.length + others === 0) leave(closing, gid);
                  else {
                    setPinned((p) => (p === gid ? null : p));
                    setGone((g) => new Set([...g, ...closing]));
                    refresh();
                  }
                }}
                onGroupConflict={() => {
                  setNotice("Bu iş zaten karara bağlandı.");
                  refresh();
                }}
              />
            ),
          )}
        </ul>
      )}
      {rest > 0 && (
        <p className="flex flex-wrap gap-x-2 text-grey-6">
          <span>{W.moreWaiting(rest)}</span>
          <Link
            to="/brains/$slug/$tab"
            params={{ slug, tab: "today" }}
            className="text-paper underline hover:text-grey-6"
          >
            {W.openWaiting}
          </Link>
        </p>
      )}
    </section>
  );
}
