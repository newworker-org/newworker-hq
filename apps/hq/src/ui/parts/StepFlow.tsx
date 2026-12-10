// Step flow (Yeni Beyin), design/README.md 11.4: a full reading page; the steps named at the top;
// Geri keeps what was typed; nothing is spent before the last press; Esc asks first if anything was
// typed. Copies Vercel's new-project flow.

import { type ReactNode, useState } from "react";
import { Button } from "./Button.js";
import { Dialog } from "./Dialog.js";
import { ProcessLine } from "./ProcessLine.js";

export type FlowStep = {
  name: string;
  body: (typed: Record<string, string>, set: (key: string, value: string) => void) => ReactNode;
};

export function StepFlow({
  steps,
  last,
  onDone,
  onLeave,
  at: startAt = 0,
  typed: startTyped = {},
  asking: startAsking = false,
}: {
  steps: FlowStep[];
  /** The last press, the only one that spends ("Beyni kur"). */
  last: string;
  onDone?: (typed: Record<string, string>) => void;
  onLeave?: () => void;
  /** The bench: the step shown, what is typed, and the "leave?" question open. */
  at?: number;
  typed?: Record<string, string>;
  asking?: boolean;
}) {
  const [at, setAt] = useState(startAt);
  const [typed, setTyped] = useState(startTyped);
  const [asking, setAsking] = useState(startAsking);
  const step = steps[at] as FlowStep;
  const anyTyped = Object.values(typed).some((v) => v.trim() !== "");
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: Esc anywhere in the flow asks before leaving.
    <div
      data-part="stepflow"
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        if (anyTyped) setAsking(true);
        else onLeave?.();
      }}
      className="mx-auto grid w-full max-w-[720px] gap-6"
    >
      <ProcessLine
        label="Adımlar"
        steps={steps.map((s, i) => ({
          name: `${i + 1}. ${s.name}`,
          state: i < at ? "done" : i === at ? "running" : "waiting",
        }))}
      />
      <div className="grid gap-4">
        {step.body(typed, (key, value) => setTyped({ ...typed, [key]: value }))}
      </div>
      <div className="flex justify-between">
        {at > 0 ? <Button label="Geri" onPress={() => setAt(at - 1)} /> : <span />}
        {at < steps.length - 1 ? (
          <Button kind="main" label="İleri" onPress={() => setAt(at + 1)} />
        ) : (
          <Button kind="main" label={last} onPress={() => onDone?.(typed)} />
        )}
      </div>
      <Dialog
        open={asking}
        onOpenChange={setAsking}
        title="Yazdıklarınız kaybolacak"
        lines={["Bu adımlarda yazdıklarınız kaydedilmedi. Çıkarsanız silinir."]}
        act="Çık"
        danger
        onAct={() => {
          setAsking(false);
          onLeave?.();
        }}
      />
    </div>
  );
}
