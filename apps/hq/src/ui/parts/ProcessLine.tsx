// Process line (design/README.md 11.4): one row of named steps. Waiting grey-5; running the yellow
// square, blinking, with one live sentence; done with its count; failed with its reason; waiting
// long says for what. Copies GitHub Actions' run view.

import { NeedsMark } from "../../waiting/Item.js";

export type Step = {
  name: string;
  state: "waiting" | "running" | "done" | "failed" | "long";
  /** Done: its count ("38"). Running: the live sentence. Failed: why and what to do. Long: for what. */
  note?: string;
};

export function ProcessLine({ steps, label }: { steps: Step[]; label: string }) {
  return (
    <ol
      data-part="process"
      aria-label={label}
      className="flex flex-wrap items-center gap-x-6 gap-y-1"
    >
      {steps.map((step) => (
        <li key={step.name} className="flex h-6 items-center gap-2 whitespace-nowrap">
          {step.state === "running" && (
            <span className="live-blink">
              <NeedsMark />
            </span>
          )}
          {step.state === "failed" && (
            <i aria-hidden="true" className="block size-square bg-risk" />
          )}
          {step.state === "done" && (
            <i aria-hidden="true" className="block size-square border border-grey-5" />
          )}
          <span className={step.state === "waiting" ? "text-grey-5" : "text-paper"}>
            {step.name}
          </span>
          {step.note && (
            <span
              role={
                step.state === "failed" ? "alert" : step.state === "running" ? "status" : undefined
              }
              className={`num ${step.state === "failed" ? "text-grey-6" : "text-grey-5"}`}
            >
              {step.note}
            </span>
          )}
        </li>
      ))}
    </ol>
  );
}
