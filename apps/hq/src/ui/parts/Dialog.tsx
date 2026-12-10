// Dialog (design/README.md 11.4): 480, centred; the only part that dims the page. Only for a
// danger act, a spend over its cap, or leaving unsaved work; a typed name for what cannot be
// undone. Main action on the right; Esc and the scrim cancel. Copies GitHub's delete-repository
// dialog. Built on Base UI's Dialog.
//
// The scrim has no token of its own (design/README.md, Tokens: "the app uses the grey ladder, night
// and paper"). It is night, made see-through by opacity on the scrim element alone.

import { Dialog as Base } from "@base-ui/react/dialog";
import { type ReactNode, useState } from "react";
import { LAYER } from "../layers.js";
import { Button } from "./Button.js";
import { Field } from "./Field.js";
import { look } from "./state.js";

export type DialogBodyProps = {
  title: string;
  /** What will be lost, or what it will cost. At most three lines. */
  lines: string[];
  /** The name to type for what cannot be undone. */
  typeName?: string;
  act: string;
  danger?: boolean;
  onAct?: () => void;
  onCancel?: () => void;
  loading?: boolean;
  error?: string;
  /** The bench: what is typed already. */
  typed?: string;
};

/** The dialog's box: drawn alone on the bench, inside Base UI's popup in the app. */
export function DialogBody({
  title,
  lines,
  typeName,
  act,
  danger = false,
  onAct,
  onCancel,
  loading = false,
  error,
  typed: startTyped = "",
}: DialogBodyProps) {
  const [typed, setTyped] = useState(startTyped);
  const wrong = typeName !== undefined && typed !== "" && typed !== typeName;
  const ready = typeName === undefined || typed === typeName;
  return (
    <div data-part="dialog" className="grid w-[480px] gap-4 border border-grey-3 bg-night p-6">
      <h2 className="text-head font-medium">{title}</h2>
      {lines.map((line) => (
        <p key={line} className="text-grey-6">
          {line}
        </p>
      ))}
      {typeName !== undefined && (
        <Field
          label={`Onaylamak için "${typeName}" yazın`}
          value={typed}
          onChange={setTyped}
          error={wrong ? "Ad tutmuyor. Beynin adını aynen yazın." : undefined}
        />
      )}
      {error && (
        <p role="alert" className="text-grey-6">
          {error}
        </p>
      )}
      <div className="mt-2 flex justify-end gap-3">
        <Button label="Vazgeç" onPress={onCancel} />
        <Button
          kind={danger ? "danger" : "main"}
          label={act}
          loading={loading}
          onPress={() => ready && onAct?.()}
        />
      </div>
    </div>
  );
}

export function Dialog({
  open,
  onOpenChange,
  ...body
}: DialogBodyProps & { open: boolean; onOpenChange: (open: boolean) => void }) {
  return (
    <Base.Root open={open} onOpenChange={onOpenChange}>
      <Base.Portal>
        <Base.Backdrop
          className={`fixed inset-0 bg-night opacity-60 transition-opacity data-[ending-style]:opacity-0 ${LAYER.dialog}`}
        />
        <Base.Popup
          className={`fixed top-1/2 left-1/2 -translate-1/2 outline-none ${LAYER.dialog} ${look.closing}`}
        >
          <div className="rise-in">
            <DialogBody {...body} onCancel={() => onOpenChange(false)} />
          </div>
        </Base.Popup>
      </Base.Portal>
    </Base.Root>
  );
}

/** The scrim drawn in a box (the bench), behind a dialog body. */
export function Scrim({ children, behind }: { children: ReactNode; behind?: ReactNode }) {
  return (
    <div className="relative grid place-items-center p-6">
      {behind && <div className="absolute inset-0 overflow-hidden p-3">{behind}</div>}
      <i aria-hidden="true" className="absolute inset-0 bg-night opacity-60" />
      <div className="relative">{children}</div>
    </div>
  );
}
