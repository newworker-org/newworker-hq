// The parts of the Ekle window that are drawn from the ruled design (sitting 1, B2): the three-column body,
// Dosyalar (the drop area and the last uploads), Kontrol (the figures and the files in groups) and the
// drop layer. They hold no upload state: EkleWindow gives them what to show and what to do.

import { Folder, FileText as KindIcon, X } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { batchesQuery, recentBatchesQuery, useAsked } from "../api/queries.js";
import { Icon } from "../shell/icons.js";
import { useJobs } from "../shell/jobs.js";
import { LAYER } from "../ui/layers.js";
import { Button } from "../ui/parts/Button.js";
import { type FlowState, type FlowStep, Plan, type PlanNode, Steps } from "../ui/parts/Flow.js";
import { type Colour, colourOf, Swatch } from "../ui/parts/Swatch.js";
import { num, type PlanFile, sizeWords, type Tally } from "./preflight.js";

const FILL: Record<Colour, string> = {
  1: "fill-data-1",
  2: "fill-data-2",
  3: "fill-data-3",
  4: "fill-data-4",
  5: "fill-data-5",
  6: "fill-data-6",
};

/** How many rows one group of Kontrol draws before "+N dosya daha": a list on screen stays small. */
export const GROUP_SHOWN = 100;
/** The first rows drop in one by one, this far apart (ms); the rest stand at once. */
export const LAND_MS = 60;
const LAND_ROWS = 14;

/**
 * The window's body: steps (200), the middle, "Ne olacak" (304). The foot is the window's own. The middle
 * changes with the step in 180 ms (`live-swap`), keyed by the step so a change of step is one swap.
 */
export function EkleBody({
  steps,
  at,
  state,
  plan,
  planTitle,
  top,
  children,
}: {
  steps: FlowStep[];
  at: number;
  state: FlowState;
  plan: PlanNode[];
  planTitle: string;
  /** Above the middle, kept across steps (the storage line asks once). */
  top?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div
      data-ekle=""
      data-step={at}
      className="grid h-full min-h-0 grid-cols-[200px_minmax(0,1fr)_304px]"
    >
      <div className="min-h-0 overflow-y-auto border-r border-grey-2">
        <Steps steps={steps} at={at} state={state} />
      </div>
      <div className="flex min-h-0 min-w-0 flex-col">
        {top}
        <div
          key={at}
          className="live-swap flex min-h-0 flex-1 flex-col overflow-y-auto px-8 py-8 [scrollbar-width:thin]"
        >
          {children}
        </div>
      </div>
      <aside className="min-h-0 overflow-y-auto border-l border-grey-2 bg-night p-6">
        <Plan nodes={plan} title={planTitle} />
      </aside>
    </div>
  );
}

/** The question, in page size, and the one line under it. */
export function Question({ q, lead }: { q: string; lead?: string }) {
  return (
    <div className="flex-none">
      <h3 className="text-title font-medium">{q}</h3>
      {lead && <p className="mt-2 text-grey-6">{lead}</p>}
    </div>
  );
}

/** Files going into the Brain's frame: lines only, the Brain's own colour in the middle (16 px icon language). */
export function DropArt({ colour }: { colour: Colour | null }) {
  return (
    <svg
      aria-hidden="true"
      width="248"
      height="96"
      viewBox="0 0 248 96"
      fill="none"
      strokeWidth="1.5"
      strokeLinecap="square"
      strokeLinejoin="miter"
      className="flex-none"
    >
      <g className="stroke-grey-6">
        {[4, 36, 68].map((y) => (
          <g key={y}>
            <path d={`M8.75 ${y + 0.75}h14l6 6v18h-20z`} />
            <path d={`M22.75 ${y + 0.75}v6h6`} />
            <path d={`M12.75 ${y + 12.75}h12M12.75 ${y + 17.75}h8`} />
          </g>
        ))}
      </g>
      <g className="stroke-grey-4">
        <path d="M38.75 16.75h40v31M38.75 48.75h108M38.75 80.75h40v-31" />
        <path d="M141.75 43.75l5 5-5 5" />
      </g>
      <g className="stroke-paper">
        <path d="M160.75 12.75h72v72h-72z" />
        <path d="M176.75 28.75h40v40h-40z" />
      </g>
      <rect
        x="190"
        y="42"
        width="14"
        height="14"
        stroke="none"
        className={colour === null ? "fill-grey-4" : FILL[colour]}
      />
    </svg>
  );
}

/** "dün 18:40", "bugün 09:05", "7 Ara 11:21". */
export function whenWords(moment: string, now = new Date()): string {
  const at = new Date(moment);
  const two = (n: number) => String(n).padStart(2, "0");
  const clock = `${two(at.getHours())}:${two(at.getMinutes())}`;
  const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const gone = Math.round((day(now) - day(at)) / 86_400_000);
  if (gone === 0) return `bugün ${clock}`;
  if (gone === 1) return `dün ${clock}`;
  const months = [
    "Oca",
    "Şub",
    "Mar",
    "Nis",
    "May",
    "Haz",
    "Tem",
    "Ağu",
    "Eyl",
    "Eki",
    "Kas",
    "Ara",
  ];
  return `${at.getDate()} ${months[at.getMonth()]} ${clock}`;
}

/** One row of SON YÜKLEMELER, as drawn: when (96), files (72), what came of it, at the HQ the Brain's name. */
type RecentRow = {
  id: string;
  made_at: string;
  files: number | null;
  added: number | undefined;
  bad: number | undefined;
  /** At the HQ: the Brain the drop went to (its colour square leads the row, its name ends it). */
  brain?: { slug: string; name: string };
};

function RecentList({ rows, onOpen }: { rows: RecentRow[]; onOpen: (row: RecentRow) => void }) {
  return (
    <section aria-label="Son yüklemeler" className="mt-6 flex-none">
      <p className="lbl border-b border-grey-2 pb-2 text-grey-5">
        Son yüklemeler{rows.length > 0 ? ` · ${rows.length}` : ""}
      </p>
      {rows.length === 0 ? (
        <p className="flex h-10 items-center border-b border-grey-2 px-3 text-grey-5">
          Henüz yükleme yok
        </p>
      ) : (
        <ul>
          {rows.map((b) => (
            <li key={b.id}>
              <button
                type="button"
                data-recent={b.id}
                onClick={() => onOpen(b)}
                className="group flex h-10 w-full cursor-pointer items-center gap-3 border-b border-grey-2 px-3 text-left whitespace-nowrap text-grey-6 hover:bg-grey-2 hover:text-paper active:bg-grey-3"
              >
                {b.brain ? (
                  <Swatch colour={colourOf(b.brain.slug)} />
                ) : (
                  <KindIcon
                    aria-hidden="true"
                    size={16}
                    strokeWidth={1.5}
                    className="flex-none text-grey-5"
                  />
                )}
                <span className="w-24 flex-none text-paper">{whenWords(b.made_at)}</span>
                <span className="w-18 flex-none text-grey-5">
                  {b.files !== null ? `${num(b.files)} dosya` : ""}
                </span>
                <span className="min-w-0 flex-1 truncate">
                  {b.added !== undefined && `${num(b.added)} bilgi eklendi`}
                  {b.bad !== undefined && b.bad > 0 && (
                    <span className="text-grey-5">{` · ${num(b.bad)} okunamadı`}</span>
                  )}
                </span>
                {b.brain && <span className="flex-none text-grey-5">{b.brain.name}</span>}
                <Icon name="go" size={16} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/**
 * SON YÜKLEMELER: the last three uploads of this Brain, one row each. The counts of what was added and what
 * could not be read come from the upload's job (jobs[].upload, F3.4); an upload with no job in hand shows its
 * time and files only, never a made-up number.
 */
function Recent({ slug, onOpen }: { slug: string; onOpen: (batch: string) => void }) {
  const asked = useAsked(batchesQuery(slug, 3));
  const jobs = useJobs();
  const rows = (asked.data?.batches ?? []).slice(0, 3).map((b): RecentRow => {
    const job = jobs?.find((j) => j.kind === "upload" && j.result?.id === b.id);
    return {
      id: b.id,
      made_at: b.made_at,
      files: b.files,
      added: job?.upload?.facts_added,
      bad: job?.upload?.unreadable,
    };
  });
  return <RecentList rows={rows} onOpen={(r) => onOpen(r.id)} />;
}

/**
 * SON YÜKLEMELER at the HQ (contract line F5.2, GET /api/batches): the last three drops across the Brains, each
 * with its Brain's colour and name and the counts its job wrote. A press picks that Brain and opens the drop's Sonuç.
 */
function RecentAll({ onOpen }: { onOpen: (slug: string, batch: string) => void }) {
  const asked = useAsked(recentBatchesQuery(3));
  const rows = (asked.data?.batches ?? []).slice(0, 3).map(
    (b): RecentRow => ({
      id: b.id,
      made_at: b.made_at,
      files: b.files,
      added: b.facts_added,
      bad: b.unreadable,
      brain: b.brain,
    }),
  );
  return <RecentList rows={rows} onOpen={(r) => r.brain && onOpen(r.brain.slug, r.id)} />;
}

/** Dosyalar: the question, the drop area with its drawing, the two pickers and the last uploads. */
export function Dosyalar({
  colour,
  slug,
  onFiles,
  onFolder,
  onOpen,
  onOpenAt,
}: {
  colour: Colour | null;
  /** The Brain's slug; "" at the HQ before a Brain is picked (no last uploads then). */
  slug: string;
  onFiles: () => void;
  onFolder: () => void;
  onOpen: (batch: string) => void;
  /** At the HQ (slug ""): the last drops across the Brains; a press picks the Brain and opens the drop. */
  onOpenAt?: (slug: string, batch: string) => void;
}) {
  return (
    <>
      <Question q="Hangi dosyalar eklenecek?" lead="Hiçbir şey, siz Başlat demeden gönderilmez." />
      {/* biome-ignore lint/a11y/noStaticElementInteractions: the whole area opens the picker; its two buttons do the same */}
      {/* biome-ignore lint/a11y/useKeyWithClickEvents: the two buttons in it are the keyboard's way */}
      <div
        data-drop-zone=""
        onClick={(e) => {
          if (e.target === e.currentTarget || !(e.target as HTMLElement).closest("button"))
            onFiles();
        }}
        className="mt-6 flex min-h-[200px] flex-1 cursor-pointer flex-col items-center justify-center gap-4 border border-dashed border-grey-4 text-center transition-colors hover:border-paper hover:bg-grey-2 active:bg-grey-3 active:transition-none"
      >
        <DropArt colour={colour} />
        <p className="text-lead font-medium">Dosyaları buraya bırakın</p>
        <div className="flex gap-2">
          <Button kind="main" label="Dosya seç" icon="plus" onPress={onFiles} />
          <Button label="Klasör seç" onPress={onFolder} />
        </div>
      </div>
      {slug !== "" ? (
        <Recent slug={slug} onOpen={onOpen} />
      ) : (
        onOpenAt && <RecentAll onOpen={onOpenAt} />
      )}
    </>
  );
}

const GROUPS = [
  { id: "read", label: "Okunacak" },
  { id: "seen", label: "Zaten Beyinde" },
  { id: "bad", label: "Okunamaz" },
] as const;
type Group = (typeof GROUPS)[number]["id"];
const groupOf = (f: PlanFile): Group =>
  f.verdict === "read" ? "read" : f.verdict === "seen" ? "seen" : "bad";

/** The reason an unreadable file is not sent, in a few words. */
export const BAD_WORDS: Record<PlanFile["verdict"], string> = {
  read: "",
  seen: "",
  unsupported: "bu tür okunmuyor",
  never: "yasak klasörde",
  too_large: "çok büyük",
  not_opened: "açılamadı",
};

/** How many rows are drawn now: the first LAND_ROWS drop in one by one, 60 ms apart, then the rest stand. */
function useLanding(on: boolean, total: number): number {
  const reduced =
    typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
  const [n, setN] = useState(on && !reduced ? 0 : total);
  const all = useRef(total);
  all.current = total;
  useEffect(() => {
    if (!on) return;
    if (reduced) return setN(all.current);
    setN(0);
    const tick = setInterval(() => {
      setN((v) => {
        if (v + 1 >= Math.min(LAND_ROWS, all.current)) clearInterval(tick);
        return v + 1;
      });
    }, LAND_MS);
    return () => clearInterval(tick);
  }, [on, reduced]);
  return on ? (n >= Math.min(LAND_ROWS, total) ? total : n) : 0;
}

/** One of the four figures; the first three jump to their group. */
export function Fig({
  n,
  label,
  unit,
  tone,
  onPress,
}: {
  n: string;
  label: string;
  unit?: string;
  tone?: "risk" | "needs";
  onPress?: () => void;
}) {
  const body = (
    <>
      <b
        className={`text-figure leading-none font-medium tracking-[-0.02em] whitespace-nowrap ${tone === "risk" ? "text-risk" : tone === "needs" ? "text-yellow" : ""}`}
      >
        {n}
        {unit && (
          <small className="ml-1 text-lead font-medium tracking-normal text-grey-5">{unit}</small>
        )}
      </b>
      <span className="lbl text-grey-5">{label}</span>
    </>
  );
  const box = "grid content-start gap-2 bg-grey-1 p-4 text-left";
  return onPress ? (
    <button
      type="button"
      disabled={n === "0"}
      onClick={onPress}
      className={`${box} cursor-pointer hover:bg-grey-2 active:bg-grey-3 disabled:cursor-default disabled:bg-grey-1 disabled:[&_b]:text-grey-4`}
    >
      {body}
    </button>
  ) : (
    <div className={box}>{body}</div>
  );
}

/**
 * Kontrol: "38 dosya seçildi.", four figures and the files in groups. `files` is the plan; the ones the
 * person took out are not drawn. Nothing here is sent; Başlat is in the foot.
 */
export function Kontrol({
  files,
  t,
  ready,
  progress,
  allSeen,
  field,
  onTakeOut,
  onOpen,
}: {
  files: readonly PlanFile[];
  t: Tally;
  ready: boolean;
  progress: string;
  allSeen: boolean;
  /** The one optional field ("Bu yükleme ne?"), under the list. */
  field?: ReactNode;
  onTakeOut: (key: string) => void;
  onOpen?: (record: string) => void;
}) {
  const live = files.filter((f) => !f.out);
  const total = live.length;
  const land = useLanding(ready, total);
  const list = useRef<HTMLDivElement>(null);
  // Rows in display order: the groups one after another, as they land.
  const ordered = GROUPS.flatMap((g) => live.filter((f) => groupOf(f) === g.id));
  const drawn = new Set(ordered.slice(0, land).map((f) => f.key));
  const back = t.unsupported + t.never + t.tooLarge + t.notOpened;
  const jump = (id: Group) => {
    const box = list.current;
    const head = box?.querySelector<HTMLElement>(`[data-group="${id}"]`);
    if (box && head) box.scrollTo({ top: head.offsetTop - box.offsetTop, behavior: "smooth" });
  };
  const mb = (t.bytes / 1024 ** 2).toLocaleString("tr-TR", {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });
  return (
    <>
      <Question
        q={ready ? `${num(total)} dosya seçildi.` : "Dosyalara bakılıyor."}
        lead={
          !ready
            ? `${progress} Siz Başlat demeden hiçbir şey gönderilmez.`
            : allSeen
              ? "Bu dosyaların hepsi zaten Beyinde."
              : "Başlat dediğinizde şunlar olur."
        }
      />
      {ready && (
        <dl
          aria-label="Özet"
          className="mt-6 grid flex-none grid-cols-[1fr_1.24fr_1fr_1.24fr] gap-px border border-grey-2 bg-grey-2"
        >
          <Fig n={num(t.read)} label="Okunacak" onPress={() => jump("read")} />
          <Fig n={num(t.seen)} label="Zaten Beyinde" onPress={() => jump("seen")} />
          <Fig
            n={num(back)}
            label="Okunamaz"
            tone={back > 0 ? "risk" : undefined}
            onPress={() => jump("bad")}
          />
          <Fig n={mb} unit="MB" label="Toplam" />
        </dl>
      )}
      <div
        ref={list}
        data-files=""
        className="relative mt-6 min-h-0 flex-1 overflow-y-auto border-t border-grey-2 [scrollbar-width:thin]"
      >
        {GROUPS.map((g) => {
          const rows = ordered.filter((f) => groupOf(f) === g.id && drawn.has(f.key));
          if (rows.length === 0) return null;
          const count = live.filter((f) => groupOf(f) === g.id).length;
          return (
            <section key={g.id} aria-label={g.label}>
              <div
                data-group={g.id}
                className="sticky top-0 z-[1] flex h-8 items-center gap-2 border-b border-grey-2 bg-grey-1 px-3"
              >
                <span className="lbl">{g.label}</span>
                <span className="text-lbl font-medium">{num(count)}</span>
              </div>
              <ul>
                {rows.slice(0, GROUP_SHOWN).map((f) => (
                  <Row key={f.key} f={f} g={g.id} onTakeOut={onTakeOut} onOpen={onOpen} />
                ))}
                {count > GROUP_SHOWN && (
                  <li className="flex h-10 items-center gap-3 border-b border-grey-2 px-3 text-grey-5">
                    <Folder aria-hidden="true" size={16} strokeWidth={1.5} />+
                    {num(count - GROUP_SHOWN)} dosya daha
                  </li>
                )}
              </ul>
            </section>
          );
        })}
      </div>
      {field}
    </>
  );
}

function Row({
  f,
  g,
  onTakeOut,
  onOpen,
}: {
  f: PlanFile;
  g: Group;
  onTakeOut: (key: string) => void;
  onOpen?: (record: string) => void;
}) {
  return (
    <li
      data-file={f.name}
      className="live-swap group flex h-10 items-center gap-3 border-b border-grey-2 pr-1 pl-3 whitespace-nowrap text-grey-6 hover:bg-grey-2 hover:text-paper"
    >
      {g === "bad" ? (
        <Icon name="warn" size={16} className="flex-none text-risk" />
      ) : (
        <KindIcon
          aria-hidden="true"
          size={16}
          strokeWidth={1.5}
          className="flex-none text-grey-5"
        />
      )}
      <span
        className={`min-w-0 flex-1 truncate ${g === "seen" ? "text-grey-5" : ""}`}
        title={f.path ? `${f.path}/${f.name}` : f.name}
      >
        {f.name}
      </span>
      {g === "seen" && f.record !== undefined && onOpen && (
        <Button size="S" label="Beyinde aç" onPress={() => onOpen(f.record as string)} />
      )}
      {g === "bad" && (
        <span className="flex-none text-lbl text-grey-5">{f.detail ?? BAD_WORDS[f.verdict]}</span>
      )}
      <span className="w-16 flex-none text-right text-lbl text-grey-5">{sizeWords(f.bytes)}</span>
      <button
        type="button"
        aria-label={`${f.name} · çıkar`}
        title="Çıkar"
        onClick={() => onTakeOut(f.key)}
        className="grid size-8 flex-none cursor-pointer place-items-center text-grey-6 opacity-0 hover:bg-grey-3 hover:text-paper focus-visible:opacity-100 group-hover:opacity-100"
      >
        <X aria-hidden="true" size={16} strokeWidth={1.5} />
      </button>
    </li>
  );
}

/** The foot's sum and its time, from a measured rate only: no rate, no word. "yaklaşık 6 dk". */
export function aboutMinutes(
  seconds: number | null,
  pages: number,
  readers: number,
): string | null {
  if (seconds === null || pages === 0) return null;
  const minutes = Math.max(1, Math.round((pages * seconds) / Math.max(1, readers) / 60));
  return minutes < 60
    ? `yaklaşık ${num(minutes)} dk`
    : `yaklaşık ${num(Math.round(minutes / 60))} saat`;
}

/**
 * The foot's cost, from a measured rate only (esad, 13 Dec 2026, 10:01 PM: "yaklaşık", never "en çok"): no rate, no
 * word. The rate is null for a role that sees no money, so the line is left out for it. "yaklaşık 0,80 $".
 */
export function aboutDollars(usdPerPage: number | null, pages: number): string | null {
  if (usdPerPage === null || pages === 0) return null;
  const usd = usdPerPage * pages;
  if (usd < 0.01) return "yaklaşık 0,01 $'dan az";
  return `yaklaşık ${usd.toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} $`;
}

/** Where a "yaklaşık" comes from, for the foot's tip: "Son 30 günde okunan 1.240 sayfadan ölçüldü · 13.12.2026". */
export function rateTip(pages: number, days: number, on: string | null): string {
  const day = on === null ? "" : ` · ${on.slice(8, 10)}.${on.slice(5, 7)}.${on.slice(0, 4)}`;
  return `Son ${num(days)} günde okunan ${num(pages)} sayfadan ölçüldü${day}`;
}

/**
 * The drop layer: files dragged over any page. A 2 px paper edge inset 12 in the page box and, in the
 * middle, a card with the drawing and the line. It stands in the page box (the layer it is drawn in is
 * `relative`), takes no press, and is there at once.
 */
export function DropLayer({ brain }: { brain: { name: string; colour: Colour } | null }) {
  return (
    <div
      data-drop-layer=""
      aria-hidden="true"
      className={`pointer-events-none absolute inset-y-0 right-0 left-0 rail:left-[var(--rail-w,var(--spacing-rail))] ${LAYER.drop}`}
    >
      <div className="absolute inset-0 bg-night opacity-74" />
      <div className="absolute inset-3 border-2 border-paper" />
      <div className="absolute top-1/2 left-1/2 flex -translate-x-1/2 -translate-y-1/2 flex-col items-center gap-6 border border-grey-3 bg-grey-1 px-12 py-8 text-head whitespace-nowrap text-grey-6">
        <DropArt colour={brain?.colour ?? null} />
        <p className="flex items-center gap-3">
          <b className="font-medium text-paper">Bırakın</b>
          <span aria-hidden="true">·</span>
          {brain ? (
            <>
              <Swatch colour={brain.colour} />
              <span>
                <b className="font-medium text-paper">{brain.name}</b> Beynine eklenir
              </span>
            </>
          ) : (
            <span>Beyni sonra seçersiniz</span>
          )}
        </p>
      </div>
    </div>
  );
}
