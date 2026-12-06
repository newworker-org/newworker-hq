// Bekleyen: what waits for a person, on Bugün (/today) and, filtered to one Brain, on the Onlar tab
// Bugün of a customer (/brains/<slug>/today). One list, newest first, 50 a page. Every line is decided
// in place with the one fixed form; clash items of one pair of files fold into one line that is
// decided once. The filters live in the address: ?tur=<kind> and, on /today, ?beyin=<slug>.

import { useInfiniteQuery, useQueries } from "@tanstack/react-query";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, failureCode } from "../api/client.js";
import { clashGroupQuery } from "../api/queries.js";
import { H1, middle, useTitle } from "../ui/bits.js";
import { Failed, Loading } from "../ui/states.js";
import { ClashGroup } from "./ClashGroup.js";
import { Item, LEAVE_MS } from "./Item.js";
import type { ClashGroupData, QueueLine, QueuePage } from "./types.js";
import { FILTER_WORD, heading, KIND_FILTERS, type KindFilter, W } from "./words.js";

const PAGE = 50;
/** For "Diğer" the service has no kind for it: pages are read until 50 lines are left or there are no more (at most this many reads). */
const OTHER_READS = 8;
const WITH_CHIP = ["clash", "approve", "score"];

type Cursor = { before: string; before_id?: string } | null;

/** One page of the list, for the chosen kind. "Diğer" reads on until it has a page of its own kinds. */
export async function readPage(
  brain: string | undefined,
  kind: KindFilter,
  at: Cursor,
): Promise<QueuePage> {
  const one = (cursor: Cursor) =>
    api.queue({
      limit: PAGE,
      ...(brain ? { brain } : {}),
      ...(kind === "clash" || kind === "approve" || kind === "score" ? { kind } : {}),
      ...(cursor
        ? { before: cursor.before, ...(cursor.before_id ? { before_id: cursor.before_id } : {}) }
        : {}),
    });
  if (kind !== "other") return one(at);
  const items: QueueLine[] = [];
  let cursor = at;
  let last: QueuePage | null = null;
  for (let reads = 0; reads < OTHER_READS && items.length < PAGE; reads++) {
    last = await one(cursor);
    items.push(...last.items.filter((l) => !WITH_CHIP.includes(l.kind)));
    if (last.next === null) break;
    cursor = { before: last.next, ...(last.next_id ? { before_id: last.next_id } : {}) };
  }
  return { items, next: last?.next ?? null, next_id: last?.next_id ?? null };
}

const chip = (on: boolean) =>
  `lbl inline-flex h-7 flex-none cursor-pointer items-center border px-2.5 ${
    on ? "border-paper bg-grey-2 text-paper" : "border-grey-2 text-grey-5 hover:bg-grey-2"
  }`;

type Row =
  | { type: "line"; line: QueueLine }
  | { type: "group"; id: string; slug: string; lines: QueueLine[] };

export function Bekleyen({ brain }: { brain?: string }) {
  useTitle("Bugün");
  const search = useSearch({ strict: false }) as { tur?: KindFilter; beyin?: string };
  const navigate = useNavigate();
  const slug = brain ?? search.beyin;
  const kind: KindFilter = KIND_FILTERS.includes(search.tur as KindFilter)
    ? (search.tur as KindFilter)
    : "all";

  const list = useInfiniteQuery({
    queryKey: ["queue", "list", { brain: slug ?? null, kind }],
    initialPageParam: null as Cursor,
    queryFn: ({ pageParam }) => readPage(slug, kind, pageParam),
    getNextPageParam: (last): Cursor | undefined =>
      last.next === null
        ? undefined
        : { before: last.next, ...(last.next_id ? { before_id: last.next_id } : {}) },
  });

  // Lines the person decided in this visit: they leave (180 ms) and are then kept out of the list.
  const [leaving, setLeaving] = useState<ReadonlySet<string>>(new Set());
  const [gone, setGone] = useState<ReadonlySet<string>>(new Set());
  // Groups decided in this visit, and the lines each one left open (decided on their own later).
  const [released, setReleased] = useState<ReadonlyMap<string, QueueLine[]>>(new Map());
  const [notice, setNotice] = useState<string | null>(null);
  const [pinned, setPinned] = useState<string | null>(null);
  const [hot, setHot] = useState<string | null>(null);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  useEffect(() => () => timers.current.forEach(clearTimeout), []);

  // A new choice is a new list: what was decided before does not carry over, the lists are fresh.
  const filterKey = `${slug ?? ""}|${kind}`;
  const [seen, setSeen] = useState(filterKey);
  if (seen !== filterKey) {
    setSeen(filterKey);
    setPinned(null);
    setHot(null);
  }

  const lines = useMemo(() => {
    const seenIds = new Set<string>();
    const out: QueueLine[] = [];
    for (const page of list.data?.pages ?? []) {
      for (const line of page.items) {
        if (seenIds.has(line.id)) continue;
        seenIds.add(line.id);
        out.push(line);
      }
    }
    return out;
  }, [list.data]);

  const groupKeys = useMemo(() => {
    const found = new Map<string, string>();
    for (const l of lines) {
      if (l.kind === "clash" && l.group_id && l.brain && !found.has(l.group_id)) {
        found.set(l.group_id, l.brain.slug);
      }
    }
    return [...found];
  }, [lines]);
  const groupReads = useQueries({
    queries: groupKeys.map(([id, brainSlug]) => ({
      ...clashGroupQuery(brainSlug, id),
      retry: false,
    })),
  });
  const groups = new Map<string, ClashGroupData | undefined>(
    groupKeys.map(([id], i) => [id, groupReads[i]?.data]),
  );

  const leave = useCallback((ids: string[], notice?: string) => {
    if (notice !== undefined) setNotice(notice);
    else setNotice(null);
    setLeaving((now) => new Set([...now, ...ids]));
    timers.current.push(
      setTimeout(() => {
        setGone((now) => new Set([...now, ...ids]));
        setLeaving((now) => new Set([...now].filter((id) => !ids.includes(id))));
      }, LEAVE_MS),
    );
  }, []);

  const rows = (() => {
    const out: Row[] = [];
    const made = new Set<string>();
    for (const line of lines) {
      const gid = line.group_id;
      const slugOf = line.brain?.slug;
      if (line.kind !== "clash" || !gid || !slugOf) {
        if (!gone.has(line.id)) out.push({ type: "line", line });
        continue;
      }
      const data = groups.get(gid);
      const asLines = released.has(gid) || data?.group.state === "decided";
      if (asLines) {
        if (!made.has(gid)) {
          made.add(gid);
          for (const extra of released.get(gid) ?? []) {
            if (!lines.some((l) => l.id === extra.id) && !gone.has(extra.id)) {
              out.push({ type: "line", line: extra });
            }
          }
        }
        if (!gone.has(line.id)) out.push({ type: "line", line });
        continue;
      }
      if (made.has(gid)) continue;
      made.add(gid);
      const mine = lines.filter((l) => l.group_id === gid && !gone.has(l.id));
      if (mine.length > 0 && data?.group.open !== 0) {
        out.push({ type: "group", id: gid, slug: slugOf, lines: mine });
      }
    }
    return out;
  })();

  const shown = rows.reduce((n, r) => n + (r.type === "line" ? 1 : r.lines.length), 0);
  const more = list.hasNextPage;
  const opened = pinned ?? hot;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setPinned(null);
      setHot(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const setKind = (next: KindFilter) =>
    void navigate({
      to: ".",
      search: ((prev: Record<string, unknown>) => ({
        ...prev,
        tur: next === "all" ? undefined : next,
      })) as never,
    });
  const clearBrain = () =>
    void navigate({
      to: ".",
      search: ((prev: Record<string, unknown>) => ({ ...prev, beyin: undefined })) as never,
    });

  const brainName = lines.find((l) => l.brain?.slug === slug)?.brain?.name ?? slug;
  const failed = list.isError && !list.data;

  return (
    <div data-middle="" className={`${middle} grid gap-gutter px-gutter pt-4 pb-12 desk:pt-gutter`}>
      <div className="grid gap-2">
        <H1 className="text-title leading-[1.1] font-medium tracking-[-0.01em]">
          {list.data ? heading(shown, more) : "Bugün"}
        </H1>
        {notice !== null && (
          <p role="status" className="leading-normal text-grey-6">
            {notice}
          </p>
        )}
      </div>
      <fieldset aria-label={W.filterName} className="flex min-w-0 flex-wrap gap-2">
        {KIND_FILTERS.map((k) => (
          <button
            key={k}
            type="button"
            aria-pressed={kind === k}
            className={chip(kind === k)}
            onClick={() => setKind(k)}
          >
            {FILTER_WORD[k]}
          </button>
        ))}
        {!brain && slug && (
          <button type="button" className={chip(true)} onClick={clearBrain}>
            {W.brainFilter}: {brainName} · {W.allBrains}
          </button>
        )}
      </fieldset>
      {failed ? (
        <Failed
          what={failureCode(list.error) === "offline" ? "Bağlantı yok." : "Liste okunamadı."}
          onRetry={() => void list.refetch()}
          retrying={list.isFetching}
        />
      ) : !list.data ? (
        <Loading />
      ) : shown === 0 && !more ? (
        kind === "all" ? null : (
          <p className="leading-normal text-grey-6">{W.emptyKind}</p>
        )
      ) : (
        <div>
          <ul aria-label={W.list} className="border-b border-grey-2">
            {rows.map((row) =>
              row.type === "line" ? (
                <Item
                  key={row.line.id}
                  line={row.line}
                  open={opened === row.line.id}
                  dim={opened !== null && opened !== row.line.id}
                  leaving={leaving.has(row.line.id)}
                  onPoint={setHot}
                  onPin={setPinned}
                  onGone={(id, said) => leave([id], said)}
                />
              ) : (
                <ClashGroup
                  key={row.id}
                  slug={row.slug}
                  groupId={row.id}
                  data={groups.get(row.id)}
                  loaded={row.lines}
                  open={opened === row.id}
                  dim={opened !== null && opened !== row.id}
                  leaving={row.lines.every((l) => leaving.has(l.id))}
                  gone={gone}
                  onPoint={setHot}
                  onPin={setPinned}
                  onGone={(id, said) => leave([id], said)}
                  onGroupDecided={(gid, kept, said) => {
                    const keep = new Set(kept.map((k) => k.id));
                    const closing = lines
                      .filter((l) => l.group_id === gid && !keep.has(l.id))
                      .map((l) => l.id);
                    if (kept.length > 0) {
                      setReleased((now) => new Map(now).set(gid, kept));
                      setGone((now) => new Set([...now, ...closing]));
                      setNotice(said ?? null);
                    } else leave(closing, said);
                  }}
                />
              ),
            )}
          </ul>
          {more && (
            <div className="pt-gutter">
              <button
                type="button"
                disabled={list.isFetchingNextPage}
                className="lbl inline-flex h-7 cursor-pointer items-center border border-grey-2 px-2.5 text-paper hover:bg-grey-2 disabled:cursor-default disabled:text-grey-5"
                onClick={() => void list.fetchNextPage()}
              >
                {list.isFetchingNextPage ? W.moreLoading : W.more}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
