// "Ekle" in the flow window (ui/parts/Flow.tsx): Dosyalar → Kontrol → Okuma → Sonuç. Files and a folder go
// into a Brain; each file shows its four steps (Geldi, Okundu, Ayrıldı, Anlaşıldı). The state is the hook's
// (useUpload) and the queue lives outside React, so the drop goes on while the window is closed or folded.

import type { batchView } from "@hq/contracts";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useRouter } from "@tanstack/react-router";
import { FilePlus2 } from "lucide-react";
import { type DragEvent, type ReactNode, useEffect, useRef, useState } from "react";
import type { z } from "zod";
import { api } from "../api/client.js";
import { batchesQuery, useAsked } from "../api/queries.js";
import { Icon } from "../shell/icons.js";
import { useJobs } from "../shell/jobs.js";
import { useLiveState } from "../shell/liveFeed.js";
import { useOptionalPanel } from "../shell/panel.js";
import { useBrainWait } from "../shell/wait.js";
import { waitingWords } from "../shell/waitWords.js";
import { Button } from "../ui/parts/Button.js";
import {
  Flow,
  FlowFigures,
  type FlowNow,
  type FlowProps,
  type FlowState,
  type FlowStep,
  type PlanNode,
  stuckLine,
  waitLine,
} from "../ui/parts/Flow.js";
import { colourOf } from "../ui/parts/Swatch.js";
import { Alive } from "./Alive.js";
import { fromDrop, fromList } from "./collect.js";
import { dropWords, HALF_DONE, halfDone } from "./drops.js";
import { Preflight } from "./Preflight.js";
import { num, tally } from "./preflight.js";
import { Storage } from "./Storage.js";
import { STEP_GATE, STEP_LINE, STEPS, type WaitIn, whereIs } from "./steps.js";
import { IDLE_MS, type Item, stoppable, type Upload } from "./useUpload.js";

type BatchView = z.infer<typeof batchView>;

/** A link to a drop's review. Where the window stands with no router (a test), it is a plain link. */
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
    <div className="w-full border-t border-grey-2 pt-3">
      <p className="lbl pb-2 text-grey-5">Son yüklemeler</p>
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

/** How many lines the list draws at most before it says "…ve N dosya daha" (design/README.md, section 7). */
export const SHOWN = 50;
/** How many files the window shows before "N dosya daha". */
export const FIRST = 8;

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
            className={`flex items-center gap-1.5 text-num ${done ? "text-paper" : "text-grey-5"}`}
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
    <li data-file={item.name} className="border-t border-grey-2 py-2.5 first:border-t-0">
      <div className="flex items-baseline justify-between gap-3">
        <span
          className="min-w-0 truncate text-name"
          title={item.path ? `${item.path}/${item.name}` : item.name}
        >
          {item.name}
        </span>
        {item.path !== "" && (
          <span className="max-w-[45%] flex-none truncate text-num text-grey-5">{item.path}</span>
        )}
        {stoppable(item) && item.telling !== true && (
          <Button size="S" label="Durdur" onPress={stop} />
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
          className={`mt-1.5 flex items-center gap-2 text-num ${
            at.needsYou ? "text-paper" : unreadable(item) ? "text-risk" : "text-grey-6"
          }`}
        >
          {at.needsYou && <Alive />}
          {at.note}
          {at.retry && (
            <span className="ml-auto">
              <Button size="S" label="Tekrar dene" onPress={retry} />
            </span>
          )}
        </p>
      )}
    </li>
  );
}

/** Minutes since `on` turned true; reads the clock again every 30 s while it is on. */
function useMinutes(on: boolean): number {
  const since = useRef<number | null>(null);
  const [now, setNow] = useState(() => Date.now());
  if (on && since.current === null) since.current = Date.now();
  if (!on) since.current = null;
  useEffect(() => {
    if (!on) return;
    const tick = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(tick);
  }, [on]);
  return since.current === null ? 0 : Math.max(0, Math.floor((now - since.current) / 60_000));
}

const unreadable = (i: Item) =>
  i.phase === "failed" ||
  i.phase === "refused" ||
  i.line?.state === "failed" ||
  i.line?.state === "needs_ocr";

export function EklePanel({
  upload,
  name,
  slug,
  open = true,
  onClose,
  onFold,
}: {
  upload: Upload;
  name: string;
  /** The Brain's slug, for the link to a drop's review. */
  slug: string;
  open?: boolean;
  onClose: () => void;
  /** Closed while the drop runs: the window folds, the drop goes on. Left out, it closes. */
  onFold?: () => void;
}) {
  const files = useRef<HTMLInputElement>(null);
  const folder = useRef<HTMLInputElement>(null);
  const router = useRouter({ warn: false });
  const [hint, setHint] = useState("");
  const [over, setOver] = useState(false);
  const [many, setMany] = useState(false);
  const { items, planned } = upload;
  const here = useBrainWait(slug);
  // Before the feed has answered once nothing is known: a file shows as working, as before.
  const live = useLiveState();
  const jobs = useJobs();
  // A new drop is a new job: the strip asks again at once, so the tile is there to fold into.
  const queries = useQueryClient();
  useEffect(() => {
    if (upload.lastBatch) void queries.invalidateQueries({ queryKey: ["jobs"] });
  }, [upload.lastBatch, queries]);
  const unknown = live.steps === undefined && live.failed === null;
  const wait: WaitIn = { working: here.running || unknown, reason: here.reason };
  const failed = items.filter((i) => i.phase === "failed").length;
  // Files the Brain already had, still being told to it: Durdur stops them; the list is kept for them.
  const telling = items.filter((i) => i.telling === true).length;
  // What needs a person comes first, so it is never lost below the first lines.
  const urgent = (i: Item) =>
    i.phase === "failed" ||
    i.phase === "refused" ||
    i.line?.state === "needs_you" ||
    i.line?.state === "failed" ||
    i.line?.state === "needs_ocr"
      ? 0
      : 1;
  const shown = [...items].sort((x, y) => urgent(x) - urgent(y)).slice(0, many ? SHOWN : FIRST);
  const finished = Math.max(items.filter((i) => i.line?.state === "read").length, upload.read);
  const needs = items.filter((i) => i.line?.state === "needs_you").length;
  const going = items.length > 0 && (upload.moving || upload.stalled);
  // The page itself still hashes or sends: nothing waits on the Brain yet.
  const sending = items.some(
    (i) => i.phase === "hashing" || i.phase === "sending" || i.phase === "waiting",
  );
  const waiting = going && !upload.stalled && !sending && !wait.working;
  const waited = useMinutes(waiting);
  // The page stops asking after IDLE_MS without a change: the drop stood still that long already.
  const stalledFor = useMinutes(going && upload.stalled) + Math.round(IDLE_MS / 60_000);
  const t = planned ? tally(planned.files) : null;
  const ready = planned?.step === "ready";
  const nothingNew = ready && t !== null && t.total > 0 && t.seen === t.total;
  // "Already there" leaves a next step (G0, 12 Dec): the file as the Brain holds it, in the side panel.
  const panel = useOptionalPanel();
  const openInBrain = (record: string) => {
    upload.cancel();
    panel?.open("source", { slug, id: record });
  };
  const seenRecords = (planned?.files ?? [])
    .filter((f) => f.verdict === "seen" && f.record !== undefined && !f.out)
    .map((f) => f.record as string);

  const state: FlowState = planned
    ? "step"
    : going
      ? upload.stalled
        ? "stuck"
        : waiting
          ? "waiting"
          : "running"
      : items.length > 0
        ? "result"
        : "step";
  const at = planned ? 1 : going ? 2 : items.length > 0 ? 3 : 0;

  const picked = (list: FileList | null, input: HTMLInputElement | null) => {
    const found = fromList(list);
    upload.plan(found.picked, found.hidden);
    if (input) input.value = "";
  };
  const carries = (e: DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes("Files");
  const dropped = (e: DragEvent) => {
    if (!carries(e)) return;
    // The window sits in a portal: unstopped, the drop also reaches the page under it and plans every file twice.
    e.preventDefault();
    e.stopPropagation();
    setOver(false);
    void fromDrop(e.dataTransfer).then((found) => upload.plan(found.picked, found.hidden));
  };
  const start = () => {
    upload.start(hint);
    setHint("");
    setMany(false);
  };
  // Closed on a finished drop, the list on screen is emptied: the next Ekle starts fresh, and the result
  // stays on its own page. A drop with a file to try again, or still being told, is kept.
  const shut = () => {
    if (!going && telling === 0 && failed === 0 && upload.planned === null && items.length > 0)
      upload.clear();
    onClose();
  };
  const review = () => {
    const batch = upload.lastBatch;
    if (batch === null) return;
    onClose();
    if (router)
      void router.navigate({ to: "/brains/$slug/uploads/$batch", params: { slug, batch } });
    else window.location.assign(`/brains/${slug}/uploads/${batch}`);
  };

  // At each step: how many files are past it, and which step moves now.
  const past = STEPS.map(
    (_, n) => items.filter((i) => whereIs(i, upload.stalled, wait).done > n).length,
  );
  const active = past.findIndex((n) => n < items.length);
  const counting = going || state === "result";
  const plan: PlanNode[] = STEPS.map((step, n) => ({
    name: step,
    line: STEP_LINE[n] as string,
    value: counting ? num(past[n] ?? 0) : undefined,
    on: state === "running" && n === active,
    stuck: state === "stuck" && n === active,
    past: counting && (past[n] ?? 0) >= items.length,
    gate: n === 3 ? STEP_GATE : undefined,
  }));
  plan.push({ name: `${name} Beyni`, line: "kaynağı olmayan bilgi girmez", end: true });

  const steps: FlowStep[] = [
    {
      name: "Dosyalar",
      chose: planned
        ? `${num(planned.files.length)} dosya`
        : items.length > 0
          ? `${num(items.length)} dosya`
          : undefined,
    },
    { name: "Kontrol", chose: t ? `${num(t.read)} okunacak` : undefined },
    {
      name: "Okuma",
      chose: state === "result" ? "bitti" : going ? `${finished}/${items.length}` : undefined,
    },
    { name: "Sonuç" },
  ];

  const inputs = (
    <>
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
    </>
  );

  const counts = (
    <div className="flex w-full flex-wrap items-center gap-2 text-num text-grey-6">
      <span data-counts="" role="status" className="mr-auto">
        {`${num(items.length)} dosya · ${num(finished)} anlaşıldı`}
        {upload.hidden > 0 && ` · ${upload.hidden} gizli dosya atlandı`}
        {telling > 0 && ` · ${telling} dosya Beyne bildiriliyor`}
      </span>
      {items.some(stoppable) && (
        <Button size="S" label="Tümünü durdur" onPress={() => upload.stop()} />
      )}
      {failed > 1 && (
        <Button size="S" label={`Tümünü tekrar dene (${failed})`} onPress={upload.retryAll} />
      )}
      {upload.stalled && <Button size="S" label="Yenile" onPress={upload.refresh} />}
    </div>
  );

  const list = (
    <>
      <ul aria-label="Dosyalar" className="w-full">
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
        {many && items.length > SHOWN && (
          <li className="border-t border-grey-2 py-2.5 text-num text-grey-5">
            …ve {items.length - SHOWN} dosya daha
          </li>
        )}
      </ul>
      {!many && items.length > FIRST && (
        <Button
          size="S"
          label={`${num(items.length - FIRST)} dosya daha`}
          onPress={() => setMany(true)}
        />
      )}
    </>
  );
  // Why the last start sent nothing, or which files a reload stopped still go on.
  const said = upload.nothing !== null && (
    <p role="status" className="text-name text-grey-6">
      {upload.nothing}
    </p>
  );
  const link = upload.lastBatch !== null && (
    <p className="text-name">
      <ReviewLink slug={slug} batch={upload.lastBatch}>
        Bu yükleme Beyne ne kattı
      </ReviewLink>
    </p>
  );

  let question: string;
  let sub: string | undefined;
  let now: FlowNow | undefined;
  let children: ReactNode;
  let sum: string[];
  let actions: FlowProps["actions"];

  if (planned && t) {
    const back = t.never + t.tooLarge + t.notOpened;
    question = "Göndermeden önce";
    sub = ready
      ? `${num(planned.files.length)} dosyaya bakıldı. Siz Başlat demeden hiçbir şey gönderilmez.`
      : "Dosyalara bakılıyor. Siz Başlat demeden hiçbir şey gönderilmez.";
    children = (
      <>
        <Storage slug={slug} />
        {ready && (
          <FlowFigures
            items={[
              { n: num(t.read), label: "okunacak" },
              { n: num(t.seen), label: "zaten Beyinde, atlanır" },
              {
                n: num(back),
                label: "okunamıyor, gönderilmez",
                tone: back > 0 ? "risk" : undefined,
              },
              { n: num(t.out), label: "çıkarıldı" },
            ]}
          />
        )}
        <Preflight
          plan={planned}
          bare
          hint={hint}
          onHint={setHint}
          onStart={start}
          onCancel={upload.cancel}
          onTakeOut={upload.takeOut}
          onTakeOutFolder={upload.takeOutFolder}
          onOpen={panel ? openInBrain : undefined}
        />
        {inputs}
      </>
    );
    sum = !ready
      ? [`${num(planned.done)} / ${num(planned.of)} dosya hazırlanıyor`]
      : nothingNew
        ? ["Gönderilecek yeni dosya yok"]
        : t.total === 0
          ? ["Gönderilecek dosya kalmadı"]
          : [`${num(t.read)} okunacak`, ...(back > 0 ? [`${num(back)} gönderilmez`] : [])];
    actions = nothingNew ? (
      seenRecords.length === 1 && panel ? (
        <>
          <Button label="Kapat" onPress={upload.cancel} />
          <Button
            kind="main"
            label="Beyinde aç"
            onPress={() => openInBrain(seenRecords[0] as string)}
          />
        </>
      ) : (
        <Button kind="main" label="Kapat" onPress={upload.cancel} />
      )
    ) : (
      <>
        <Button label="Geri" icon="back" onPress={upload.cancel} />
        {t.total > 0 && <Button kind="main" label="Başlat" loading={!ready} onPress={start} />}
      </>
    );
  } else if (going) {
    const stuck = state === "stuck";
    question = stuck ? "Okuma takıldı" : waiting ? "Sırada bekliyor" : "Okunuyor";
    sub = `${num(items.length)} dosya dört adımdan geçiyor.`;
    now = stuck
      ? { tone: "stuck", line: `${stuckLine(stalledFor)} · Sayfa artık sormuyor` }
      : waiting
        ? { tone: "wait", line: waitLine(waitingWords(wait.reason).replace(/\.$/, ""), waited) }
        : {
            tone: "live",
            line: sending
              ? `Dosyalar gönderiliyor · ${finished}/${items.length} anlaşıldı`
              : `Okunuyor · ${finished}/${items.length} anlaşıldı`,
          };
    children = (
      <>
        <Storage slug={slug} />
        <p className="text-name">Şimdiye kadar {num(upload.claims)} bilgi.</p>
        {said}
        {counts}
        {list}
        {link}
        {inputs}
      </>
    );
    sum = stuck
      ? [stuckLine(stalledFor)]
      : [
          `%${Math.round((finished / items.length) * 100)}`,
          `${finished}/${items.length} dosya anlaşıldı`,
        ];
    actions = (fold) =>
      stuck ? (
        <>
          {fold && <Button label="Sola al" icon="shrink" onPress={fold} />}
          <Button kind="main" label="Tekrar dene" onPress={upload.refresh} />
        </>
      ) : (
        fold && <Button kind="main" label="Sola al" icon="shrink" onPress={fold} />
      );
  } else if (items.length > 0) {
    const bad = items.filter(unreadable).length;
    question = "Okuma bitti";
    sub = `${name} Beyni ${num(upload.claims)} yeni bilgi öğrendi.`;
    children = (
      <>
        <Storage slug={slug} />
        <FlowFigures
          items={[
            { n: num(finished), label: "dosya okundu" },
            { n: num(upload.claims), label: "bilgi bulundu" },
            { n: num(needs), label: "sizi bekliyor", tone: needs > 0 ? "needs" : undefined },
            { n: num(bad), label: "okunamadı", tone: bad > 0 ? "risk" : undefined },
          ]}
        />
        {link}
        {said}
        {counts}
        {list}
        {inputs}
      </>
    );
    sum = [`${num(upload.claims)} bilgi`, `${num(items.length)} dosya`];
    actions = (
      <>
        <Button label="Başka dosya ekle" icon="plus" onPress={() => files.current?.click()} />
        {upload.lastBatch !== null &&
          (needs > 0 ? (
            <>
              <Button label="Sonucu aç" onPress={review} />
              <Button kind="main" label="Bekleyenleri aç" icon="go" onPress={review} />
            </>
          ) : (
            <Button kind="main" label="Sonucu aç" icon="go" onPress={review} />
          ))}
      </>
    );
  } else {
    question = "Hangi dosyalar eklenecek?";
    sub = "Siz Başlat demeden hiçbir şey gönderilmez.";
    children = (
      <>
        <Storage slug={slug} />
        {/* biome-ignore lint/a11y/noStaticElementInteractions: a drop target; the two buttons in it do the same */}
        <div
          data-drop-zone=""
          data-over={over ? "" : undefined}
          onDragOver={(e) => {
            if (!carries(e)) return;
            e.preventDefault();
            e.stopPropagation();
            setOver(true);
          }}
          onDragLeave={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false);
          }}
          onDrop={dropped}
          className={`grid min-h-60 w-full flex-1 content-center justify-items-center gap-4 border border-dashed px-6 py-14 transition-colors ${
            over ? "border-paper bg-grey-2" : "border-grey-4"
          }`}
        >
          <DropDrawing />
          <p className="text-grey-6">Dosyaları ya da bir klasörü buraya bırakın.</p>
          <div className="flex gap-2">
            <Button
              kind="main"
              label="Dosya seç"
              icon="plus"
              onPress={() => files.current?.click()}
            />
            <Button label="Klasör seç" onPress={() => folder.current?.click()} />
          </div>
        </div>
        {said}
        {upload.lastBatch === null && <LastDrops slug={slug} />}
        {inputs}
      </>
    );
    sum = ["Henüz dosya yok"];
    // The next step's button stands where it will be, closed until files are picked (then Kontrol opens).
    actions = (
      <button
        type="button"
        disabled
        title="Önce dosya seçin"
        className="lbl-plain inline-flex h-8 cursor-default items-center gap-2 border border-grey-3 px-3 text-grey-4"
      >
        İleri
        <Icon name="go" />
      </button>
    );
  }

  // The drop's job on the left strip (one job a drop, its result the drop): the window folds into its tile.
  const job = jobs?.find((j) => j.kind === "upload" && j.result?.id === upload.lastBatch)?.id;
  return (
    <Flow
      open={open}
      job={job}
      title="Ekle"
      glyph={FilePlus2}
      target={{ name, colour: colourOf(slug) }}
      steps={steps}
      at={at}
      state={state}
      question={question}
      sub={sub}
      now={now}
      plan={plan}
      sum={sum}
      actions={actions}
      onClose={going && onFold ? onFold : shut}
      onFold={onFold}
    >
      {children}
    </Flow>
  );
}

/** The drop area's drawing: files going into a box. Lines only, as the preview draws it. */
function DropDrawing() {
  return (
    <svg
      aria-hidden="true"
      width="148"
      height="52"
      viewBox="0 0 148 52"
      fill="none"
      className="text-grey-6"
    >
      {[10, 26, 42].map((y) => (
        <g key={y}>
          <rect x="2" y={y - 2} width="4" height="4" fill="currentColor" />
          <path d={`M10 ${y} H40 V26`} stroke="currentColor" />
        </g>
      ))}
      <path d="M40 26 H74" stroke="currentColor" />
      <path d="M70 22 L74 26 L70 30" stroke="currentColor" />
      <rect x="84.5" y="1.5" width="61" height="49" stroke="currentColor" />
      <rect x="90.5" y="7.5" width="49" height="37" stroke="currentColor" />
    </svg>
  );
}
