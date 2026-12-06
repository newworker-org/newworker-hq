// "Bu yükleme Beyne ne kattı": one page for one drop, the same length at 5 files and at 5,000. One read paints it
// (GET batches/:id): the sentences, the eleven counts, the bars and the ten updates. Only two things are listed,
// Seni bekleyen (at most ten) and the ten updates; everything else is counted. The page opens while the drop still
// runs ("Şimdiye kadar") and reads again until the last edition is frozen. The files are the second tab.

import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate, useParams, useSearch } from "@tanstack/react-router";
import { useRef } from "react";
import { failureCode } from "../api/client.js";
import { batchQuery } from "../api/queries.js";
import { H1, middle, useTitle } from "../ui/bits.js";
import { trDay } from "../ui/dates.js";
import { Failed, Loading } from "../ui/states.js";
import { Alive } from "../upload/Alive.js";
import { Added } from "./Added.js";
import { Changes } from "./Changes.js";
import { n } from "./counts.js";
import { Files } from "./Files.js";
import { Spot } from "./Spot.js";
import { Understood } from "./Understood.js";
import { Waiting } from "./Waiting.js";
import { W } from "./words.js";

/** While the drop runs the page reads every 3 s; a drop that is at rest but has no frozen edition, every 30 s. */
export const FAST_MS = 3000;
export const SLOW_MS = 30_000;
export const SETTLED_FOR_MS = 10 * 60 * 1000;

const two = (x: number) => String(x).padStart(2, "0");
const clock = (iso: string) => {
  const d = new Date(iso);
  return `${two(d.getHours())}:${two(d.getMinutes())}`;
};
const dayOf = (iso: string) => `${trDay(iso)} ${new Date(iso).getFullYear()}`;

export function Review() {
  const { slug, batch } = useParams({ from: "/brains/$slug/uploads/$batch" });
  const { sekme } = useSearch({ from: "/brains/$slug/uploads/$batch" });
  const navigate = useNavigate();
  useTitle(W.title);
  // When the drop was first seen at rest. The query's own timer never overlaps two reads of one query.
  const settledAt = useRef<number | null>(null);
  const read = useQuery({
    ...batchQuery(slug, batch),
    retry: false,
    refetchInterval: (query) => {
      const data = query.state.data;
      if (!data) return false;
      if (data.summary?.frozen) return false;
      if (!data.settled) {
        settledAt.current = null;
        return FAST_MS;
      }
      settledAt.current ??= Date.now();
      return Date.now() - settledAt.current >= SETTLED_FOR_MS ? SLOW_MS : FAST_MS;
    },
  });
  const data = read.data;
  const tab = sekme === "dosyalar" ? "dosyalar" : "ozet";
  const go = (next: "ozet" | "dosyalar") =>
    void navigate({
      to: ".",
      search: (next === "dosyalar" ? { sekme: "dosyalar" } : {}) as never,
      replace: true,
    });

  if (!data) {
    if (read.isError) {
      const code = failureCode(read.error);
      return (
        <div data-middle="" className={`${middle} grid gap-gutter px-gutter pt-4 desk:pt-gutter`}>
          <H1 className="text-title leading-[1.1] font-medium tracking-[-0.01em]">{W.title}</H1>
          <Failed
            what={code === "not_found" ? W.notFound : code === "offline" ? W.offline : W.readFailed}
            onRetry={code === "not_found" ? undefined : () => void read.refetch()}
            retrying={read.isFetching}
          />
        </div>
      );
    }
    return (
      <div data-middle="" className={`${middle} grid gap-gutter px-gutter pt-4 desk:pt-gutter`}>
        <H1 className="text-title leading-[1.1] font-medium tracking-[-0.01em]">{W.title}</H1>
        <Loading />
      </div>
    );
  }

  const { counts, summary, settled } = data;
  const running = !settled || (summary !== null && !summary.frozen);
  const facts = n(counts, "facts");
  const key = batchQuery(slug, batch).queryKey;
  return (
    <div
      data-middle=""
      className={`${middle} flex h-full min-h-0 flex-col px-gutter pt-4 desk:pt-gutter`}
    >
      <div className="grid flex-none gap-2 pb-3">
        <H1 className="text-title leading-[1.1] font-medium tracking-[-0.01em]">{W.title}</H1>
        <div className="flex flex-wrap items-center justify-between gap-x-gutter gap-y-2">
          <div role="tablist" aria-label={W.tabs} className="flex gap-2">
            {(
              [
                ["ozet", W.tabSummary],
                ["dosyalar", W.tabFiles(n(counts, "files"))],
              ] as const
            ).map(([id, word]) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={tab === id}
                className={`lbl inline-flex h-7 cursor-pointer items-center border px-2.5 ${
                  tab === id
                    ? "border-paper bg-grey-2 text-paper"
                    : "border-grey-2 text-grey-5 hover:bg-grey-2"
                }`}
                onClick={() => go(id)}
              >
                {word}
              </button>
            ))}
          </div>
          <p role="status" className="flex flex-wrap items-center gap-x-3 gap-y-1 text-grey-6">
            {running ? (
              <>
                <Alive className="live-blink" />
                <span className="text-paper">{W.soFar}</span>
                {summary && <span className="num">{W.lastSummary(clock(summary.written_at))}</span>}
              </>
            ) : (
              <span className="text-paper">{W.done}</span>
            )}
            <span className="num text-grey-5">{dayOf(data.batch.made_at)}</span>
          </p>
        </div>
        {tab === "ozet" && summary && <Understood slug={slug} summary={summary} />}
        {tab === "ozet" && !summary && running && <p className="text-grey-6">{W.firstFiles}</p>}
        {tab === "ozet" && !summary && !running && facts === 0 && (
          <p className="text-grey-6">
            {W.noFacts}{" "}
            <Link
              to="/brains/$slug/uploads/$batch"
              params={{ slug, batch }}
              search={{ sekme: "dosyalar" }}
              className="text-paper underline"
            >
              {W.tabFiles(n(counts, "files"))}
            </Link>
          </p>
        )}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto pb-12">
        {tab === "ozet" ? (
          <div className="grid gap-gutter">
            <Added slug={slug} counts={counts} />
            <Waiting slug={slug} madeAt={data.batch.made_at} counts={counts} batchKey={key} />
            <Changes slug={slug} summary={summary} counts={counts} />
            <Spot slug={slug} madeAt={data.batch.made_at} counts={counts} batchKey={key} />
          </div>
        ) : (
          <Files slug={slug} batch={batch} />
        )}
      </div>
    </div>
  );
}
