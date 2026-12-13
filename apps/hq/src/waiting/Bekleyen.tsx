// Bekleyen: what waits for a person, on Bugün (/today) and, filtered to one Brain, on the Onlar tab
// Bugün of a customer (/brains/<slug>/today). One list, newest first, 50 a page. Every line is decided
// in place with the one fixed form; clash items of one pair of files fold into one line that is
// decided once. The filters live in the address: ?tur=<kind> and, on /today, ?beyin=<slug>.

import { useInfiniteQuery, useQueries } from "@tanstack/react-query";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, failureCode } from "../api/client.js";
import { brainQuery, clashGroupQuery, useAsked } from "../api/queries.js";
import { button, H1, middle, useTitle } from "../ui/bits.js";
import { Failed, Loading } from "../ui/states.js";
import { ClashGroup } from "./ClashGroup.js";
import { useHeldKeys } from "./hold.js";
import { Item, isBlindClash, LEAVE_MS } from "./Item.js";
import type { ClashGroupData, QueueLine, QueuePage } from "./types.js";
import {
  FILTER_WORD,
  GROUP_PAST,
  groupName,
  heading,
  KIND_FILTERS,
  type KindFilter,
  refusal,
  W,
} from "./words.js";

const PAGE = 50;
/** For "Diğer" the service has no kind for it: pages are read until 50 lines are left or there are no more (at most this many reads). */
const OTHER_READS = 8;
const WITH_CHIP = ["clash", "approve", "score"];
/** One press of "Daha fazla" reads on, at most this many pages, until it has something new to show. */
const MORE_READS = 6;

/** What a line adds to the screen: its own row, or the row of its clash group. */
const rowKey = (l: QueueLine): string =>
  l.kind === "clash" && l.group_id ? `g:${l.group_id}` : l.id;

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
  `lbl-plain inline-flex h-7 flex-none cursor-pointer items-center border px-2.5 ${
    on ? "border-paper bg-grey-2 text-paper" : "border-grey-2 text-grey-5 hover:bg-grey-2"
  }`;

/** The row after the leaving one (else the one before), to take the focus; none: the heading. */
export function nextFocus(rowIds: string[], leavingNow: ReadonlySet<string>): string | null {
  const rowEl = rowIds
    .map((id) => document.querySelector(`[data-item="${id}"],[data-group="${id}"]`))
    .find((el) => el !== null);
  if (!rowEl) return null;
  const all = Array.from(document.querySelectorAll("[data-item],[data-group]"));
  const away = (el: Element) =>
    el === rowEl ||
    leavingNow.has(el.getAttribute("data-item") ?? "") ||
    rowIds.includes(el.getAttribute("data-item") ?? el.getAttribute("data-group") ?? "");
  const at = all.indexOf(rowEl);
  const pick =
    all.slice(at + 1).find((el) => !away(el)) ??
    all
      .slice(0, at)
      .reverse()
      .find((el) => !away(el));
  return pick ? (pick.getAttribute("data-item") ?? pick.getAttribute("data-group")) : null;
}
export function settleFocus(
  target: string | null,
  lost: boolean,
  focusQuiet: (el: HTMLElement | null) => boolean,
) {
  if (!lost) return;
  const active = document.activeElement;
  if (active && active !== document.body && document.contains(active)) return;
  const head =
    target === null
      ? null
      : document.querySelector<HTMLElement>(
          `[data-item="${target}"] > button,[data-group="${target}"] > button`,
        );
  if (!focusQuiet(head)) focusQuiet(document.querySelector<HTMLElement>("h1"));
}

type Row =
  | { type: "line"; line: QueueLine }
  | { type: "group"; id: string; slug: string; lines: QueueLine[] };

export function Bekleyen({ brain }: { brain?: string }) {
  useTitle("Bugün");
  const search = useSearch({ strict: false }) as { tur?: KindFilter; beyin?: string; is?: string };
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
  // The service's total as read again after a decision (the first page, quietRefresh).
  const [latest, setLatest] = useState<{ key: string; total: number; at: number } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pinned, setPinned] = useState<string | null>(null);
  const [hot, setHot] = useState<string | null>(null);
  // The open line lives in the address (?is=<id>), so a reload or a sign-in brings the person back to it.
  const [restored, setRestored] = useState(false);
  const [moreNote, setMoreNote] = useState(false);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const reading = useRef(false);
  useEffect(() => () => timers.current.forEach(clearTimeout), []);
  // The newest values for the code that runs later (timers, reads in the background).
  const now = useRef({
    lines: [] as QueueLine[],
    gone: new Set<string>() as ReadonlySet<string>,
    leaving: new Set<string>() as ReadonlySet<string>,
    opened: null as string | null,
    list: null as unknown as typeof list,
    key: "",
  });
  // A focus the code sets itself must not pin a line.
  const quietFocus = useRef(false);
  const focusQuiet = useCallback((el: HTMLElement | null) => {
    if (!el) return false;
    quietFocus.current = true;
    el.focus();
    quietFocus.current = false;
    return true;
  }, []);
  const pin = useCallback((id: string) => {
    if (!quietFocus.current) setPinned(id);
  }, []);

  // A new choice is a new list: what was decided before does not carry over, the lists are fresh.
  const filterKey = `${slug ?? ""}|${kind}`;
  const [seen, setSeen] = useState(filterKey);
  if (seen !== filterKey) {
    setSeen(filterKey);
    setPinned(null);
    setHot(null);
    setMoreNote(false);
  }
  now.current.list = list;
  now.current.key = filterKey;

  // The heads of a long list that the person opened. A new choice of kind starts them shut.
  const [unfolded, setUnfolded] = useState<ReadonlySet<string>>(new Set());
  const [foldKey, setFoldKey] = useState(filterKey);
  if (foldKey !== filterKey) {
    setFoldKey(filterKey);
    setUnfolded(new Set());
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

  now.current.lines = lines;
  now.current.gone = gone;
  now.current.leaving = leaving;

  /**
   * Read the list again in the background, page by page from the same places, and take out the lines
   * that came back closed. It never adds a line and never moves one: the lines under the pointer stay.
   */
  const refreshing = useRef<{ promise: Promise<void> | null; again: boolean }>({
    promise: null,
    again: false,
  });
  const quietRefresh = useCallback((): Promise<void> => {
    const state = refreshing.current;
    if (state.promise) {
      state.again = true;
      return state.promise;
    }
    const run = async () => {
      do {
        state.again = false;
        const key = now.current.key;
        const params = (now.current.list.data?.pageParams ?? [null]) as Cursor[];
        const before = now.current.lines.map((l) => l.id);
        const fresh = new Set<string>();
        let firstTotal: number | undefined;
        for (const at of params) {
          const page = await readPage(slug, kind, at);
          if (at === params[0]) firstTotal = page.total;
          for (const l of page.items) fresh.add(l.id);
        }
        if (key !== now.current.key) return;
        if (firstTotal !== undefined) setLatest({ key, total: firstTotal, at: Date.now() });
        const closed = before.filter((id) => !fresh.has(id) && !now.current.leaving.has(id));
        if (closed.length > 0) setGone((g) => new Set([...g, ...closed]));
      } while (state.again);
    };
    state.promise = run().finally(() => {
      state.promise = null;
    });
    return state.promise;
  }, [slug, kind]);

  /**
   * Lines leave: they slide off (180 ms) and are then kept out. `row` is the row they sat in when
   * the whole row goes: nothing stays pinned, the list is not greyed, and focus moves on.
   */
  const leave = useCallback(
    (ids: string[], said?: string, row?: string) => {
      setNotice(said ?? null);
      setLeaving((n) => new Set([...n, ...ids]));
      const rowIds = row ? [row, ...ids] : [];
      const active = document.activeElement;
      const inRow =
        row !== undefined &&
        active instanceof Element &&
        rowIds.some((id) =>
          document.querySelector(`[data-item="${id}"],[data-group="${id}"]`)?.contains(active),
        );
      const target = row !== undefined ? nextFocus(rowIds, now.current.leaving) : null;
      if (row !== undefined) {
        setPinned((p) => (p !== null && rowIds.includes(p) ? null : p));
        setHot((h) => (h !== null && rowIds.includes(h) ? null : h));
      }
      timers.current.push(
        setTimeout(() => {
          setGone((n) => new Set([...n, ...ids]));
          setLeaving((n) => new Set([...n].filter((id) => !ids.includes(id))));
          timers.current.push(
            setTimeout(() => settleFocus(target, inRow || row !== undefined, focusQuiet), 0),
          );
        }, LEAVE_MS),
      );
      void quietRefresh();
    },
    [quietRefresh, focusQuiet],
  );

  const readMore = useCallback(async () => {
    if (reading.current) return;
    reading.current = true;
    setMoreNote(false);
    try {
      const seenKeys = new Set(
        now.current.lines.filter((l) => !now.current.gone.has(l.id)).map(rowKey),
      );
      let found = false;
      let rest = true;
      for (let i = 0; i < MORE_READS && !found && rest; i++) {
        const res = await now.current.list.fetchNextPage();
        if (res.isError) return;
        rest = res.hasNextPage;
        for (const p of res.data?.pages ?? []) {
          for (const l of p.items) {
            if (!now.current.gone.has(l.id) && !seenKeys.has(rowKey(l))) found = true;
          }
        }
      }
      if (!found && rest) setMoreNote(true);
    } finally {
      reading.current = false;
    }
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
      if (made.has(gid)) continue;
      made.add(gid);
      const mine = lines.filter((l) => l.group_id === gid && !gone.has(l.id));
      if ((mine.length > 0 || (data?.group.open ?? 0) > 0) && data?.group.open !== 0) {
        // One clash alone is a row of its own: a group of one adds nothing.
        const alone =
          mine.length === 1 && data?.group.open === 1 && data.group.state === "open" && mine[0];
        out.push(
          alone
            ? { type: "line", line: alone }
            : { type: "group", id: gid, slug: slugOf, lines: mine },
        );
      }
    }
    return out;
  })();

  // What is open: a folded group counts its open count from the group read, not its loaded lines.
  const shown = rows.reduce(
    (n, r) => n + (r.type === "line" ? 1 : (groups.get(r.id)?.group.open ?? r.lines.length)),
    0,
  );
  const more = list.hasNextPage;
  // The service's own number for this list: the first page, or the newer read after a decision.
  // Only what is still held in the browser (not yet sent, or sending) is taken off, counted once
  // from the hold set: a held group by its full size as the service gave it, a held line by one.
  const heldKeys = useHeldKeys();
  const firstTotal = list.data?.pages[0]?.total;
  const serviceTotal =
    latest !== null && latest.key === filterKey && latest.at > (list.dataUpdatedAt ?? 0)
      ? latest.total
      : firstTotal;
  let heldLines = 0;
  if (serviceTotal !== undefined && heldKeys.size > 0) {
    const inGroup = new Set<string>();
    for (const [gid, data] of groups) {
      if (!heldKeys.has(`group:${gid}`)) continue;
      const mine = lines.filter((l) => l.group_id === gid);
      if (mine.length === 0) continue;
      for (const l of mine) inGroup.add(l.id);
      heldLines += data?.group.open ?? mine.length;
    }
    for (const l of lines) {
      if (!inGroup.has(l.id) && heldKeys.has(`item:${l.id}`)) heldLines += 1;
    }
  }
  // A clash with nothing to compare waits on no decision of the reader's: it is not counted (BEK1).
  const blindLines = lines.filter((l) => isBlindClash(l) && !l.group_id).length;
  const total =
    serviceTotal === undefined ? undefined : Math.max(0, serviceTotal - heldLines - blindLines);
  const opened = pinned ?? hot;
  const wanted = search.is;
  const rowIdsNow = rows.map((r) => (r.type === "line" ? r.line.id : r.id)).join(",");
  // Once the first page is here, the line the address names is pinned (if it is a line or group on it).
  useEffect(() => {
    if (restored || !list.data) return;
    if (wanted && rowIdsNow.split(",").includes(wanted)) setPinned(wanted);
    setRestored(true);
  }, [restored, list.data, wanted, rowIdsNow]);
  // After that, the address follows the pin.
  useEffect(() => {
    if (!restored || pinned === (wanted ?? null)) return;
    void navigate({
      to: ".",
      replace: true,
      search: ((prev: Record<string, unknown>) => ({
        ...prev,
        is: pinned ?? undefined,
      })) as never,
    });
  }, [restored, pinned, wanted, navigate]);
  now.current.opened = opened;

  // No empty list over a "more": read on until something is there.
  useEffect(() => {
    if (list.data && shown === 0 && more && !list.isFetching) void readMore();
  }, [list.data, shown, more, list.isFetching, readMore]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      const open = now.current.opened;
      setPinned(null);
      setHot(null);
      // Esc from inside an open line returns to that line.
      const row = open
        ? document.querySelector(`[data-item="${open}"],[data-group="${open}"]`)
        : null;
      const active = document.activeElement;
      if (row && active instanceof Element && row.contains(active) && active.closest("button")) {
        const head = row.querySelector<HTMLElement>(":scope > button");
        if (head && head !== active) focusQuiet(head);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [focusQuiet]);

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

  // Past 30 rows (a clash group is one row) the list folds into one head for each kind and area, with the count it holds.
  const folded = rows.length > GROUP_PAST;
  const buckets = (() => {
    const out: { key: string; kind: string; name: string; n: number; rows: Row[] }[] = [];
    const by = new Map<string, (typeof out)[number]>();
    for (const row of rows) {
      const key = row.type === "line" ? `${row.line.kind}|${groupName(row.line)}` : "clash|";
      const name = row.type === "line" ? groupName(row.line) : FILTER_WORD.clash;
      const n = row.type === "line" ? 1 : (groups.get(row.id)?.group.open ?? row.lines.length);
      const found = by.get(key);
      if (found) {
        found.n += n;
        found.rows.push(row);
      } else {
        const made = {
          key,
          kind: row.type === "line" ? row.line.kind : "clash",
          name,
          n,
          rows: [row],
        };
        by.set(key, made);
        out.push(made);
      }
    }
    return out;
  })();
  // What a head's count says. All read: the loaded count. More to read: the service's total when the list is of one
  // kind and this head is that kind's only area; else "en az N", as more may come on the next page.
  const headCount = (b: (typeof buckets)[number]): string => {
    const n = b.n.toLocaleString("tr-TR");
    if (!more) return n;
    const alone = buckets.filter((x) => x.kind === b.kind).length === 1;
    if (kind === b.kind && alone && total !== undefined && total >= b.n) {
      return total.toLocaleString("tr-TR");
    }
    return W.atLeast(n);
  };
  // A line the address or the keys open sits in a head that is open.
  const openedKey = pinned ?? hot;
  useEffect(() => {
    if (!folded || openedKey === null) return;
    const b = buckets.find((x) =>
      x.rows.some((r) => (r.type === "line" ? r.line.id : r.id) === openedKey),
    );
    if (b && !unfolded.has(b.key)) setUnfolded((u) => new Set([...u, b.key]));
  });

  const renderRow = (row: Row) =>
    row.type === "line" ? (
      <Item
        key={row.line.id}
        line={row.line}
        open={opened === row.line.id}
        pinned={pinned === row.line.id}
        dim={opened !== null && opened !== row.line.id}
        leaving={leaving.has(row.line.id)}
        onPoint={setHot}
        onPin={pin}
        onGone={(id, said) => leave([id], said, id)}
      />
    ) : (
      <ClashGroup
        key={row.id}
        slug={row.slug}
        groupId={row.id}
        data={groups.get(row.id)}
        loaded={row.lines}
        open={opened === row.id}
        pinned={pinned === row.id}
        dim={opened !== null && opened !== row.id}
        leaving={row.lines.every((l) => leaving.has(l.id))}
        gone={gone}
        onPoint={setHot}
        onPin={pin}
        onGone={(id, said) => leave([id], said)}
        onGroupDecided={(gid, kept, others) => {
          const keep = new Set(kept.map((k) => k.id));
          const closing = lines
            .filter((l) => l.group_id === gid && !keep.has(l.id))
            .map((l) => l.id);
          if (kept.length + others === 0) {
            leave(closing, undefined, gid);
            return;
          }
          // The service left some lines open (taken out, or facts the person wrote): the group
          // stays one line, now decided, and those lines are decided one by one inside it.
          setNotice(others > 0 ? W.othersOwn(others) : null);
          setPinned((p) => (p === gid ? null : p));
          setHot((h) => (h === gid ? null : h));
          focusQuiet(document.querySelector<HTMLElement>(`[data-group="${gid}"] > button`));
          setGone((n) => new Set([...n, ...closing]));
          void quietRefresh();
        }}
        onGroupConflict={() => {
          // Someone else decided it first: the group read comes again and shows what is still open.
          setNotice(refusal("already_decided"));
          void quietRefresh();
        }}
      />
    );

  const brainName = lines.find((l) => l.brain?.slug === slug)?.brain?.name ?? slug;
  const failed = list.isError && !list.data;
  // The queue answers an unknown Brain with the same error as a bad page, so the Brain is read to tell
  // them apart: a retry cannot help a Brain that is not there.
  const brainRead = useAsked({ ...brainQuery(slug ?? "-"), enabled: failed && slug !== undefined });
  const noBrain = brainRead.code === "not_found";
  // Until the Brain read answers, nothing says whether a retry could help: no retry is shown yet.
  const tellingApart =
    failed && slug !== undefined && brainRead.data === undefined && brainRead.asking;

  return (
    <div data-middle="" className={`${middle} grid gap-gutter px-gutter pt-4 pb-12 desk:pt-gutter`}>
      <div className="grid gap-2">
        <H1 className="text-title leading-[1.1] font-medium tracking-[-0.01em]">
          {list.data ? heading(Math.max(0, shown - blindLines), more, total) : "Bugün"}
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
      {failed && slug !== undefined && noBrain ? (
        <div className="grid max-w-[560px] justify-items-start gap-3">
          <p role="alert" className="font-medium">
            Bu Beyin yok.
          </p>
          <button
            type="button"
            className={button()}
            onClick={() => (brain ? void navigate({ to: "/brains" }) : clearBrain())}
          >
            Tüm Beyinler
          </button>
        </div>
      ) : tellingApart ? (
        <Loading />
      ) : failed ? (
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
            {folded
              ? buckets.map((b) => (
                  <li key={b.key} className="border-t border-grey-2 first:border-t-0">
                    <button
                      type="button"
                      aria-expanded={unfolded.has(b.key)}
                      className="grid h-12 w-full cursor-pointer grid-cols-[11px_minmax(0,1fr)] items-center gap-x-4 px-pad text-left -outline-offset-2 outline-paper focus-visible:outline-2"
                      onClick={() =>
                        setUnfolded((u) => {
                          const next = new Set(u);
                          if (!next.delete(b.key)) next.add(b.key);
                          return next;
                        })
                      }
                    >
                      <i aria-hidden="true" className="block size-square flex-none bg-grey-3" />
                      <span className="flex min-w-0 items-baseline gap-3">
                        <span className="truncate font-medium">{b.name}</span>
                        <span className="num flex-none text-grey-5">{headCount(b)}</span>
                      </span>
                    </button>
                    {unfolded.has(b.key) && <ul>{b.rows.map(renderRow)}</ul>}
                  </li>
                ))
              : rows.map(renderRow)}
          </ul>
          {more && (
            <div className="pt-gutter">
              <button
                type="button"
                disabled={list.isFetchingNextPage}
                className="lbl-plain inline-flex h-7 cursor-pointer items-center border border-grey-2 px-2.5 text-paper hover:bg-grey-2 disabled:cursor-default disabled:text-grey-5"
                onClick={() => void readMore()}
              >
                {list.isFetchingNextPage ? W.moreLoading : W.more}
              </button>
              {moreNote && (
                <p role="status" className="pt-2 leading-normal text-grey-6">
                  {W.moreNone}
                </p>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
