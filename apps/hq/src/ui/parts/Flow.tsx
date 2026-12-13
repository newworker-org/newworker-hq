// The flow window (designs/work-area.md part 4, part 5 "never silent"): one centred window for every
// job that needs the person's decisions (Ekle, a team's job, Yeni Beyin). It dims the page. Steps on
// the left, the one question in the middle, "Ne olacak" on the right: what this step will start, in
// the system standard's signs. The foot says the consequence in numbers and holds Geri and the one
// main button, always in the same corner. While its job runs it folds into the job's tile on the left
// strip ("Sola al") and opens again from there. It ends on a result the person can open.
//
// The part draws; the flow that uses it holds the state (which step, what was chosen, the job). So
// the bench can draw every state, and a team's file can describe its steps without a new screen.

import { Dialog as Base } from "@base-ui/react/dialog";
import type { LucideIcon } from "lucide-react";
import { type ReactNode, type RefObject, useEffect, useRef } from "react";
import { Icon } from "../../shell/icons.js";
import { Alive } from "../../upload/Alive.js";
import { LAYER } from "../layers.js";
import { Button } from "./Button.js";
import { type Colour, Swatch } from "./Swatch.js";
import { look, press } from "./state.js";

/**
 * Where the flow stands. "step": the person answers a question; "running": the job moves;
 * "waiting": it waits its turn and says for what and how long; "stuck": it waited past the limit;
 * "failed": it could not go on; "result": it ended and shows what it gave.
 */
export type FlowState = "step" | "running" | "waiting" | "stuck" | "failed" | "result";

/** A step on the left: its name, and once done one line of what was chosen. */
export type FlowStep = { name: string; chose?: string };

/** One sign of "Ne olacak": a box with its name and one line; a count while the job runs. */
export type PlanNode = {
  name: string;
  line: string;
  /** A count, shown while the job runs. */
  value?: string;
  /** The step working now. */
  on?: boolean;
  /** Done. */
  past?: boolean;
  /** The step that stopped moving: a risk edge. */
  stuck?: boolean;
  /** The end: what the job leaves behind (the Brain, a report). Drawn with a second edge. */
  end?: boolean;
  /** A gate under the box: a person decides here ("emin olunmayan size sorulur"). */
  gate?: string;
  /** The agent that does this step ("Okuyucu"), small, where no count stands yet. */
  agent?: string;
  /** A step that calls a model: the yellow square at the box's corner. */
  model?: boolean;
  /** 0 to 100: a hairline under the box that fills as the step does. */
  progress?: number;
  /** The Brain's colour square before the name (the end box). */
  mark?: Colour;
};

/** The line under the question while a job runs: alive, waiting for something, stuck, failed. */
export type FlowNow = { tone: "live" | "wait" | "stuck" | "failed"; line: string };

/** "Okuyucu sırada · 2 dk": what a job waits for and for how long. */
export const waitLine = (what: string, minutes: number) =>
  `${what} · ${minutes < 1 ? "az önce" : `${Math.round(minutes)} dk`}`;
/** "Takıldı · 12 dk". */
export const stuckLine = (minutes: number) => `Takıldı · ${Math.round(minutes)} dk`;

export type FlowProps = {
  /** The flow's name in the head ("Ekle", "Araştırma"). */
  title: string;
  glyph?: LucideIcon;
  /** The team that does the job, beside the name ("Araştırma ekibi"). */
  team?: string;
  /** The Brain it works on, as a chip; a node instead where the person picks it (Ekle at the HQ). */
  target?: { name: string; colour: Colour } | ReactNode;
  steps: FlowStep[];
  /** The step the person is on, from 0. */
  at: number;
  state: FlowState;
  /** The one question, in page size. */
  question: string;
  /** One sentence under it. */
  sub?: string;
  now?: FlowNow;
  /** The one control of the step, or what the job shows while it runs, or the result. */
  children?: ReactNode;
  /** "Ne olacak". */
  plan: PlanNode[];
  /** The consequence in numbers, left of the foot ("38 dosya · yaklaşık 6 dk · en çok 0,80 $"). */
  sum: string[];
  /** Geri and the one main button, right of the foot. Given "Sola al" (with its motion) while it may fold. */
  actions: ReactNode | ((fold: (() => void) | undefined) => ReactNode);
  onClose?: () => void;
  /** "Sola al": only while the job runs. Then Kapat folds too, so the job never goes out of sight. */
  onFold?: () => void;
  /** The bench: drawn in its box, not over the page. */
  contained?: boolean;
};

const isChip = (t: FlowProps["target"]): t is { name: string; colour: Colour } =>
  !!t && typeof t === "object" && "colour" in t && "name" in t;

/** A job that is still going may fold away; one that ended or has not started closes. */
export const folds = (state: FlowState) =>
  state === "running" || state === "waiting" || state === "stuck";

export function Steps({ steps, at, state }: { steps: FlowStep[]; at: number; state: FlowState }) {
  // Only a job that moves blinks; one that waits says what for, in the middle.
  const moving = state === "running";
  return (
    <ol aria-label="Adımlar" className="grid content-start py-6">
      {steps.map((step, i) => {
        const done = i < at || (state === "result" && i === at);
        const current = i === at && !done;
        return (
          <li
            key={step.name}
            aria-current={current ? "step" : undefined}
            data-step={done ? "done" : current ? "now" : "later"}
            className={`flex gap-3 px-5 py-2.5 ${current ? "bg-grey-2 text-paper" : done ? "text-grey-6" : "text-grey-5"}`}
          >
            <span
              aria-hidden="true"
              className={`grid size-5 flex-none place-items-center border text-lbl ${
                done
                  ? "border-grey-3 bg-grey-3 text-paper"
                  : current && moving
                    ? "border-paper"
                    : current
                      ? "border-paper bg-paper text-night"
                      : "border-grey-4"
              }`}
            >
              {done ? (
                <Icon name="check" size={12} />
              ) : current && moving ? (
                <LiveSign />
              ) : (
                <span className="num">{i + 1}</span>
              )}
            </span>
            <span className="min-w-0">
              <span className="block leading-5 font-medium">{step.name}</span>
              {step.chose && (done || current) && (
                <span className="block truncate text-lbl text-grey-5">{step.chose}</span>
              )}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

/** "Ne olacak": the boxes joined by a wire, top to bottom, the end box last. */
/** The right column's title: what will happen, what happens now, what happened. */
export const planTitle = (state: FlowState) =>
  state === "step" ? "Ne olacak" : state === "result" ? "Ne oldu" : "Şu an";

export function Plan({ nodes, title = "Ne olacak" }: { nodes: PlanNode[]; title?: string }) {
  return (
    <div data-plan="" className="grid content-start">
      <p className="lbl mb-3 text-grey-5">{title}</p>
      {nodes.map((node, i) => (
        <div key={node.name} className="grid">
          <div
            data-node={node.stuck ? "stuck" : node.on ? "on" : node.past ? "past" : "later"}
            className={`relative flex items-center gap-2 overflow-hidden border bg-grey-1 px-3 py-1.5 transition-colors ${
              node.stuck ? "border-risk" : node.on ? "border-paper" : "border-grey-3"
            } ${node.end ? "m-1 outline outline-offset-[3px] outline-grey-3" : ""}`}
          >
            {node.model && (
              <i
                aria-hidden="true"
                className="absolute -top-px -left-px block size-[7px] bg-yellow"
              />
            )}
            {node.mark && <Swatch colour={node.mark} />}
            <span className="min-w-0 flex-1">
              <span className={`block font-medium ${node.past ? "text-grey-6" : ""}`}>
                {node.name}
              </span>
              <span className="block text-lbl text-grey-5">{node.line}</span>
            </span>
            {(node.value || node.on) && (
              <span className="num flex flex-none items-center gap-2 font-medium">
                {node.past && !node.end && <Icon name="check" size={14} className="text-grey-6" />}
                {node.value}
                {node.on && <LiveSign />}
              </span>
            )}
            {!node.value && !node.on && node.agent && (
              <span className="flex-none text-lbl text-grey-5">{node.agent}</span>
            )}
            {node.progress !== undefined && (
              <progress
                aria-hidden="true"
                data-node-bar=""
                value={node.progress}
                max={100}
                className={`absolute bottom-0 left-0 block h-0.5 w-full appearance-none bg-transparent [&::-webkit-progress-bar]:bg-transparent [&::-webkit-progress-value]:transition-[width] [&::-webkit-progress-value]:duration-(--nw-panel) [&::-webkit-progress-value]:ease-(--nw-ease) ${
                  node.on
                    ? "[&::-webkit-progress-value]:bg-paper [&::-moz-progress-bar]:bg-paper"
                    : node.past
                      ? "[&::-webkit-progress-value]:bg-grey-3 [&::-moz-progress-bar]:bg-grey-3"
                      : "[&::-webkit-progress-value]:bg-grey-4 [&::-moz-progress-bar]:bg-grey-4"
                }`}
              />
            )}
          </div>
          {node.gate && (
            <p className="mt-1.5 ml-[22px] flex items-center gap-2 text-lbl text-grey-5">
              <i aria-hidden="true" className="block h-px w-5 bg-grey-4" />
              <i aria-hidden="true" className="block size-[9px] bg-paper" />
              <i aria-hidden="true" className="block h-px w-5 bg-grey-4" />
              {node.gate}
            </p>
          )}
          {i < nodes.length - 1 && (
            <i aria-hidden="true" className="ml-[22px] block h-3 border-l border-grey-4" />
          )}
        </div>
      ))}
    </div>
  );
}

/**
 * A row of figures in the middle: "38 okunacak", "1 okunamıyor". A risk one has a risk edge; one that
 * needs the person has the square.
 */
export function FlowFigures({
  items,
}: {
  items: { n: string; label: string; tone?: "risk" | "needs" }[];
}) {
  return (
    <dl className="grid w-full grid-cols-4 border-y border-grey-2">
      {items.map((item) => (
        <div
          key={item.label}
          className={`grid content-start gap-1 border-l-2 py-3 pl-3 ${item.tone === "risk" ? "border-risk" : "border-transparent"}`}
        >
          <dt className="order-last text-grey-5">{item.label}</dt>
          <dd className="flex items-center gap-2 text-title font-medium">
            {item.n}
            {item.tone === "needs" && <NeedsSign />}
          </dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * The live sign: the one yellow square (upload/Alive), blinking while the job moves (the live blink,
 * the one loop design/README.md allows). Yellow means "alive or needs you"; in this part it is drawn
 * here and nowhere else (Muhammed's yes, 10 Dec; parts.test.tsx holds it).
 */
function LiveSign() {
  return <Alive className="live-blink" />;
}

/** What needs the person, on a figure: the same square, still. */
function NeedsSign() {
  return <Alive />;
}

const NOW_TONE: Record<FlowNow["tone"], string> = {
  live: "border-grey-3 text-grey-6",
  wait: "border-grey-3 text-grey-6",
  stuck: "border-risk text-paper",
  failed: "border-risk text-paper",
};

/** The flow window's box: drawn alone on the bench, inside the popup over the page. */
export function FlowPanel({
  title,
  glyph,
  team,
  target,
  steps,
  at,
  state,
  question,
  sub,
  now,
  children,
  plan,
  sum,
  actions,
  onClose,
  onFold,
  contained = false,
}: FlowProps) {
  const bad = state === "stuck" || state === "failed";
  return (
    <section
      data-part="flow"
      data-flow={state}
      aria-label={title}
      className={`${contained ? "relative h-[704px]" : "h-[min(704px,calc(100vh-144px))]"} grid w-[min(1160px,calc(100vw-144px))] grid-rows-[56px_minmax(0,1fr)_72px] border border-grey-3 bg-night`}
    >
      <div className="flex items-center gap-3 border-b border-grey-2 pr-3 pl-5">
        {glyph && <Glyph glyph={glyph} />}
        <h2 className="text-head font-medium">{title}</h2>
        {team && <span className="text-grey-5">{team}</span>}
        {isChip(target) ? (
          <span className="flex h-6 items-center gap-2 border border-grey-3 px-2">
            <Swatch colour={target.colour} />
            {target.name}
          </span>
        ) : (
          target
        )}
        <span className="flex-1" />
        <Button
          kind="icon"
          icon="close"
          label={folds(state) && onFold ? "Sola al" : "Kapat"}
          keys="Esc"
          onPress={folds(state) && onFold ? onFold : onClose}
        />
      </div>
      <div className="grid min-h-0 grid-cols-[216px_minmax(0,1fr)_328px]">
        <div className="min-h-0 overflow-y-auto border-r border-grey-2">
          <Steps steps={steps} at={at} state={state} />
        </div>
        <div className="flex min-h-0 flex-col gap-4 overflow-y-auto px-10 py-8">
          <h3 className="text-title font-medium">{question}</h3>
          {sub && <p className="text-grey-6">{sub}</p>}
          {now && (
            <p
              role={bad ? "alert" : now.tone === "wait" ? "status" : undefined}
              data-now={now.tone}
              className={`flex items-center gap-2 border-l-2 py-1 pl-3 ${NOW_TONE[now.tone]}`}
            >
              {now.tone === "live" && <LiveSign />}
              {now.line}
            </p>
          )}
          {children && (
            // A column, so one child may take the rest of the height (Ekle's drop target, with flex-1).
            <div className="mt-2 flex flex-1 flex-col items-start gap-4">{children}</div>
          )}
        </div>
        <aside className="min-h-0 overflow-y-auto border-l border-grey-2 p-6">
          {plan.length > 0 && (
            <Plan nodes={plan} title={planTitle(state === "failed" ? "step" : state)} />
          )}
        </aside>
      </div>
      <footer className="flex items-center gap-3 border-t border-grey-2 px-5">
        <p
          data-sum=""
          className={`flex min-w-0 flex-1 items-center gap-4 truncate ${bad ? "text-risk" : "text-grey-6"}`}
        >
          {sum.map((part, i) => (
            <span key={part} className={i === 0 ? `font-medium ${bad ? "" : "text-paper"}` : ""}>
              {part}
            </span>
          ))}
        </p>
        {typeof actions === "function" ? actions(folds(state) ? onFold : undefined) : actions}
      </footer>
    </section>
  );
}

const CELLS = Array.from({ length: 12 }, (_, i) => i);

function Glyph({ glyph: G, size = 20 }: { glyph: LucideIcon; size?: number }) {
  return (
    <G
      aria-hidden="true"
      size={size}
      strokeWidth={1.6}
      strokeLinecap="square"
      strokeLinejoin="miter"
      className="flex-none"
    />
  );
}

/**
 * Where the window folds to: the job's tile on the left strip when the page draws it, else the strip's
 * list of jobs, else its starters. The strip is the frame's; the window only looks for it.
 */
function foldTarget(job?: string): Element | null {
  return (
    (job ? document.querySelector(`[data-job-id="${CSS.escape(job)}"]`) : null) ??
    document.querySelector("[data-jobs]") ??
    document.querySelector("[data-starters]")
  );
}

/** Shrinks the box into the tile in 320 (--nw-panel), then calls done. No motion when asked for none. */
function shrinkInto(box: HTMLElement | null, job: string | undefined, done: () => void) {
  const to = foldTarget(job)?.getBoundingClientRect();
  if (
    !box ||
    !to ||
    window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ||
    !box.animate
  )
    return done();
  const from = box.getBoundingClientRect();
  const dx = to.left + to.width / 2 - (from.left + from.width / 2);
  const dy = to.top + to.height / 2 - (from.top + from.height / 2);
  const motion = box.animate(
    [
      { transform: "none", opacity: 1 },
      {
        transform: `translate(${dx}px, ${dy}px) scale(${to.width / from.width}, ${to.height / from.height})`,
        opacity: 0,
      },
    ],
    { duration: panelMs(box), easing: "cubic-bezier(0.2, 0, 0, 1)", fill: "forwards" },
  );
  // Once folded the window is gone; the held last frame is let go so nothing invisible stays.
  const end = () => {
    done();
    motion.cancel();
  };
  motion.finished.then(end, end);
}

/** --nw-panel in ms, also as the bench's slow motion writes it ("calc(320ms * 5)"). */
export function panelMs(el: Element): number {
  const raw = getComputedStyle(el).getPropertyValue("--nw-panel");
  const ms = Number.parseFloat(/([\d.]+)\s*ms/.exec(raw)?.[1] ?? "");
  const times = Number.parseFloat(/\*\s*([\d.]+)/.exec(raw)?.[1] ?? "1");
  return Number.isFinite(ms) ? ms * (Number.isFinite(times) ? times : 1) : 320;
}

/**
 * The flow over the page: centred, never nearer than 72 to an edge, the page dimmed. Esc or a press
 * on the dimmed page closes it; while its job goes on it folds into the job's tile instead.
 */
export function Flow({
  open,
  job,
  onClose,
  onFold,
  initialFocus,
  ...panel
}: Omit<FlowProps, "contained" | "onClose" | "onFold"> & {
  open: boolean;
  /** Where focus lands when the window opens (a name field); else the window's first control. */
  initialFocus?: RefObject<HTMLElement | null>;
  /** The job's id once it started: the fold finds its tile by it. */
  job?: string;
  onClose: () => void;
  /**
   * The window folded into the tile: the caller sets open to false here (the tile opens it again) and
   * keeps the job. Focus goes to the tile.
   */
  onFold?: () => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const folding = useRef(false);
  const folded = useRef(false);
  const fold = () => {
    if (folding.current || !onFold) return;
    folding.current = true;
    shrinkInto(box.current, job, () => {
      folding.current = false;
      folded.current = true;
      onFold();
    });
  };
  if (open) folded.current = false;
  const leave = folds(panel.state) && onFold ? fold : onClose;
  const leaveRef = useRef(leave);
  leaveRef.current = leave;
  // Esc: in a field that holds text, or in a list, menu or picker inside the window, it is theirs;
  // otherwise the window leaves (folds while the job goes on).
  useEffect(() => {
    if (!open) return;
    const keys = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      const field = event.target;
      if (
        (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) &&
        field.value !== ""
      )
        return;
      if (
        field instanceof Element &&
        field.closest("[role=listbox], [role=menu], [role=combobox], [aria-expanded=true]")
      )
        return;
      event.preventDefault();
      event.stopPropagation();
      leaveRef.current();
    };
    window.addEventListener("keydown", keys, true);
    return () => window.removeEventListener("keydown", keys, true);
  }, [open]);
  return (
    <Base.Root
      open={open}
      onOpenChange={(next, details) => {
        if (next || details.reason === "escape-key") return;
        leaveRef.current();
      }}
    >
      <Base.Portal>
        <Base.Backdrop
          data-flow-dim=""
          className={`fixed inset-0 bg-night opacity-75 transition-opacity data-[ending-style]:opacity-0 ${LAYER.dialog}`}
        />
        <Base.Popup
          initialFocus={initialFocus ?? true}
          finalFocus={() =>
            folded.current ? ((foldTarget(job) as HTMLElement | null) ?? true) : true
          }
          className={`fixed top-1/2 left-1/2 -translate-1/2 outline-none ${LAYER.dialog} ${look.closing}`}
        >
          <div ref={box} className="rise-in">
            <FlowPanel {...panel} onClose={onClose} onFold={onFold ? fold : undefined} />
          </div>
        </Base.Popup>
      </Base.Portal>
    </Base.Root>
  );
}

/**
 * A folded flow on the left strip, as the bench draws it (72 × 56): the kind, the Brain's square, a
 * short count, a 2 px line of how far it is, the live blink while it runs; risk and the minutes when
 * stuck. A press opens the window again. The strip's own tile (shell/) draws the live one.
 */
export function FlowTile({
  glyph,
  colour,
  count,
  part,
  state,
  minutes,
  label,
  job,
  onOpen,
}: {
  /** The job's id: the window folds into the tile that carries it. */
  job?: string;
  glyph: LucideIcon;
  colour: Colour;
  count: string;
  /** How far, 0 to 1. */
  part: number;
  state: "running" | "waiting" | "stuck" | "result";
  minutes?: number;
  label: string;
  onOpen?: () => void;
}) {
  const steps = Math.round(Math.min(1, Math.max(0, part)) * 12);
  return (
    <button
      type="button"
      data-part="flowtile"
      data-job-id={job}
      data-tile={state}
      aria-label={label}
      title={label}
      onPointerDown={press.onPointerDown}
      onClick={onOpen}
      className={`relative grid h-14 w-[72px] cursor-pointer place-items-center content-center gap-1 border bg-night hov:bg-grey-2 prs:bg-grey-3 ${look.motion} ${look.focus} ${
        state === "stuck" ? "border-risk" : "border-grey-2"
      }`}
    >
      <span className="flex items-center gap-1.5">
        <Glyph glyph={glyph} size={16} />
        <Swatch colour={colour} />
        {state === "running" && <LiveSign />}
      </span>
      <span className={`num ${state === "stuck" ? "text-risk" : "text-grey-6"}`}>
        {state === "stuck" ? `${minutes ?? 0} dk` : count}
      </span>
      <span aria-hidden="true" className="absolute inset-x-0 bottom-0 grid h-0.5 grid-cols-12">
        {CELLS.map((i) => (
          <i
            key={i}
            className={i < steps ? (state === "stuck" ? "bg-risk" : "bg-paper") : "bg-grey-2"}
          />
        ))}
      </span>
    </button>
  );
}
