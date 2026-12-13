// "Ekle" in an odak window (ui/parts/Window.tsx): Dosyalar → Kontrol → Okuma → Sonuç. Files and a folder go
// into a Brain; each file shows its four steps (Geldi, Okundu, Ayrıldı, Anlaşıldı). The state is the hook's
// (useUpload) and the queue lives outside React, so the drop goes on while the window is closed or folded.

import { UPLOAD_RATE_DAYS } from "@hq/contracts";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useRouter } from "@tanstack/react-router";
import { FilePlus2, FileText } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { api } from "../api/client.js";
import { batchesQuery, mapQuery, uploadRatesQuery } from "../api/queries.js";
import { areaColours } from "../map/colours.js";
import { lightDrop } from "../map/dropLight.js";
import { useJobs } from "../shell/jobs.js";
import { useLiveState } from "../shell/liveFeed.js";
import { useOptionalPanel } from "../shell/panel.js";
import { useBrainWait } from "../shell/wait.js";
import { waitingWords } from "../shell/waitWords.js";
import { Button } from "../ui/parts/Button.js";
import {
  type FlowState,
  type FlowStep,
  type PlanNode,
  stuckLine,
  waitLine,
} from "../ui/parts/Flow.js";
import { colourOf } from "../ui/parts/Swatch.js";
import { type WinPickBrain, windows } from "../ui/parts/Window.js";
import { Alive } from "./Alive.js";
import { fromList, type Picked } from "./collect.js";
import {
  aboutDollars,
  aboutMinutes,
  Dosyalar,
  EkleBody,
  Kontrol,
  Question,
  rateTip,
  whenWords,
} from "./EkleParts.js";
import {
  AGENTS,
  Bars,
  type BarView,
  FoundFigure,
  ListHead,
  NowLine,
  type NowTone,
  type ResultRow,
  Sonuc,
  Squares,
} from "./EkleRead.js";
import { showEkleResult, useEkleResult } from "./ekleWindow.js";
import { num, sizeWords, tally } from "./preflight.js";
import { RATES } from "./rates.js";
import { Storage } from "./Storage.js";
import { reasonWords, STEP_GATE, STEP_LINE, STEPS, type WaitIn, whereIs } from "./steps.js";
import { IDLE_MS, type Item, stoppable, type Upload } from "./useUpload.js";

/** How many lines the list draws at most before it says "…ve N dosya daha" (design/README.md, section 7). */
export const SHOWN = 50;
/** How many files the window shows before "N dosya daha". */
export const FIRST = 8;

function ReadRow({
  item,
  retry,
  stop,
  stalled,
  wait,
  noRetry = false,
}: {
  item: Item;
  retry: () => void;
  stop: () => void;
  stalled: boolean;
  wait: WaitIn;
  /** The foot already says Tekrar dene for every file: no second button on the row. */
  noRetry?: boolean;
}) {
  const at = whereIs(item, stalled, wait);
  const finished = at.done >= 4;
  const claims = item.line?.claims ?? 0;
  return (
    <li data-file={item.name} className="border-b border-grey-2 py-1.5">
      <div className="flex h-7 items-center gap-3 px-3">
        <FileText
          aria-hidden="true"
          size={16}
          strokeWidth={1.5}
          className="flex-none text-grey-5"
        />
        <span
          className={`min-w-0 flex-1 truncate ${finished ? "text-paper" : "text-grey-6"}`}
          title={item.path ? `${item.path}/${item.name}` : item.name}
        >
          {item.name}
        </span>
        {item.path !== "" && (
          <span className="max-w-[30%] flex-none truncate text-lbl text-grey-5">{item.path}</span>
        )}
        {stoppable(item) && item.telling !== true && (
          <Button size="S" label="Durdur" onPress={stop} />
        )}
        {!at.stopped || at.done > 0 ? (
          <Squares done={at.done} working={at.working} finished={finished} />
        ) : null}
        <span className="w-[72px] flex-none text-right text-lbl text-grey-5">
          {at.done >= 3 && claims > 0 ? (
            <>
              <b className="text-body font-medium text-paper">{num(claims)}</b> bilgi
            </>
          ) : null}
        </span>
      </div>
      {item.phase === "sending" && item.parts !== undefined && (
        <progress
          aria-label="Parçalar"
          aria-valuemin={0}
          aria-valuemax={item.parts.total}
          aria-valuenow={item.parts.done}
          aria-valuetext={`${item.parts.done} / ${item.parts.total} parça`}
          value={item.parts.done}
          max={item.parts.total}
          className="mx-3 mt-1 block h-[3px] w-[calc(100%-1.5rem)] appearance-none bg-grey-2 [&::-moz-progress-bar]:bg-paper [&::-webkit-progress-bar]:bg-grey-2 [&::-webkit-progress-value]:bg-paper"
        />
      )}
      {at.note !== null && (
        <p
          className={`mt-1 flex items-center gap-2 px-3 pl-10 text-lbl ${
            at.needsYou ? "text-paper" : unreadable(item) ? "text-risk" : "text-grey-6"
          }`}
        >
          {at.needsYou && <Alive />}
          {at.note}
          {at.retry && !noRetry && (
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

/** Before the measured rates arrive, or when they cannot: no rate, so no "yaklaşık" (nothing is guessed). */
const NO_RATE = { value: null, measured_on: null, source: null };
const NO_RATES = { seconds_per_page: NO_RATE, usd_per_page: NO_RATE, files: 0, pages: 0 };

/** The HQ's way in: no Brain yet. The files wait here until a Brain is picked (then they become its plan). */
export type EkleHq = {
  /** The Brains a drop can go to; `slug` finds the one a row of SON YÜKLEMELER names. */
  brains: (WinPickBrain & { slug: string })[];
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

/** The foot's sum. `tip` is where a "yaklaşık" comes from: it stands on those parts as their title. */
export const Sum = ({ parts, tip }: { parts: string[]; tip?: string }) => (
  <>
    {parts.map((part, i) => (
      <span
        key={part}
        className={i === 0 ? "font-medium text-paper" : ""}
        title={tip !== undefined && part.startsWith("yaklaşık") ? tip : undefined}
      >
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
  const [old, setOld] = useEkleResult(slug);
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

  const viewingOld = old !== null && !planned && !going;
  const startFailed =
    !going &&
    !planned &&
    !viewingOld &&
    items.length > 0 &&
    items.every((i) => i.phase === "failed" && i.id === undefined && i.line === undefined);
  const result = viewingOld || (!planned && !going && !startFailed && items.length > 0);
  const state: FlowState = planned
    ? "step"
    : going
      ? upload.stalled
        ? "stuck"
        : waiting
          ? "waiting"
          : "running"
      : startFailed
        ? "failed"
        : result
          ? "result"
          : "step";
  const at = planned || stashed ? 1 : going || startFailed ? 2 : result ? 3 : 0;
  const capped = waiting && (wait.reason === "cap" || wait.reason === "no_room");

  // The upload's job: its F3.4 numbers (steps, bilgi, changed, unreadable, links) where it has been read.
  const batchId = old ?? upload.lastBatch;
  const job = jobs?.find((j) => j.kind === "upload" && j.result?.id === batchId);
  const up = job?.upload;
  const batches = useQuery({
    ...batchesQuery(slug === "" ? "x" : slug, 3),
    enabled: slug !== "" && old !== null,
  });
  const oldFiles = useQuery({
    queryKey: ["brains", slug, "batch-files", old],
    queryFn: () => api.files(slug, old as string, undefined, { limit: 50 }),
    enabled: slug !== "" && old !== null,
  });
  const oldBatch = batches.data?.batches.find((b) => b.id === old);
  // The Map's colours of the areas, for Sonuç's squares (F5.3): asked only once a result stands.
  const map = useQuery({ ...mapQuery(slug === "" ? "x" : slug), enabled: slug !== "" && result });

  const plan = (picked: Picked[], h: number) => {
    setOld(null);
    if (hq && hq.picked === null) hq.onStash(picked, h);
    else upload.plan(picked, h);
  };
  const picked = (list: FileList | null, input: HTMLInputElement | null) => {
    const found = fromList(list);
    plan(found.picked, found.hidden);
    if (input) input.value = "";
  };
  const start = () => {
    setOld(null);
    upload.start(hint);
    setHint("");
    setMany(false);
  };
  const shut = () => {
    if (!going && telling === 0 && failed === 0 && upload.planned === null && items.length > 0)
      upload.clear();
    setOld(null);
    onClose();
  };
  const review = (batch: string | null = batchId) => {
    if (batch === null) return;
    shut();
    if (router)
      void router.navigate({ to: "/brains/$slug/uploads/$batch", params: { slug, batch } });
    else window.location.assign(`/brains/${slug}/uploads/${batch}`);
  };
  // Haritada gör: the Brain's Map, with what this drop wrote lit (F5.4).
  const toMap = () => {
    if (batchId !== null && slug !== "") lightDrop(slug, batchId);
    go("map");
  };
  const go = (where: "map" | "settings") => {
    shut();
    const path = where === "map" ? `/brains/${slug}` : `/brains/${slug}/settings`;
    if (router)
      void router.navigate(
        where === "map"
          ? { to: "/brains/$slug", params: { slug } }
          : { to: "/brains/$slug/$tab", params: { slug, tab: "settings" } },
      );
    else window.location.assign(path);
  };

  // At each step: how many files are past it, and which step moves now. The upload's own numbers (F3.4) and
  // the queue's lines are both true lower bounds, so the larger one stands: the job is read only now and then.
  const past = STEPS.map(
    (_, n) => items.filter((i) => whereIs(i, upload.stalled, wait).done > n).length,
  );
  const theirs = up?.steps
    ? [up.steps.arrived, up.steps.read, up.steps.sorted, up.steps.understood]
    : [];
  const seen = STEPS.map((_, n) => Math.max(past[n] ?? 0, theirs[n] ?? 0));
  const total = viewingOld
    ? (up?.steps?.arrived ?? 0)
    : Math.max(items.length, up?.steps?.arrived ?? 0);
  const active = past.findIndex((n) => n < items.length);
  const found = Math.max(up?.facts_added ?? 0, viewingOld ? 0 : upload.claims);
  const counting = going || state === "result";
  const colour = slug === "" ? undefined : colourOf(slug);
  const road: PlanNode[] = STEPS.map((step, n) => ({
    name: step,
    line: STEP_LINE[n] as string,
    value: counting ? `${num(seen[n] ?? 0)}/${num(total)}` : undefined,
    on: state === "running" && n === active,
    stuck: state === "stuck" && n === active,
    past: counting && total > 0 && (seen[n] ?? 0) >= total,
    gate: n === 3 ? STEP_GATE : undefined,
    agent: n > 0 ? AGENTS[n] : undefined,
    model: n > 1,
    progress: counting && total > 0 ? Math.round(((seen[n] ?? 0) / total) * 100) : undefined,
  }));
  road.push({
    name: slug === "" ? "Hangi Beyne?" : `${name} Beyni`,
    line: "kaynağı olmayan bilgi girmez",
    end: true,
    mark: colour,
    value: counting && found > 0 ? `+${num(found)}` : undefined,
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
            : viewingOld && oldBatch?.files != null
              ? `${num(oldBatch.files)} dosya`
              : undefined,
    },
    {
      name: "Kontrol",
      chose: t ? `${num(t.read)} okunacak` : viewingOld ? "kontrol edildi" : undefined,
    },
    {
      name: "Okuma",
      chose:
        state === "result"
          ? "bitti"
          : going
            ? `%${Math.round((finished / items.length) * 100)}`
            : undefined,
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

  // ---- Okuma and Sonuç (F1.e2) ----
  const tools = (
    <>
      <span data-counts="" role="status">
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
    </>
  );
  const more =
    !many && items.length > FIRST ? (
      <Button
        size="S"
        label={`${num(items.length - FIRST)} dosya daha`}
        onPress={() => setMany(true)}
      />
    ) : many && items.length > SHOWN ? (
      <p className="py-2.5 pl-3 text-lbl text-grey-5">…ve {items.length - SHOWN} dosya daha</p>
    ) : undefined;
  const said = upload.nothing !== null && (
    <p role="status" className="mt-4 text-name text-grey-6">
      {upload.nothing}
    </p>
  );

  const storage = slug === "" ? null : <Storage slug={slug} />;
  let middle: ReactNode;
  const measured = useQuery({ ...uploadRatesQuery, enabled: Boolean(planned) });
  const rates = measured.data ?? NO_RATES;
  const tip =
    rates.seconds_per_page.value === null
      ? undefined
      : rateTip(rates.pages, UPLOAD_RATE_DAYS, rates.seconds_per_page.measured_on);
  let sum: string[] = [];
  let actions: ReactNode;
  const fold = going ? () => windows.fold(EKLE_ID) : undefined;

  if (planned && t) {
    const kinds = planned.files.length;
    const back = t.unsupported + t.never + t.tooLarge + t.notOpened;
    void kinds;
    const minutes = aboutMinutes(rates.seconds_per_page.value, t.pages, RATES.readers);
    const cost = aboutDollars(rates.usd_per_page.value, t.pages);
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
              ...(cost ? [cost] : []),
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
  } else if (going || startFailed) {
    const stuck = state === "stuck";
    const step = active < 0 ? 0 : active;
    const sentence = ((): { tone: NowTone; node: ReactNode } => {
      if (startFailed)
        return {
          tone: "failed",
          node: <b className="font-medium text-paper">Hiçbir şey gönderilmedi.</b>,
        };
      if (stuck)
        return {
          tone: "stuck",
          node: (
            <>
              <b className="font-medium text-paper">
                {`${active < 0 ? "Okuma" : STEPS[step]} takıldı · ${stalledFor} dk.`}
              </b>{" "}
              Dosyalar güvende.
            </>
          ),
        };
      if (capped)
        return {
          tone: "cap",
          node: (
            <>
              <b className="font-medium text-paper">Bu ayın okuma sınırına gelindi.</b>{" "}
              {`${num(Math.max(0, items.length - finished))} dosya bekliyor.`}
            </>
          ),
        };
      if (waiting)
        return {
          tone: "wait",
          node: waitLine(waitingWords(wait.reason).replace(/\.$/, ""), waited),
        };
      if (sending)
        return {
          tone: "live",
          node: `Dosyalar gönderiliyor · ${finished}/${items.length} anlaşıldı`,
        };
      const doing = items.find((i) => whereIs(i, false, wait).working === step);
      return {
        tone: "live",
        node: (
          <>
            <b className="font-medium text-paper">{AGENTS[step]}</b>
            {doing ? ` · ${doing.name}` : ""}
          </>
        ),
      };
    })();
    const bars: BarView[] = STEPS.map((nm, k) => ({
      name: nm,
      at: seen[k] ?? 0,
      of: total,
      on: state === "running" && k === active,
      stuck: stuck && k === active,
      wait: waiting && k === active ? waitLine(`${AGENTS[k]} sırada`, waited) : null,
      stopped: stuck && k === active ? stuckLine(stalledFor) : null,
    }));
    middle = (
      <>
        <div className="flex flex-none items-start gap-6">
          <h3 className="min-w-0 flex-1 pt-2 text-title font-medium">
            {startFailed
              ? "Başlatılamadı."
              : stuck
                ? "Okuma takıldı."
                : capped
                  ? "Okuma durdu."
                  : waiting
                    ? "Sırada bekliyor."
                    : "Okunuyor."}
          </h3>
          <FoundFigure n={found} />
        </div>
        <NowLine
          tone={sentence.tone}
          pct={
            sentence.tone === "live" && items.length > 0
              ? Math.round((finished / items.length) * 100)
              : null
          }
        >
          {sentence.node}
        </NowLine>
        {!startFailed && <Bars bars={bars} />}
        <ListHead label="Okunacak" count={items.length}>
          {tools}
        </ListHead>
        <ul aria-label="Dosyalar" className="flex-none">
          {shown.map((item) => (
            <ReadRow
              key={item.key}
              item={item}
              stalled={upload.stalled}
              wait={wait}
              noRetry={startFailed}
              retry={() => upload.retry(item.key)}
              stop={() => upload.stop(item.key)}
            />
          ))}
        </ul>
        {more}
        {said}
      </>
    );
    sum = startFailed
      ? ["Başlatılamadı"]
      : stuck
        ? [stuckLine(stalledFor)]
        : capped
          ? ["Okuma sınırında bekliyor"]
          : ["Pencereyi kapatabilirsiniz.", "İş solda sürer."];
    actions = startFailed ? (
      <Button kind="main" label="Tekrar dene" onPress={upload.retryAll} />
    ) : stuck ? (
      <>
        {fold && <Button label="Sola al" icon="shrink" onPress={fold} />}
        <Button kind="main" label="Tekrar dene" onPress={upload.refresh} />
      </>
    ) : capped ? (
      <>
        {fold && <Button label="Sola al" icon="shrink" onPress={fold} />}
        <Button kind="main" label="Sınırı yükselt" onPress={() => go("settings")} />
      </>
    ) : (
      fold && <Button kind="main" label="Sola al" icon="shrink" onPress={fold} />
    );
  } else if (result) {
    const colours = map.data ? areaColours(map.data.sections) : undefined;
    const rows: ResultRow[] = viewingOld
      ? (oldFiles.data?.files ?? []).map((f) => {
          const bad = f.state === "failed" || f.state === "needs_ocr";
          return {
            key: f.id,
            name: f.name,
            claims: f.claims,
            areas: f.sections ?? [],
            bad: bad
              ? (reasonWords(f.reason) ??
                (f.state === "needs_ocr" ? "Taranmış sayfa: metni okunamadı." : "Okunamadı."))
              : null,
          };
        })
      : shown.map((i) => {
          const w = whereIs(i, false, wait);
          return {
            key: i.key,
            name: i.name,
            claims: i.line?.claims ?? null,
            areas: i.line?.sections ?? [],
            bad: unreadable(i) ? w.note : null,
            note: !unreadable(i) && (w.stopped || w.needsYou) ? w.note : null,
            retry: w.retry ? () => upload.retry(i.key) : undefined,
          };
        });
    const bad = items.filter(unreadable).length;
    const readFiles = up?.steps?.read ?? (viewingOld ? (oldBatch?.files ?? 0) : finished);
    const waitingN = up?.facts_waiting ?? needs;
    const when = viewingOld && oldBatch ? `${whenWords(oldBatch.made_at)} · ` : "";
    middle = (
      <Sonuc
        lead={`${when}${num(readFiles)} dosya okundu. ${name} Beyni artık bunları biliyor.`}
        added={found}
        changed={up?.changed ?? null}
        waiting={waitingN}
        unreadable={up?.unreadable ?? bad}
        links={up?.links_added ?? null}
        count={viewingOld ? (oldFiles.data?.files.length ?? 0) : items.length}
        tools={viewingOld ? undefined : tools}
        rows={rows}
        more={viewingOld ? undefined : more}
        {...(colours ? { colours } : {})}
      />
    );
    sum = [
      `${num(found)} bilgi`,
      `${num(viewingOld ? (oldBatch?.files ?? readFiles) : items.length)} dosya`,
    ];
    actions = (
      <>
        {viewingOld && <Button label="Geri" icon="back" onPress={() => setOld(null)} />}
        {batchId !== null && waitingN > 0 && (
          <Button label={`Bekleyenleri aç · ${num(waitingN)}`} onPress={() => review()} />
        )}
        {slug !== "" && <Button kind="main" label="Haritada gör" icon="go" onPress={toMap} />}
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
          onOpen={(batch) => setOld(batch)}
          {...(hq
            ? {
                onOpenAt: (at: string, batch: string) => {
                  const there = hq.brains.find((b) => b.slug === at);
                  if (!there) return;
                  showEkleResult(at, batch);
                  hq.onPick(there.id);
                },
              }
            : {})}
        />
        {said}
      </>
    );
    sum = ["Henüz dosya yok"];
    actions = <Button label="İleri" icon="go" closed />;
  }

  const latest = useRef({ going, shut, onFold, onClose });
  latest.current = { going, shut, onFold, onClose };
  const jobId = job?.id;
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
      foldTo: foldTarget(jobId),
      size: { w: 1080, h: 680, wl: 1160, hl: 740 },
      body: (
        <EkleBody
          steps={steps}
          at={at}
          state={state}
          plan={road}
          planTitle="Ne olacak"
          top={storage}
        >
          {middle}
          {inputs}
        </EkleBody>
      ),
      foot: { sum: <Sum parts={sum} tip={tip} />, actions },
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
