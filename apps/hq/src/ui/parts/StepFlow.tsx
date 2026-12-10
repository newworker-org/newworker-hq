// Step flow: Ekle, Araştır, Yeni Beyin (design/README.md 11.4, and the lead's ruling of 10 Dec
// after the live review): ONE focused window in the middle of the screen. The steps are named at
// the top; Geri keeps what was typed; nothing is spent before the last press; Esc asks first only
// when something was entered. Copies Vercel's new-project flow.
//
// No scrim: the dialog is the only part that dims the page (11.4). It stands on the dialog's layer
// and takes the focus (Base UI's Dialog); the page behind stays as it was.

import { Dialog as Base } from "@base-ui/react/dialog";
import { type KeyboardEvent, type ReactNode, useEffect, useRef, useState } from "react";
import { Icon } from "../../shell/icons.js";
import { LAYER } from "../layers.js";
import { Button } from "./Button.js";
import { type Colour, Swatch } from "./Swatch.js";
import { look } from "./state.js";

export type Values = Record<string, string>;
export type FlowStep = {
  name: string;
  body: (values: Values, set: (key: string, value: string) => void) => ReactNode;
  /** May the person go on? Default: yes. */
  ready?: (values: Values) => boolean;
  /** What to do first, said when the person presses on too early. */
  need?: string;
};
export type Phase = "step" | "asking" | "loading" | "error" | "done";

/** The names of the steps: done ones with a tick, the current one underlined in paper. Never yellow. */
function StepNames({ steps, at, finished }: { steps: FlowStep[]; at: number; finished: boolean }) {
  return (
    <ol aria-label="Adımlar" className="flex flex-wrap items-center gap-x-6">
      {steps.map((step, i) => {
        const state = finished || i < at ? "done" : i === at ? "now" : "later";
        return (
          <li
            key={step.name}
            aria-current={state === "now" ? "step" : undefined}
            className={`lbl flex h-6 items-center gap-1.5 border-b-2 ${
              state === "now" ? "border-paper text-paper" : "border-transparent"
            } ${state === "done" ? "text-grey-6" : state === "later" ? "text-grey-5" : ""}`}
          >
            {state === "done" ? (
              <Icon name="check" size={14} />
            ) : (
              <span className="num">{i + 1}</span>
            )}
            {step.name}
          </li>
        );
      })}
    </ol>
  );
}

export type StepFlowProps = {
  title: string;
  /** The Brain it works on, in the head, the same everywhere; null: none picked yet. */
  brain: (values: Values) => { name: string; colour: Colour } | null;
  steps: FlowStep[];
  /** The last press, the only one that spends ("Başlat", "Beyni kur"). */
  last: string;
  /** Runs the last press. Resolves with the done sentence, or throws with what went wrong. */
  run?: (values: Values) => Promise<string>;
  onClose?: () => void;
  /** The bench: where it starts. */
  start?: { at?: number; values?: Values; phase?: Phase; line?: string };
  contained?: boolean;
  /** Over the page, Base UI's dialog hears Esc first; it hands the key to the flow through this. */
  bindEscape?: (onEscape: () => void) => void;
};

export function StepFlowPanel({
  title,
  brain,
  steps,
  last,
  run,
  onClose,
  start = {},
  contained = false,
  bindEscape,
}: StepFlowProps) {
  const [at, setAt] = useState(start.at ?? 0);
  const [values, setValues] = useState<Values>(start.values ?? {});
  const [phase, setPhase] = useState<Phase>(start.phase ?? "step");
  const [line, setLine] = useState(start.line ?? "");
  const [missing, setMissing] = useState(false);
  const step = steps[at] as FlowStep;
  const entered = Object.values(values).some((v) => v.trim() !== "");
  const ready = step.ready ? step.ready(values) : true;
  const head = brain(values);
  const go = async () => {
    if (!ready) return setMissing(true);
    setMissing(false);
    if (at < steps.length - 1) return setAt(at + 1);
    setPhase("loading");
    try {
      setLine(run ? await run(values) : "Başladı.");
      setPhase("done");
    } catch (error) {
      setLine(error instanceof Error ? error.message : "Başlatılamadı. Yeniden deneyin.");
      setPhase("error");
    }
  };
  const onEscape = () => {
    if (phase === "asking") setPhase("step");
    else if (entered && phase === "step") setPhase("asking");
    else onClose?.();
  };
  bindEscape?.(onEscape);
  const keys = (event: KeyboardEvent) => {
    if (event.key !== "Escape" || event.defaultPrevented) return;
    event.preventDefault();
    event.stopPropagation();
    onEscape();
  };
  return (
    <section
      data-part="stepflow"
      aria-label={title}
      onKeyDown={keys}
      className={`${contained ? "relative" : ""} flex w-[640px] max-w-full flex-col border border-grey-3 bg-night`}
    >
      <header className="flex h-8 flex-none items-center gap-2 border-b border-grey-2 pl-3">
        {head ? (
          <>
            <Swatch colour={head.colour} />
            <span className="lbl text-grey-5">{head.name}</span>
          </>
        ) : (
          <span className="lbl text-grey-5">Beyin seçilmedi</span>
        )}
        <h2 className="min-w-0 flex-1 truncate font-medium">{title}</h2>
        <Button
          kind="icon"
          icon="close"
          label="Kapat"
          keys="Esc"
          onPress={() => (entered && phase === "step" ? setPhase("asking") : onClose?.())}
        />
      </header>
      <div className="grid gap-6 p-6">
        <StepNames steps={steps} at={at} finished={phase === "done"} />
        {phase === "done" ? (
          <p role="status" className="text-head">
            {line}
          </p>
        ) : (
          <div className="grid min-h-[160px] content-start gap-4">
            {step.body(values, (k, v) => setValues({ ...values, [k]: v }))}
          </div>
        )}
        {missing && !ready && (
          <p role="alert" className="text-grey-6">
            {step.need ?? "Önce bu adımı doldurun."}
          </p>
        )}
        {phase === "error" && (
          <p role="alert" className="border-l-2 border-risk pl-3 text-grey-6">
            {line}
          </p>
        )}
        {phase === "asking" ? (
          <div
            role="alertdialog"
            aria-label="Çıkılsın mı?"
            className="flex items-center gap-3 border-t border-grey-2 pt-4"
          >
            <p className="flex-1 text-grey-6">Yazdıklarınız silinecek. Çıkılsın mı?</p>
            <Button label="Kal" onPress={() => setPhase("step")} />
            <Button kind="danger" label="Çık" onPress={onClose} />
          </div>
        ) : phase === "done" ? (
          <div className="flex justify-end border-t border-grey-2 pt-4">
            <Button kind="main" label="Kapat" onPress={onClose} />
          </div>
        ) : (
          <div className="flex items-center gap-3 border-t border-grey-2 pt-4">
            {at > 0 && phase !== "loading" && (
              <Button label="Geri" icon="back" onPress={() => setAt(at - 1)} />
            )}
            <span className="flex-1" />
            {at === steps.length - 1 && (
              <p className="num text-grey-5">Bu adıma kadar hiçbir şey harcanmadı.</p>
            )}
            <Button
              kind="main"
              label={phase === "error" ? "Tekrar dene" : at < steps.length - 1 ? "İleri" : last}
              loading={phase === "loading"}
              waitLine="Sunucu bekleniyor"
              onPress={() => void go()}
            />
          </div>
        )}
      </div>
    </section>
  );
}

/** The flow over the page: centred, focused, no scrim. Closing fades in 180. */
export function StepFlow({
  open,
  onOpenChange,
  ...flow
}: StepFlowProps & { open: boolean; onOpenChange: (open: boolean) => void }) {
  const leave = useRef<() => void>(() => onOpenChange(false));
  // Esc is the flow's own (it asks first when something was entered). It is heard before Base UI's
  // dialog, which would close at once. In a field that holds text, Esc is the field's (it clears).
  useEffect(() => {
    if (!open) return;
    const keys = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Escape") return;
      const field = event.target;
      if (
        (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) &&
        field.value !== ""
      )
        return;
      event.preventDefault();
      event.stopPropagation();
      leave.current();
    };
    window.addEventListener("keydown", keys, true);
    return () => window.removeEventListener("keydown", keys, true);
  }, [open]);
  return (
    <Base.Root
      open={open}
      onOpenChange={(next, details) => {
        if (!next && details.reason === "escape-key") return;
        onOpenChange(next);
      }}
    >
      <Base.Portal>
        <Base.Popup
          className={`fixed top-1/2 left-1/2 -translate-1/2 outline-none ${LAYER.dialog} ${look.closing}`}
        >
          <div className="rise-in">
            <StepFlowPanel
              {...flow}
              onClose={() => onOpenChange(false)}
              bindEscape={(fn) => {
                leave.current = fn;
              }}
            />
          </div>
        </Base.Popup>
      </Base.Portal>
    </Base.Root>
  );
}
