// The full list of a set: 200 lines a page by `next`, every row one fixed height, and a fact is read only
// when its row has been on the screen. A set of 2,000 lines draws 2,000 empty rows and reads what is looked at.

import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { api } from "../api/client.js";
import { claimQuery } from "../api/queries.js";
import { readDates } from "../ui/read-dates.js";
import { W } from "./words.js";

const PAGE = 200;
/** Every row is this tall (h-16), so the window is found by arithmetic. */
export const ROW_PX = 64;
const VIEW_PX = 416;
const OVER = 6;
/** A row's facts are read only after the window has stood still this long: a fling reads nothing it passes. */
export const SETTLE = { ms: 150 };

function Side({
  slug,
  id,
  on,
  none,
}: {
  slug: string;
  id: string | null;
  on: boolean;
  none: string;
}) {
  const read = useQuery({ ...claimQuery(slug, id ?? ""), enabled: on && id !== null });
  if (id === null) return <span className="text-grey-5">{none}</span>;
  if (read.isError) return <span className="text-grey-5">{W.readFailed}</span>;
  return <span>{readDates(read.data?.claim.body ?? "")}</span>;
}

/** The room of the rows that are not drawn, so the scroll bar is the size of the whole list. A size is an
 * attribute here: the app sets no inline style (look.test.ts). */
function Space({ rows }: { rows: number }) {
  if (rows <= 0) return null;
  return (
    <li aria-hidden="true" className="block">
      <svg
        aria-hidden="true"
        focusable="false"
        width="1"
        height={rows * ROW_PX}
        className="block"
      />
    </li>
  );
}

function Row({
  slug,
  line,
  at,
  of,
  read,
  chosen,
  onChoose,
}: {
  slug: string;
  line: { n: number; claim_id: string; new_claim_id: string | null; action: string };
  at: number;
  of: number;
  /** The row has stood in the window for a moment: its facts are read. */
  read: boolean;
  chosen: boolean;
  onChoose: () => void;
}) {
  // A row is a press: it shows its whole fact (two lines are all the row holds) under the list.
  return (
    <li
      data-line={line.n}
      aria-posinset={at}
      aria-setsize={of}
      className="h-16 border-t border-grey-2"
    >
      <button
        type="button"
        aria-pressed={chosen}
        onClick={onChoose}
        className={`grid h-full w-full cursor-pointer grid-cols-[2.5rem_minmax(0,1fr)_minmax(0,1fr)] items-start gap-2 overflow-hidden py-1.5 text-left text-name leading-snug ${chosen ? "bg-grey-2" : ""}`}
      >
        <span className="num text-grey-5">{line.n}</span>
        <span className="line-clamp-2 break-words text-grey-6">
          <Side slug={slug} id={line.claim_id} on={read} none="" />
        </span>
        <span className="line-clamp-2 break-words">
          <Side slug={slug} id={line.new_claim_id} on={read} none={W.nothingAfter} />
        </span>
      </button>
    </li>
  );
}

export function ChangeLines({ slug, id, total }: { slug: string; id: string; total?: number }) {
  const pages = useInfiniteQuery({
    queryKey: ["changes", slug, "lines", id],
    initialPageParam: 0,
    queryFn: ({ pageParam }) => api.changeLines(slug, id, pageParam, PAGE),
    getNextPageParam: (last) => last.next,
  });
  const lines = pages.data?.pages.flatMap((p) => p.lines) ?? [];
  const box = useRef<HTMLUListElement>(null);
  const [top, setTop] = useState(0);
  const [chosen, setChosen] = useState<number | null>(null);
  const [height, setHeight] = useState(VIEW_PX);
  // Where the window stood when it last stopped; nothing is read before that.
  const [still, setStill] = useState<number | null>(null);
  useEffect(() => {
    const timer = setTimeout(() => setStill(top), SETTLE.ms);
    return () => clearTimeout(timer);
  }, [top]);
  const chosenLine = lines.find((l) => l.n === chosen);
  const first = Math.floor(top / ROW_PX);
  const last = Math.ceil((top + height) / ROW_PX);
  const from = Math.max(0, first - OVER);
  const to = Math.min(lines.length, last + OVER);
  const readFrom = still === null ? 0 : Math.floor(still / ROW_PX);
  const readTo = still === null ? -1 : Math.ceil((still + height) / ROW_PX);
  const { hasNextPage, isFetchingNextPage, fetchNextPage } = pages;
  // The next page is read when the window comes near the end of what is loaded.
  useEffect(() => {
    if (hasNextPage && !isFetchingNextPage && last + 3 * OVER >= lines.length) void fetchNextPage();
  }, [hasNextPage, isFetchingNextPage, fetchNextPage, last, lines.length]);
  if (pages.isError && lines.length === 0)
    return (
      <p className="text-grey-6">
        {W.readFailed}{" "}
        <button type="button" className="underline" onClick={() => void pages.refetch()}>
          {W.again}
        </button>
      </p>
    );
  return (
    <div className="grid gap-1">
      <div className="grid grid-cols-[2.5rem_minmax(0,1fr)_minmax(0,1fr)] gap-2 text-num text-grey-5">
        <span />
        <span>{W.before}</span>
        <span>{W.after}</span>
      </div>
      <ul
        ref={box}
        // biome-ignore lint/a11y/noNoninteractiveTabindex: a scroll box must take the focus, or a keyboard cannot scroll it in every browser
        tabIndex={0}
        aria-label={W.list}
        onScroll={(e) => {
          setTop(e.currentTarget.scrollTop);
          setHeight(e.currentTarget.clientHeight || VIEW_PX);
        }}
        className="max-h-[26rem] overflow-y-auto overflow-x-hidden"
      >
        <Space rows={from} />
        {lines.slice(from, to).map((l, i) => (
          <Row
            key={l.n}
            slug={slug}
            line={l}
            at={from + i + 1}
            of={total ?? lines.length}
            read={from + i >= readFrom && from + i < readTo}
            chosen={chosen === l.n}
            onChoose={() => setChosen(chosen === l.n ? null : l.n)}
          />
        ))}
        <Space rows={lines.length - to} />
      </ul>
      {chosenLine !== undefined && (
        <fieldset
          aria-label={W.whole}
          className="grid grid-cols-2 gap-2 border border-grey-3 p-2.5 text-name leading-normal"
        >
          <p className="min-w-0 break-words text-grey-6">
            <Side slug={slug} id={chosenLine.claim_id} on none="" />
          </p>
          <p className="min-w-0 break-words">
            <Side slug={slug} id={chosenLine.new_claim_id} on none={W.nothingAfter} />
          </p>
        </fieldset>
      )}
      {pages.hasNextPage && (
        <button
          type="button"
          disabled={pages.isFetchingNextPage}
          onClick={() => void pages.fetchNextPage()}
          className="lbl-plain h-7 w-fit border border-grey-2 px-2.5 hover:bg-grey-2"
        >
          {W.moreLines}
        </button>
      )}
    </div>
  );
}
