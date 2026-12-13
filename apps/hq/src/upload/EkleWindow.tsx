// "Ekle" in an odak window (ui/parts/Window.tsx): Dosyalar → Kontrol → Okuma → Sonuç. Files and a folder go
// into a Brain; each file shows its four steps (Geldi, Okundu, Ayrıldı, Anlaşıldı). The state is the hook's
// (useUpload) and the queue lives outside React, so the drop goes on while the window is closed or folded.

import { useQueryClient } from "@tanstack/react-query";
import { Link, useRouter } from "@tanstack/react-router";
import { FilePlus2 } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { useJobs } from "../shell/jobs.js";
import { useLiveState } from "../shell/liveFeed.js";
import { useOptionalPanel } from "../shell/panel.js";
import { useBrainWait } from "../shell/wait.js";
import { waitingWords } from "../shell/waitWords.js";
import { Button } from "../ui/parts/Button.js";
import {
  FlowFigures,
  type FlowNow,
  type FlowState,
  type FlowStep,
  type PlanNode,
  planTitle,
  stuckLine,
  waitLine,
} from "../ui/parts/Flow.js";
import { colourOf } from "../ui/parts/Swatch.js";
import { type WinPickBrain, windows } from "../ui/parts/Window.js";
import { Alive } from "./Alive.js";
import { fromList, type Picked } from "./collect.js";
import { aboutMinutes, Dosyalar, EkleBody, Kontrol, Question } from "./EkleParts.js";
import { num, sizeWords, tally } from "./preflight.js";
import { RATES } from "./rates.js";
import { Storage } from "./Storage.js";
import { STEP_GATE, STEP_LINE, STEPS, type WaitIn, whereIs } from "./steps.js";
import { IDLE_MS, type Item, stoppable, type Upload } from "./useUpload.js";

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

export const EKLE_ID = "ekle";

/** The HQ's way in: no Brain yet. The files wait here until a Brain is picked (then they become its plan). */
export type EkleHq = {
  brains: WinPickBrain[];
  picked: string | null;
  onPick: (id: string) => void;
  stash: Picked[];
  hidden: number;
  onStash: (picked: Picked[], hidden: number) => void;
};

/** Where Sola al shrinks to: the drop's tile on the left strip, else the strip's jobs, else its starters. */
function foldTarget(job?: string): (() => Element | null) | undefined {
  return () =>
    (job ? document.querySelector(`[data-job-id="${CSS.escape(job)}"]`) : null) ??
    document.querySelector("[data-jobs]") ??
    document.querySelector("[data-starters]");
}

export const Sum = ({ parts }: { parts: string[] }) => (
  <>
    {parts.map((part, i) => (
      <span key={part} className={i === 0 ? "font-medium text-paper" : ""}>
        {part}
      </span>
    ))}
  </>
);

/**
 * Ekle as an odak window on the window part: it publishes one window (`windows.open`) each time the drop
 * changes, and closes it when `open` goes false. Dosyalar and Kontrol are drawn here from the ruled design.
 * Okuma and Sonuç are still the old body (`running`, `result` below): F1.e2 replaces those two branches.
 */
export function EkleWindow({
  upload,
  name,
  slug,
  open = true,
  onClose,
  onFold,
  hq,
}: {
  upload: Upload;
  name: string;
  /** The Brain's slug, for the link to a drop's review. Empty at the HQ before a Brain is picked. */
  slug: string;
  open?: boolean;
  onClose: () => void;
  /** Closed while the drop runs: the window folds, the drop goes on. Left out, it closes. */
  onFold?: () => void;
  hq?: EkleHq;
}) {
  const files = useRef<HTMLInputElement>(null);
  const folder = useRef<HTMLInputElement>(null);
  const router = useRouter({ warn: false });
  const [hint, setHint] = useState("");
  const [many, setMany] = useState(false);
  const { items, planned } = upload;
  const here = useBrainWait(slug);
  const live = useLiveState();
  const jobs = useJobs();
  const queries = useQueryClient();
  useEffect(() => {
    if (upload.lastBatch) void queries.invalidateQueries({ queryKey: ["jobs"] });
  }, [upload.lastBatch, queries]);
  const unknown = live.steps === undefined && live.failed === null;
  const wait: WaitIn = { working: here.running || unknown, reason: here.reason };
  const failed = items.filter((i) => i.phase === "failed").length;
  const telling = items.filter((i) => i.telling === true).length;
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
  const sending = items.some(
    (i) => i.phase === "hashing" || i.phase === "sending" || i.phase === "waiting",
  );
  const waiting = going && !upload.stalled && !sending && !wait.working;
  const waited = useMinutes(waiting);
  const stalledFor = useMinutes(going && upload.stalled) + Math.round(IDLE_MS / 60_000);
  const t = planned ? tally(planned.files) : null;
  const ready = planned?.step === "ready";
  const nothingNew = ready && t !== null && t.total > 0 && t.seen === t.total;
  const panel = useOptionalPanel();
  const openInBrain = (record: string) => {
    upload.cancel();
    panel?.open("source", { slug, id: record });
  };
  const seenRecords = (planned?.files ?? [])
    .filter((f) => f.verdict === "seen" && f.record !== undefined && !f.out)
    .map((f) => f.record as string);
  const stashed = hq !== undefined && hq.picked === null && hq.stash.length > 0;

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
  const at = planned || stashed ? 1 : going ? 2 : items.length > 0 ? 3 : 0;

  const plan = (picked: Picked[], h: number) =>
    hq && hq.picked === null ? hq.onStash(picked, h) : upload.plan(picked, h);
  const picked = (list: FileList | null, input: HTMLInputElement | null) => {
    const found = fromList(list);
    plan(found.picked, found.hidden);
    if (input) input.value = "";
  };
  const start = () => {
    upload.start(hint);
    setHint("");
    setMany(false);
  };
  const shut = () => {
    if (!going && telling === 0 && failed === 0 && upload.planned === null && items.length > 0)
      upload.clear();
    onClose();
  };
  const review = (batch: string | null = upload.lastBatch) => {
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
  const road: PlanNode[] = STEPS.map((step, n) => ({
    name: step,
    line: STEP_LINE[n] as string,
    value: counting ? num(past[n] ?? 0) : undefined,
    on: state === "running" && n === active,
    stuck: state === "stuck" && n === active,
    past: counting && (past[n] ?? 0) >= items.length,
    gate: n === 3 ? STEP_GATE : undefined,
  }));
  road.push({
    name: slug === "" ? "Hangi Beyne?" : `${name} Beyni`,
    line: "kaynağı olmayan bilgi girmez",
    end: true,
  });

  const steps: FlowStep[] = [
    {
      name: "Dosyalar",
      chose: planned
        ? `${num(planned.files.length)} dosya`
        : stashed
          ? `${num(hq?.stash.length ?? 0)} dosya`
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

  // ---- Okuma and Sonuç: today's body, until F1.e2 draws them on the F3.4 numbers and the bad days ----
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

  const storage = slug === "" ? null : <Storage slug={slug} />;
  let middle: ReactNode;
  let sum: string[] = [];
  let actions: ReactNode;
  const fold = going ? () => windows.fold(EKLE_ID) : undefined;

  if (planned && t) {
    const kinds = planned.files.length;
    const back = t.unsupported + t.never + t.tooLarge + t.notOpened;
    void kinds;
    const minutes = aboutMinutes(RATES.seconds_per_page.value, t.pages, RATES.readers);
    middle = (
      <Kontrol
        files={planned.files}
        t={t}
        ready={ready}
        progress={`${num(planned.done)} / ${num(planned.of)} dosya hazırlanıyor.`}
        allSeen={nothingNew}
        onTakeOut={(key) => upload.takeOut([key], true)}
        onOpen={panel ? openInBrain : undefined}
        field={
          ready && !nothingNew ? (
            <label className="mt-4 flex flex-none items-center gap-3 text-grey-6">
              <span className="flex-none">Bu yükleme ne?</span>
              <input
                type="text"
                placeholder="İsteğe bağlı, ör. 2025 sözleşmeleri"
                value={hint}
                maxLength={200}
                onChange={(e) => setHint(e.target.value)}
                className="h-8 min-w-0 flex-1 border border-grey-3 bg-night px-2 text-paper"
              />
            </label>
          ) : undefined
        }
      />
    );
    sum = !ready
      ? [`${num(planned.done)} / ${num(planned.of)} dosya hazırlanıyor`]
      : nothingNew
        ? ["Gönderilecek yeni dosya yok"]
        : t.total === 0
          ? ["Gönderilecek dosya kalmadı"]
          : [
              `${num(t.read)} dosya`,
              ...(minutes ? [minutes] : []),
              ...(back > 0 ? [`${num(back)} gönderilmez`] : []),
            ];
    actions = nothingNew ? (
      <>
        <Button label="Geri" icon="back" onPress={upload.cancel} />
        <Button
          kind="main"
          label="Beyinde aç"
          onPress={() =>
            seenRecords.length === 1 && panel
              ? openInBrain(seenRecords[0] as string)
              : upload.cancel()
          }
        />
      </>
    ) : (
      <>
        <Button label="Geri" icon="back" onPress={upload.cancel} />
        {t.total > 0 && <Button kind="main" label="Başlat" loading={!ready} onPress={start} />}
      </>
    );
  } else if (stashed && hq) {
    // At the HQ with files and no Brain: the files wait; a Brain is picked in the head.
    middle = (
      <>
        <Question q={`${num(hq.stash.length)} dosya seçildi.`} lead="Önce Beyni seçin." />
        <ul className="mt-6 min-h-0 flex-1 overflow-y-auto border-t border-grey-2">
          {hq.stash.slice(0, 100).map((p) => (
            <li
              key={`${p.path}/${p.file.name}`}
              className="flex h-10 items-center gap-3 border-b border-grey-2 px-3 text-grey-6"
            >
              <span className="min-w-0 flex-1 truncate">{p.file.name}</span>
              <span className="flex-none text-lbl text-grey-5">{sizeWords(p.file.size)}</span>
            </li>
          ))}
        </ul>
      </>
    );
    sum = ["Önce Beyni seçin"];
    actions = (
      <>
        <Button label="Geri" icon="back" onPress={() => hq.onStash([], 0)} />
        <Button label="Başlat" closed />
      </>
    );
  } else if (going) {
    const stuck = state === "stuck";
    const now: FlowNow = stuck
      ? { tone: "stuck", line: `${stuckLine(stalledFor)} · Sayfa artık sormuyor` }
      : waiting
        ? { tone: "wait", line: waitLine(waitingWords(wait.reason).replace(/\.$/, ""), waited) }
        : {
            tone: "live",
            line: sending
              ? `Dosyalar gönderiliyor · ${finished}/${items.length} anlaşıldı`
              : `Okunuyor · ${finished}/${items.length} anlaşıldı`,
          };
    middle = (
      <>
        <Question
          q={stuck ? "Okuma takıldı" : waiting ? "Sırada bekliyor" : "Okunuyor"}
          lead={`${num(items.length)} dosya dört adımdan geçiyor.`}
        />
        <p
          role={stuck ? "alert" : waiting ? "status" : undefined}
          data-now={now.tone}
          className={`mt-4 flex items-center gap-2 border-l-2 py-1 pl-3 ${stuck ? "border-risk text-paper" : "border-grey-3 text-grey-6"}`}
        >
          {now.tone === "live" && <Alive className="live-blink" />}
          {now.line}
        </p>
        <div className="mt-4 flex flex-col items-start gap-4">
          <p className="text-name">Şimdiye kadar {num(upload.claims)} bilgi.</p>
          {said}
          {counts}
          {list}
          {link}
        </div>
      </>
    );
    sum = stuck
      ? [stuckLine(stalledFor)]
      : [
          `%${Math.round((finished / items.length) * 100)}`,
          `${finished}/${items.length} dosya anlaşıldı`,
        ];
    actions = stuck ? (
      <>
        {fold && <Button label="Sola al" icon="shrink" onPress={fold} />}
        <Button kind="main" label="Tekrar dene" onPress={upload.refresh} />
      </>
    ) : (
      fold && <Button kind="main" label="Sola al" icon="shrink" onPress={fold} />
    );
  } else if (items.length > 0) {
    const bad = items.filter(unreadable).length;
    middle = (
      <>
        <Question
          q="Okuma bitti"
          lead={`${name} Beyni ${num(upload.claims)} yeni bilgi öğrendi.`}
        />
        <div className="mt-4 flex flex-col items-start gap-4">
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
        </div>
      </>
    );
    sum = [`${num(upload.claims)} bilgi`, `${num(items.length)} dosya`];
    actions = (
      <>
        <Button label="Başka dosya ekle" icon="plus" onPress={() => files.current?.click()} />
        {upload.lastBatch !== null &&
          (needs > 0 ? (
            <>
              <Button label="Sonucu aç" onPress={() => review()} />
              <Button kind="main" label="Bekleyenleri aç" icon="go" onPress={() => review()} />
            </>
          ) : (
            <Button kind="main" label="Sonucu aç" icon="go" onPress={() => review()} />
          ))}
      </>
    );
  } else {
    middle = (
      <>
        <Dosyalar
          colour={slug === "" ? null : colourOf(slug)}
          slug={slug}
          onFiles={() => files.current?.click()}
          onFolder={() => folder.current?.click()}
          onOpen={(batch) => review(batch)}
        />
        {said}
      </>
    );
    sum = ["Henüz dosya yok"];
    actions = <Button label="İleri" icon="go" closed />;
  }

  const latest = useRef({ going, shut, onFold, onClose });
  latest.current = { going, shut, onFold, onClose };
  const job = jobs?.find((j) => j.kind === "upload" && j.result?.id === upload.lastBatch)?.id;
  const picking = hq !== undefined;
  const brain = slug === "" ? null : { name, colour: colourOf(slug) };

  useEffect(() => {
    const there = windows.get().find((w) => w.id === EKLE_ID);
    if (!open) {
      if (there && !there.closing && !there.folding) windows.close(EKLE_ID);
      return;
    }
    windows.open({
      id: EKLE_ID,
      mode: "odak",
      icon: FilePlus2,
      title: "Dosya ekle",
      brain,
      ...(picking && hq
        ? {
            pick: hq.brains,
            ...(hq.picked !== null ? { picked: hq.picked } : {}),
            onPick: hq.onPick,
          }
        : {}),
      controls: ["fold"],
      running: going,
      foldTo: foldTarget(job),
      size: { w: 1080, h: 680, wl: 1160, hl: 740 },
      body: (
        <EkleBody
          steps={steps}
          at={at}
          state={state}
          plan={road}
          planTitle={planTitle(state)}
          top={storage}
        >
          {middle}
          {inputs}
        </EkleBody>
      ),
      foot: { sum: <Sum parts={sum} />, actions },
      onClose: (why) => {
        const l = latest.current;
        if (why === "fold" && l.onFold) l.onFold();
        else if (l.going && l.onFold) l.onFold();
        else l.shut();
      },
    });
  });
  // The window goes with this component (the Brain left, the host closed).
  useEffect(
    () => () => {
      const there = windows.get().find((w) => w.id === EKLE_ID);
      if (there && !there.closing) windows.close(EKLE_ID, "page");
    },
    [],
  );
  return null;
}
