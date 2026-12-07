// Dosyalar: the files of one drop, 50 a page by key (`after`), three filters from the contract. A line opens the
// file's source sheet. B10 puts its file actions at the end of a line through `rowEnd`; without it nothing is drawn there.

import type { fileLine } from "@hq/contracts";
import { useInfiniteQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { useState } from "react";
import type { z } from "zod";
import { api, failureCode } from "../api/client.js";
import { usePanel } from "../shell/panel.js";
import { Failed, Loading } from "../ui/states.js";
import { reasonWords } from "../upload/steps.js";
import { DOC_KIND_WORD, SEEN_WORD, STATE_WORD, W } from "./words.js";

type FileLine = z.infer<typeof fileLine>;
type Filter = "all" | "waiting" | "problems";
export const FILES_PAGE = 50;

const FILTERS: { key: Filter; word: string }[] = [
  { key: "all", word: W.filterAll },
  { key: "waiting", word: W.filterWaiting },
  { key: "problems", word: W.filterProblems },
];

const chip = (on: boolean) =>
  `lbl inline-flex h-7 flex-none cursor-pointer items-center border px-2.5 ${
    on
      ? "border-paper bg-grey-2 text-paper"
      : "border-grey-2 text-grey-5 hover:bg-grey-2"
  }`;

export function Files({
  slug,
  batch,
  rowEnd,
}: {
  slug: string;
  batch: string;
  rowEnd?: (line: FileLine) => ReactNode;
}) {
  const panel = usePanel();
  const [show, setShow] = useState<Filter>("all");
  const list = useInfiniteQuery({
    queryKey: ["brains", slug, "files", batch, show],
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) =>
      api.files(slug, batch, pageParam, { limit: FILES_PAGE, only: show }),
    getNextPageParam: (last) => last.next,
  });
  const seen = new Set<string>();
  const lines: FileLine[] = [];
  for (const page of list.data?.pages ?? []) {
    for (const f of page.files) {
      if (seen.has(f.id)) continue;
      seen.add(f.id);
      lines.push(f);
    }
  }
  return (
    <section aria-label={W.fileList} className="grid gap-3">
      <fieldset aria-label={W.filters} className="flex min-w-0 flex-wrap gap-2">
        {FILTERS.map((f) => (
          <button
            key={f.key}
            type="button"
            aria-pressed={show === f.key}
            className={chip(show === f.key)}
            onClick={() => setShow(f.key)}
          >
            {f.word}
          </button>
        ))}
      </fieldset>
      {list.isError && !list.data ? (
        <Failed
          what={
            failureCode(list.error) === "offline"
              ? W.offline
              : "Dosyalar okunamadı."
          }
          onRetry={() => void list.refetch()}
          retrying={list.isFetching}
        />
      ) : !list.data ? (
        <Loading />
      ) : lines.length === 0 ? (
        <p className="text-grey-6">{W.filesEmpty}</p>
      ) : (
        <ul aria-label={W.fileList} className="border-b border-grey-2">
          {lines.map((f) => {
            const reason = reasonWords(f.reason);
            // A copy the Brain already had: seen at the server, or a `duplicate` the record service found.
            const copy = f.reason === "seen" || f.reason === "duplicate";
            return (
              <li
                key={f.id}
                data-file={f.id}
                className="flex items-stretch border-t border-grey-2"
              >
                <button
                  type="button"
                  onClick={() => panel.open("source", { slug, id: f.id })}
                  className="grid min-w-0 flex-1 cursor-pointer gap-x-3 px-pad py-2 text-left -outline-offset-2 outline-paper hover:bg-grey-1 focus-visible:outline-2 desk:grid-cols-[minmax(0,1fr)_110px_120px_80px]"
                >
                  <span className="truncate font-medium">{f.name}</span>
                  <span className={f.needs_you ? "text-paper" : "text-grey-6"}>
                    {copy
                      ? SEEN_WORD
                      : f.needs_you
                        ? STATE_WORD.needs_you
                        : (STATE_WORD[f.state] ?? f.state)}
                  </span>
                  <span className="truncate text-grey-5">
                    {f.doc_kind ? (DOC_KIND_WORD[f.doc_kind] ?? "Diğer") : ""}
                  </span>
                  <span className="num text-grey-5 desk:text-right">
                    {copy ? "" : `${f.claims.toLocaleString("tr-TR")} bilgi`}
                  </span>
                  {(reason || f.summary) && (
                    <span className="line-clamp-2 text-grey-5 desk:col-span-4">
                      {reason ?? f.summary}
                    </span>
                  )}
                </button>
                {rowEnd?.(f)}
              </li>
            );
          })}
        </ul>
      )}
      {list.hasNextPage && (
        <div>
          <button
            type="button"
            disabled={list.isFetchingNextPage}
            className="lbl inline-flex h-7 cursor-pointer items-center border border-grey-2 px-2.5 text-paper hover:bg-grey-2 disabled:cursor-default disabled:text-grey-5"
            onClick={() => void list.fetchNextPage()}
          >
            {list.isFetchingNextPage ? "Yükleniyor." : W.moreFiles}
          </button>
        </div>
      )}
    </section>
  );
}
