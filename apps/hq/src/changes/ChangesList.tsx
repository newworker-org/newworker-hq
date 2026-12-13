// "Değişiklikler": the Brain's change sets, newest first, 50 a page by `before` (the made_at of the last one).
// Each is a card at rest; Geri al stands on it while its 30 days last.

import { useInfiniteQuery } from "@tanstack/react-query";
import { useEffect } from "react";
import { api } from "../api/client.js";
import { ChangeCard } from "./ChangeCard.js";
import { W } from "./words.js";

const PAGE = 50;
/** Opened from a file with none of its changes in view: at most this many pages are read by themselves. */
export const FILE_PAGES = 5;

export function ChangesList({ slug, recordId }: { slug: string; recordId?: string }) {
  const pages = useInfiniteQuery({
    queryKey: ["changes", slug, "list"],
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) =>
      api.changes(slug, { limit: PAGE, ...(pageParam === undefined ? {} : { before: pageParam }) }),
    // The reply has no cursor: a full page may have more after it, keyed by its last made_at.
    getNextPageParam: (last) => (last.sets.length === PAGE ? last.sets.at(-1)?.made_at : undefined),
  });
  const all = pages.data?.pages.flatMap((p) => p.sets) ?? [];
  // Opened from a file: that file's changes only (a removal, a move, a new version of it, or of the file it replaced).
  const sets =
    recordId === undefined
      ? all
      : all.filter((s) => s.record_id === recordId || s.new_record_id === recordId);
  // Opened from a file whose changes are older than the pages read: the next page is read by itself, up to
  // FILE_PAGES, so the heading never stands over an empty list (SW3 review, finding 7).
  const read = pages.data?.pages.length ?? 0;
  const seeking =
    recordId !== undefined &&
    sets.length === 0 &&
    pages.hasNextPage &&
    !pages.isError &&
    read < FILE_PAGES;
  const { fetchNextPage, isFetchingNextPage } = pages;
  // Asked again after each page that arrived (`read`): a page can arrive without a render that shows it fetching.
  useEffect(() => {
    if (seeking && !isFetchingNextPage && read > 0) void fetchNextPage();
  }, [seeking, isFetchingNextPage, fetchNextPage, read]);
  if (pages.isError && sets.length === 0)
    return (
      <p className="text-grey-6">
        {W.readFailed}{" "}
        <button type="button" className="underline" onClick={() => void pages.refetch()}>
          {W.again}
        </button>
      </p>
    );
  if (pages.isPending || seeking) return <p className="text-grey-6">{W.reading}</p>;
  if (sets.length === 0 && (!pages.hasNextPage || recordId !== undefined))
    return <p className="text-grey-6">{recordId === undefined ? W.noChanges : W.noneForFile}</p>;
  return (
    <div className="grid gap-4">
      {recordId !== undefined && <p className="lbl text-grey-5">{W.forFile}</p>}
      <ul aria-label={W.changes} className="grid gap-4">
        {sets.map((s) => (
          <li key={s.id} className="border-t border-grey-2 pt-3">
            <ChangeCard slug={slug} id={s.id} rest set={s} />
          </li>
        ))}
      </ul>
      {pages.hasNextPage && (
        <button
          type="button"
          disabled={pages.isFetchingNextPage}
          onClick={() => void pages.fetchNextPage()}
          className="lbl-plain h-7 w-fit border border-grey-2 px-2.5 hover:bg-grey-2"
        >
          {W.more}
        </button>
      )}
    </div>
  );
}
