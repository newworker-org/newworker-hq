// Switch (design/README.md 11.4): 32 × 16, the label on the left; on paper, off grey-3. A switch
// that stops or holds work asks one line of reason first. Every switch is a Geçmiş line (the
// caller writes it). Copies GitHub's settings switches. Built on Base UI's Switch.

import { Switch as Base } from "@base-ui/react/switch";
import { useId, useState } from "react";
import { ErrorLine, LoadLine } from "./Busy.js";
import { Button } from "./Button.js";
import { Field } from "./Field.js";
import { look, press, type State, stateAttrs } from "./state.js";

export function Switch({
  label,
  on: startOn = false,
  holds = false,
  onChange,
  loading = false,
  error,
  force,
  asking: startAsking = false,
}: {
  label: string;
  on?: boolean;
  /** Turning it on stops or holds work: one line of reason first. */
  holds?: boolean;
  onChange?: (on: boolean, reason?: string) => void;
  loading?: boolean;
  error?: string;
  force?: State;
  /** The bench: drawn while it asks for the reason. */
  asking?: boolean;
}) {
  const id = useId();
  const [on, setOn] = useState(startOn);
  const [asking, setAsking] = useState(startAsking);
  const [reason, setReason] = useState("");
  const busy = loading || force === "loading";
  const failed = error ?? (force === "error" ? "Değiştirilemedi. Yeniden deneyin." : undefined);
  return (
    <div data-part="switch" className="grid gap-2">
      <div className="flex items-center justify-between gap-6">
        <label htmlFor={id} className="text-grey-6">
          {label}
        </label>
        <Base.Root
          id={id}
          checked={on}
          readOnly={busy}
          {...stateAttrs(busy ? "loading" : failed ? "error" : "rest", force)}
          onPointerDown={press.onPointerDown}
          onCheckedChange={(next) => {
            if (next && holds) {
              setAsking(true);
              return;
            }
            setOn(next);
            onChange?.(next);
          }}
          className={`relative inline-flex h-4 w-8 flex-none cursor-pointer items-center border p-px ${failed ? "border-risk" : "border-grey-3"} bg-grey-3 data-[checked]:border-paper data-[checked]:bg-paper hov:border-grey-5 prs:bg-grey-4 ${look.motion} ${look.focus}`}
        >
          <Base.Thumb className="block size-3 bg-night transition-transform data-[checked]:translate-x-4" />
          {busy && <LoadLine />}
          {failed && <ErrorLine>{failed}</ErrorLine>}
        </Base.Root>
      </div>
      {asking && (
        <div className="grid gap-2">
          <Field label="Neden? (bir satır)" value={reason} onChange={setReason} />
          <div className="flex gap-2">
            <Button
              size="S"
              kind="main"
              label="Aç"
              onPress={() => {
                setAsking(false);
                setOn(true);
                onChange?.(true, reason);
              }}
            />
            <Button size="S" label="Vazgeç" onPress={() => setAsking(false)} />
          </div>
        </div>
      )}
    </div>
  );
}
