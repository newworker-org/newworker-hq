// "Ekle": the panel that takes files and a folder into a Brain and shows each file on its four
// steps (Geldi, Okundu, Ayrıldı, Anlaşıldı). It sits on the Map, at the right. Its state is the
// hook's (useUpload), so it stays while the panel is shut.

import type { batchView } from "@hq/contracts";
import { useQuery } from "@tanstack/react-query";
import { Link, useRouter } from "@tanstack/react-router";
import { X } from "lucide-react";
import { type ReactNode, useRef } from "react";
import type { z } from "zod";
import { api } from "../api/client.js";
import { batchesQuery, useAsked } from "../api/queries.js";
import { useLiveState } from "../shell/liveFeed.js";
import { useBrainWait } from "../shell/wait.js";
import { button } from "../ui/bits.js";
import { Alive } from "./Alive.js";
import { fromList } from "./collect.js";
import { dropWords, HALF_DONE, halfDone } from "./drops.js";
import { Preflight } from "./Preflight.js";
import { Storage } from "./Storage.js";
import { STEPS, type WaitIn, whereIs } from "./steps.js";
import { type Item, stoppable, type Upload } from "./useUpload.js";

type BatchView = z.infer<typeof batchView>;

/** A link to a drop's review. Where the panel stands with no router (a test), it is a plain link. */
function ReviewLink({
  slug,
  batch,
  children,
}: {
  slug: string;
  batch: string;
  children: ReactNode;
}) {
  const router = useRouter({ warn: false });
  const className = "cursor-pointer text-paper underline hover:text-grey-6";
  if (!router) {
    return (
      <a className={className} href={`/brains/${slug}/uploads/${batch}`}>
        {children}
      </a>
    );
  }
  return (
    <Link className={className} to="/brains/$slug/uploads/$batch" params={{ slug, batch }}>
      {children}
    </Link>
  );
}

/** "7 Ara 11:21 · Fatura 1.pdf ve 43 dosya": when, the first file, and how many more. */
function DropName({ slug, batch }: { slug: string; batch: BatchView }) {
  const first = useQuery({
    queryKey: ["brains", slug, "batch-first", batch.id],
    queryFn: () => api.files(slug, batch.id, undefined, { limit: 1 }),
    staleTime: 60_000,
  });
  // A drop whose sending stopped (a reload or a closed tab cut it) and has not moved since: "Yarım kaldı".
  const read = useQuery({
    queryKey: ["brains", slug, "batch-half", batch.id],
    queryFn: () => api.batch(slug, batch.id),
    staleTime: 60_000,
  });
  const half =
    read.data !== undefined &&
    halfDone(read.data.settled, read.data.counts, batch.made_at, Date.now());
  return (
    <>
      {dropWords(batch.made_at, first.data?.files[0]?.name, batch.files)}
      {half ? ` · ${HALF_DONE}` : ""}
    </>
  );
}

/** With no drop in hand: the Brain's last 5 drops, each a link to its review. */
function LastDrops({ slug }: { slug: string }) {
  const asked = useAsked(batchesQuery(slug, 5));
  const list = asked.data?.batches ?? [];
  if (list.length === 0) return null;
  return (
    <div className="border-t border-grey-2 px-3 py-3">
      <p className="lbl pb-2 text-grey-5">SON YÜKLEMELER</p>
      <ul className="grid gap-1.5">
        {list.map((b) => (
          <li key={b.id} className="flex items-baseline justify-between gap-3">
            <ReviewLink slug={slug} batch={b.id}>
              <DropName slug={slug} batch={b} />
            </ReviewLink>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** How many lines the list draws before it says "…ve N dosya daha" (design/README.md, section 7). */
export const SHOWN = 50;

function Steps({ item, stalled, wait }: { item: Item; stalled: boolean; wait: WaitIn }) {
  const at = whereIs(item, stalled, wait);
  return (
    <ol aria-label="Adımlar" className="mt-1.5 flex gap-3">
      {STEPS.map((name, n) => {
        const done = n < at.done;
        const now = at.working === n;
        return (
          <li
            key={name}
            data-step={name}
            data-state={done ? "done" : now ? "now" : "next"}
            className={`flex items-center gap-1.5 text-[12px] ${done ? "text-paper" : "text-grey-5"}`}
          >
            {now ? (
              <Alive className="live-blink" />
            ) : (
              <span
                aria-hidden="true"
                className={`block size-[9px] flex-none ${done ? "bg-paper" : "border border-grey-4"}`}
              />
            )}
            {name}
            <span className="sr-only">{done ? ": tamam" : now ? ": şimdi" : ": sırada"}</span>
          </li>
        );
      })}
    </ol>
  );
}

function Line({
  item,
  retry,
  stop,
  stalled,
  wait,
}: {
  item: Item;
  retry: () => void;
  stop: () => void;
  stalled: boolean;
  wait: WaitIn;
}) {
  const at = whereIs(item, stalled, wait);
  return (
    <li data-file={item.name} className="border-t border-grey-2 px-3 py-2.5 first:border-t-0">
      <div className="flex items-baseline justify-between gap-3">
        <span
          className="min-w-0 truncate text-[13px]"
          title={item.path ? `${item.path}/${item.name}` : item.name}
        >
          {item.name}
        </span>
        {item.path !== "" && (
          <span className="max-w-[45%] flex-none truncate text-[12px] text-grey-5">
            {item.path}
          </span>
        )}
        {stoppable(item) && item.telling !== true && (
          <button
            type="button"
            aria-label={`Durdur: ${item.name}`}
            className="flex-none cursor-pointer text-[12px] text-paper hover:text-grey-6"
            onClick={stop}
          >
            Durdur
          </button>
        )}
      </div>
      {!at.stopped || at.done > 0 ? <Steps item={item} stalled={stalled} wait={wait} /> : null}
      {item.phase === "sending" && item.parts !== undefined && (
        <progress
          aria-label="Parçalar"
          aria-valuemin={0}
          aria-valuemax={item.parts.total}
          aria-valuenow={item.parts.done}
          aria-valuetext={`${item.parts.done} / ${item.parts.total} parça`}
          value={item.parts.done}
          max={item.parts.total}
          className="mt-1.5 block h-[3px] w-full appearance-none bg-grey-2 [&::-moz-progress-bar]:bg-paper [&::-webkit-progress-bar]:bg-grey-2 [&::-webkit-progress-value]:bg-paper"
        />
      )}
      {at.note !== null && (
        <p
          className={`mt-1.5 flex items-center gap-2 text-[12px] ${at.needsYou ? "text-paper" : "text-grey-6"}`}
        >
          {at.needsYou && <Alive />}
          {at.note}
          {at.retry && (
            <button type="button" className={`${button()} ml-auto`} onClick={retry}>
              TEKRAR DENE
            </button>
          )}
        </p>
      )}
    </li>
  );
}

export function EklePanel({
  upload,
  name,
  slug,
  onClose,
}: {
  upload: Upload;
  name: string;
  /** The Brain's slug, for the link to a drop's review. */
  slug: string;
  onClose: () => void;
}) {
  const files = useRef<HTMLInputElement>(null);
  const folder = useRef<HTMLInputElement>(null);
  const { items } = upload;
  const here = useBrainWait(slug);
  // Before the feed has answered once nothing is known: a file shows as working, as before.
  const live = useLiveState();
  const unknown = live.steps === undefined && live.failed === null;
  const wait: WaitIn = { working: here.running || unknown, reason: here.reason };
  const failed = items.filter((i) => i.phase === "failed").length;
  // Files the Brain already had, still being told to it: Durdur stops them, Temizle waits for them.
  const telling = items.filter((i) => i.telling === true).length;
  // What needs a person comes first, so it is never lost below the 50th line.
  const urgent = (i: Item) =>
    i.phase === "failed" || i.phase === "refused" || i.line?.state === "needs_you" ? 0 : 1;
  const shown = [...items].sort((x, y) => urgent(x) - urgent(y)).slice(0, SHOWN);
  const finished = Math.max(items.filter((i) => i.line?.state === "read").length, upload.read);
  const picked = (list: FileList | null, input: HTMLInputElement | null) => {
    const found = fromList(list);
    upload.plan(found.picked, found.hidden);
    if (input) input.value = "";
  };
  return (
    <section
      aria-label="Ekle"
      className="absolute top-3 right-gutter z-20 flex max-h-[calc(100%-132px)] w-[min(380px,calc(100%-32px))] flex-col border border-grey-3 bg-grey-1"
    >
      <header className="flex items-center justify-between gap-3 border-b border-grey-2 px-3 py-2">
        <h2 className="text-[14px] font-medium">Ekle · {name}</h2>
        <button
          type="button"
          aria-label="Kapat"
          onClick={onClose}
          className="flex size-7 cursor-pointer items-center justify-center text-grey-5 hover:bg-grey-2 hover:text-paper"
        >
          <X size={14} aria-hidden="true" />
        </button>
      </header>
      <Storage slug={slug} />
      <div className="grid gap-2 px-3 py-3">
        <p className="leading-normal text-grey-6">
          Dosyaları ya da bir klasörü haritaya bırak. Her dosya dört adımdan geçer.
        </p>
        <div className="flex gap-2">
          <button type="button" className={button(true)} onClick={() => files.current?.click()}>
            DOSYA SEÇ
          </button>
          <button type="button" className={button()} onClick={() => folder.current?.click()}>
            KLASÖR SEÇ
          </button>
          <input
            ref={files}
            type="file"
            multiple
            hidden
            aria-label="Dosya seç"
            onChange={(e) => picked(e.target.files, files.current)}
          />
          <input
            ref={folder}
            type="file"
            multiple
            hidden
            aria-label="Klasör seç"
            // biome-ignore lint/suspicious/noExplicitAny: webkitdirectory is not in React's types
            {...({ webkitdirectory: "" } as any)}
            onChange={(e) => picked(e.target.files, folder.current)}
          />
        </div>
      </div>
      {upload.planned && (
        <Preflight
          plan={upload.planned}
          onStart={upload.start}
          onCancel={upload.cancel}
          onTakeOut={upload.takeOut}
          onTakeOutFolder={upload.takeOutFolder}
        />
      )}
      {upload.nothing !== null && !upload.planned && (
        <p role="status" className="border-t border-grey-2 px-3 py-2 text-[13px] text-grey-6">
          {upload.nothing}
        </p>
      )}
      {upload.lastBatch === null && !upload.planned && <LastDrops slug={slug} />}
      {items.length > 0 && !upload.planned && upload.lastBatch !== null && (
        <p className="border-t border-grey-2 px-3 py-2 text-[13px]">
          <ReviewLink slug={slug} batch={upload.lastBatch}>
            Bu yükleme Beyne ne kattı
          </ReviewLink>
        </p>
      )}
      {items.length > 0 && (
        <>
          <div className="flex items-center justify-between gap-3 border-t border-grey-2 px-3 py-2 text-[12px] text-grey-6">
            <span role="status">
              <b className="font-medium text-paper">{items.length}</b> dosya ·{" "}
              <b className="font-medium text-paper">{finished}</b> anlaşıldı
              {upload.claims > 0 && (
                <>
                  {" · "}
                  <b className="font-medium text-paper">{upload.claims}</b> bilgi
                </>
              )}
              {upload.hidden > 0 && ` · ${upload.hidden} gizli dosya atlandı`}
              {telling > 0 && ` · ${telling} dosya Beyne bildiriliyor, Temizle bunu bekler`}
            </span>
            {items.some(stoppable) && (
              <button
                type="button"
                className="cursor-pointer text-paper hover:text-grey-6"
                onClick={() => upload.stop()}
              >
                Durdur
              </button>
            )}
            {failed > 1 && (
              <button
                type="button"
                className="cursor-pointer text-paper hover:text-grey-6"
                onClick={upload.retryAll}
              >
                Tümünü tekrar dene ({failed})
              </button>
            )}
            {upload.stalled && (
              <button
                type="button"
                className="cursor-pointer text-paper hover:text-grey-6"
                onClick={upload.refresh}
              >
                Yenile
              </button>
            )}
            {!upload.moving && (
              <button
                type="button"
                className="cursor-pointer text-grey-5 hover:text-paper"
                onClick={upload.clear}
              >
                Temizle
              </button>
            )}
          </div>
          <ul aria-label="Dosyalar" className="min-h-0 overflow-y-auto">
            {shown.map((item) => (
              <Line
                key={item.key}
                item={item}
                stalled={upload.stalled}
                wait={wait}
                retry={() => upload.retry(item.key)}
                stop={() => upload.stop(item.key)}
              />
            ))}
            {items.length > SHOWN && (
              <li className="border-t border-grey-2 px-3 py-2.5 text-[12px] text-grey-5">
                …ve {items.length - SHOWN} dosya daha
              </li>
            )}
          </ul>
        </>
      )}
    </section>
  );
}
