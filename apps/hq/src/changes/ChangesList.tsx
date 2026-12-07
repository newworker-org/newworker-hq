// "Değişiklikler": the Brain's change sets, newest first, 50 a page by `before` (the made_at of the last one).
// Each is a card at rest; Geri al stands on it while its 30 days last.

import { useInfiniteQuery } from "@tanstack/react-query";
import { api } from "../api/client.js";
import { ChangeCard } from "./ChangeCard.js";
import { W } from "./words.js";

const PAGE = 50;

export function ChangesList({ slug }: { slug: string }) {
  const pages = useInfiniteQuery({
    queryKey: ["changes", slug, "list"],
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) =>
      api.changes(slug, { limit: PAGE, ...(pageParam === undefined ? {} : { before: pageParam }) }),
    // The reply has no cursor: a full page may have more after it, keyed by its last made_at.
    getNextPageParam: (last) => (last.sets.length === PAGE ? last.sets.at(-1)?.made_at : undefined),
  });
  const sets = pages.data?.pages.flatMap((p) => p.sets) ?? [];
  if (pages.isError && sets.length === 0)
    return (
      <p className="text-grey-6">
        {W.readFailed}{" "}
        <button type="button" className="underline" onClick={() => void pages.refetch()}>
          {W.again}
        </button>
      </p>
    );
  if (pages.isPending) return <p className="text-grey-6">{W.reading}</p>;
  if (sets.length === 0) return <p className="text-grey-6">{W.noChanges}</p>;
  return (
    <div className="grid gap-4">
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
          className="lbl h-7 w-fit border border-grey-2 px-2.5 hover:bg-grey-2"
        >
          {W.more}
        </button>
      )}
    </div>
  );
}
