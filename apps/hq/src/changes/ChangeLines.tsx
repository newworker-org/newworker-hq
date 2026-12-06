// The full list of a set: 200 lines a page by `next`, every row one fixed height, and a fact is read only
// when its row has been on the screen. A set of 2,000 lines draws 2,000 empty rows and reads what is looked at.

import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { api } from "../api/client.js";
import { claimQuery } from "../api/queries.js";
import { useInView } from "./useInView.js";
import { W } from "./words.js";

const PAGE = 200;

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
  return <span>{read.data?.claim.body ?? ""}</span>;
}

function Row({
  slug,
  line,
}: {
  slug: string;
  line: { n: number; claim_id: string; new_claim_id: string | null; action: string };
}) {
  const [ref, seen] = useInView<HTMLLIElement>();
  return (
    <li
      ref={ref}
      data-line={line.n}
      className="grid h-16 grid-cols-[2.5rem_minmax(0,1fr)_minmax(0,1fr)] items-start gap-2 overflow-hidden border-t border-grey-2 py-1.5 text-name leading-snug"
    >
      <span className="num text-grey-5">{line.n}</span>
      <span className="line-clamp-2 text-grey-6">
        <Side slug={slug} id={line.claim_id} on={seen} none="" />
      </span>
      <span className="line-clamp-2">
        <Side slug={slug} id={line.new_claim_id} on={seen} none={W.nothingAfter} />
      </span>
    </li>
  );
}

export function ChangeLines({ slug, id }: { slug: string; id: string }) {
  const pages = useInfiniteQuery({
    queryKey: ["changes", slug, "lines", id],
    initialPageParam: 0,
    queryFn: ({ pageParam }) => api.changeLines(slug, id, pageParam, PAGE),
    getNextPageParam: (last) => last.next,
  });
  const lines = pages.data?.pages.flatMap((p) => p.lines) ?? [];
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
      <ul aria-label={W.list} className="max-h-[26rem] overflow-y-auto overflow-x-hidden">
        {lines.map((l) => (
          <Row key={l.n} slug={slug} line={l} />
        ))}
        {pages.hasNextPage && (
          // Keyed by the count: a page that came makes a new mark, and it is watched again.
          <Sentinel
            key={lines.length}
            onSeen={() => !pages.isFetchingNextPage && void pages.fetchNextPage()}
          />
        )}
      </ul>
      {pages.hasNextPage && (
        <button
          type="button"
          disabled={pages.isFetchingNextPage}
          onClick={() => void pages.fetchNextPage()}
          className="lbl h-7 w-fit border border-grey-2 px-2.5 hover:bg-grey-2"
        >
          {W.moreLines}
        </button>
      )}
    </div>
  );
}

/** A thin empty row at the foot of what is loaded: when it comes into view the next page is read. */
function Sentinel({ onSeen }: { onSeen: () => void }) {
  const [ref, seen] = useInView<HTMLLIElement>();
  const go = useRef(onSeen);
  go.current = onSeen;
  useEffect(() => {
    if (seen) go.current();
  }, [seen]);
  return <li ref={ref} aria-hidden="true" className="h-px" />;
}
