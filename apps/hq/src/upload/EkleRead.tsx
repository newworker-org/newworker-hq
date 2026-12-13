// Okuma and Sonuç of the Ekle window, drawn from the ruled design (sitting 1, B2 steps 3 and 4). Like
// EkleParts these hold no upload state: EkleWindow works out the numbers (the upload job's F3.4 `steps`
// and counts, else what the queue's lines know) and hands them over. The bench draws them the same way.

import { FileText } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { Icon } from "../shell/icons.js";
import { Button } from "../ui/parts/Button.js";
import { Alive } from "./Alive.js";
import { Fig, Question } from "./EkleParts.js";
import { num } from "./preflight.js";
import { STEPS } from "./steps.js";

/** Who does each step: Okuyucu reads, Ayırıcı sorts, Düzenleyici understands (the Beyin ekibi's three agents). */
export const AGENTS = ["Okuyucu", "Okuyucu", "Ayırıcı", "Düzenleyici"] as const;

const reduced = () =>
  typeof window !== "undefined" &&
  typeof window.matchMedia === "function" &&
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * A number that moves smoothly to its new value (about half a second, no easing, no bounce). The first
 * value stands at once, so a picture or a test never waits for it; with less motion it always does.
 */
export function useCount(to: number): number {
  const [shown, setShown] = useState(to);
  const at = useRef(to);
  useEffect(() => {
    const from = at.current;
    if (from === to || reduced() || typeof requestAnimationFrame !== "function") {
      at.current = to;
      setShown(to);
      return;
    }
    const began = performance.now();
    let frame = 0;
    const tick = (now: number) => {
      const k = Math.min(1, (now - began) / 500);
      at.current = Math.round(from + (to - from) * k);
      setShown(at.current);
      if (k < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [to]);
  return shown;
}

/** The figure at the head of Okuma: how many bilgi the Brain has found so far. */
export function FoundFigure({ n }: { n: number }) {
  const shown = useCount(n);
  return (
    <div className="flex flex-none flex-col items-end gap-1">
      <b
        data-found=""
        className="text-figure leading-none font-medium tracking-[-0.02em] tabular-nums"
      >
        {num(shown)}
      </b>
      <span className="lbl text-grey-5">bilgi bulundu</span>
    </div>
  );
}

export type NowTone = "live" | "wait" | "stuck" | "failed" | "cap";

/** The one sentence of now: who works on what, or what went wrong. */
export function NowLine({
  tone,
  children,
  pct,
}: {
  tone: NowTone;
  children: ReactNode;
  pct?: number | null;
}) {
  const bad = tone === "stuck" || tone === "failed";
  return (
    <p
      role={bad ? "alert" : tone === "wait" || tone === "cap" ? "status" : undefined}
      data-now={tone}
      className={`mt-4 flex min-h-10 flex-none items-center gap-3 border border-grey-2 bg-night px-4 py-2 text-grey-6 ${
        bad ? "border-l-2 border-l-risk" : tone === "cap" ? "border-l-2 border-l-yellow" : ""
      }`}
    >
      {tone === "live" && <Alive className="live-blink" />}
      {bad && <Icon name="warn" size={16} className="flex-none text-risk" />}
      {tone === "cap" && <Alive />}
      <span className="min-w-0 flex-1 truncate">{children}</span>
      {pct !== undefined && pct !== null && (
        <span className="flex-none font-medium text-paper">%{pct}</span>
      )}
    </p>
  );
}

export type BarView = {
  name: string;
  at: number;
  of: number;
  on: boolean;
  stuck: boolean;
  /** "Ayırıcı sırada · 2 dk": what this step waits for, in the track's place. */
  wait: string | null;
  /** Said where the track would be when this step is the one that stopped ("Takıldı · 20 dk"). */
  stopped: string | null;
};

/** The four bars, one per step, each over the files that arrived. */
export function Bars({ bars }: { bars: BarView[] }) {
  return (
    <div data-bars="" className="mt-4 grid flex-none gap-2">
      {bars.map((b) => {
        const done = b.of > 0 && b.at >= b.of;
        return (
          <div
            key={b.name}
            data-bar={b.name}
            data-state={b.stuck ? "stuck" : b.on ? "now" : done ? "done" : "next"}
            className="grid h-6 grid-cols-[120px_minmax(0,1fr)_64px] items-center gap-4 min-[2200px]:grid-cols-[128px_minmax(0,1fr)_72px]"
          >
            <span
              className={`flex items-center gap-2 font-medium ${
                b.stuck ? "text-risk" : b.on || done ? "text-paper" : "text-grey-5"
              }`}
            >
              {b.on && !b.stuck ? (
                <Alive className="live-blink" />
              ) : done ? (
                <Icon name="check" size={14} />
              ) : b.stuck ? (
                <Icon name="warn" size={14} />
              ) : (
                <i aria-hidden="true" className="block size-2 flex-none border border-grey-4" />
              )}
              {b.name}
            </span>
            {b.stopped !== null || b.wait !== null ? (
              <span className="flex items-center gap-2 text-lbl font-medium text-grey-5">
                {b.wait !== null && <Icon name="history" size={14} />}
                {b.stopped ?? b.wait}
              </span>
            ) : (
              <progress
                aria-label={b.name}
                aria-valuemin={0}
                aria-valuemax={b.of}
                aria-valuenow={b.at}
                value={b.at}
                max={Math.max(1, b.of)}
                className={`block h-2 w-full appearance-none bg-grey-2 [&::-webkit-progress-bar]:bg-grey-2 ${
                  b.on
                    ? "[&::-webkit-progress-value]:bg-paper [&::-moz-progress-bar]:bg-paper"
                    : done
                      ? "[&::-webkit-progress-value]:bg-grey-6 [&::-moz-progress-bar]:bg-grey-6"
                      : "[&::-webkit-progress-value]:bg-grey-5 [&::-moz-progress-bar]:bg-grey-5"
                } [&::-webkit-progress-value]:transition-[width] [&::-webkit-progress-value]:duration-(--nw-panel) [&::-webkit-progress-value]:ease-(--nw-ease)`}
              />
            )}
            <span className="text-right whitespace-nowrap">
              <b className="font-medium">{num(b.at)}</b>
              <span className="text-grey-5">/{num(b.of)}</span>
            </span>
          </div>
        );
      })}
    </div>
  );
}

/** The four small squares of a file: each fills as the file passes a step, the one working blinks. */
export function Squares({
  done,
  working,
  finished,
}: {
  done: number;
  working: number | null;
  finished: boolean;
}) {
  return (
    <ol aria-label="Adımlar" className="flex flex-none gap-1">
      {STEPS.map((name, k) => {
        const state = k < done ? "done" : working === k ? "now" : "next";
        return (
          <li
            key={name}
            data-step={name}
            data-state={state}
            title={name}
            className={`block size-[10px] border ${
              state === "now"
                ? "live-blink border-yellow bg-yellow"
                : state === "done"
                  ? finished
                    ? "border-paper bg-paper"
                    : "border-grey-6 bg-grey-6"
                  : "border-grey-3"
            }`}
          >
            <span className="sr-only">
              {name}: {state === "done" ? "tamam" : state === "now" ? "şimdi" : "sırada"}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

/** The head of a list: its label, how many, and what else the window says of them on the right. */
export function ListHead({
  label,
  count,
  children,
}: {
  label: string;
  count: number;
  children?: ReactNode;
}) {
  return (
    <div className="mt-6 flex min-h-8 flex-none items-center gap-3 border-b border-grey-2 px-3 pb-2">
      <span className="lbl whitespace-nowrap">{label}</span>
      <span className="text-lbl font-medium">{num(count)}</span>
      <span className="ml-auto flex min-w-0 flex-wrap items-center justify-end gap-2 text-lbl text-grey-5">
        {children}
      </span>
    </div>
  );
}

export type ResultRow = {
  key: string;
  name: string;
  /** How many bilgi the file gave, when the app knows. */
  claims: number | null;
  /** Why it could not be read, when it could not. */
  bad: string | null;
  /** What the file's step says when it is not a failure ("Durduruldu.", "Zaten Beyinde, atlandı.", "sizi bekliyor"). */
  note?: string | null;
  /** Yeniden dene, where the queue can retry this file. */
  retry?: () => void;
};

/** Sonuç: the four figures, the new links and the files. */
export function Sonuc({
  lead,
  added,
  changed,
  waiting,
  unreadable,
  links,
  count,
  tools,
  rows,
  more,
}: {
  lead: string;
  added: number;
  /** null: the job is not read yet, so the app has no number (shown as a dash). */
  changed: number | null;
  waiting: number;
  unreadable: number;
  links: number | null;
  count: number;
  tools?: ReactNode;
  rows: ResultRow[];
  more?: ReactNode;
}) {
  const shownAdded = useCount(added);
  return (
    <>
      <Question q="Bu yükleme Beyne ne kattı?" lead={lead} />
      <dl
        aria-label="Sonuç"
        className="mt-6 grid flex-none grid-cols-4 gap-px border border-grey-2 bg-grey-2"
      >
        <Fig n={num(shownAdded)} label="Eklenen bilgi" />
        <Fig n={changed === null ? "–" : num(changed)} label="Değişen" />
        <Fig n={num(waiting)} label="Sizi bekleyen" tone={waiting > 0 ? "needs" : undefined} />
        <Fig n={num(unreadable)} label="Okunamayan" tone={unreadable > 0 ? "risk" : undefined} />
      </dl>
      {links !== null && links > 0 && (
        <p data-links="" className="mt-4 flex flex-none items-center gap-3 text-lead text-grey-6">
          <Icon name="link" size={16} className="text-paper" />
          <span>
            <b className="font-medium text-paper">{num(links)} yeni bağ</b> kuruldu.
          </span>
        </p>
      )}
      <ListHead label="Dosya dosya" count={count}>
        {tools}
      </ListHead>
      <ul aria-label="Dosyalar" className="flex-none">
        {rows.map((r) => (
          <li
            key={r.key}
            data-file={r.name}
            data-bad={r.bad !== null ? "" : undefined}
            className="flex h-9 items-center gap-3 border-b border-grey-2 px-3 text-grey-6"
          >
            {r.bad !== null ? (
              <Icon name="warn" size={16} className="flex-none text-risk" />
            ) : (
              <FileText
                aria-hidden="true"
                size={16}
                strokeWidth={1.5}
                className="flex-none text-grey-5"
              />
            )}
            <span className={`min-w-0 flex-1 truncate ${r.bad !== null ? "" : "text-paper"}`}>
              {r.name}
            </span>
            {r.bad !== null && <span className="flex-none text-lbl text-grey-5">{r.bad}</span>}
            {r.bad !== null && r.retry && (
              <Button size="S" label="Yeniden dene" onPress={r.retry} />
            )}
            {r.bad === null && r.note && (
              <span className="flex-none text-lbl text-grey-5">{r.note}</span>
            )}
            {r.bad === null && !r.note && r.claims !== null && (
              <span className="w-[72px] flex-none text-right text-lbl text-grey-5">
                <b className="text-body font-medium text-paper">{num(r.claims)}</b> bilgi
              </span>
            )}
          </li>
        ))}
      </ul>
      {more}
    </>
  );
}
