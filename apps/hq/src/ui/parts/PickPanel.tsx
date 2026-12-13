// PickPanel (F2): a word button that opens a panel, not a menu. The panel stays open while the
// reader chooses, so two choices can be compared; Esc, a press outside or the button again shuts it
// and the focus goes back to the button. 360 wide, under its button, right edge on the button's.
// Built on Base UI's Popover. `PickPanelBox` is the same box drawn in place, for the bench.

import { Popover } from "@base-ui/react/popover";
import type { ReactNode } from "react";
import { Icon } from "../../shell/icons.js";
import { LAYER } from "../layers.js";
import { look, press, type State, stateAttrs } from "./state.js";

const trigger = `lbl-plain inline-flex h-8 flex-none cursor-pointer items-center gap-1 border border-grey-3 px-3 text-grey-6 hov:bg-grey-2 hov:text-paper prs:bg-grey-3 data-[popup-open]:bg-grey-2 data-[popup-open]:text-paper ${look.motion} ${look.focus}`;
const box =
  "w-[360px] max-w-[calc(100vw-32px)] border border-grey-2 bg-night p-4 outline-none rise-in";

export function PickPanel({
  open,
  onOpenChange,
  label,
  children,
  title,
  line,
  force,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The button's words: the name and, after it, what is chosen. */
  label: ReactNode;
  title: string;
  /** The one line under the title. */
  line: string;
  children: ReactNode;
  force?: State;
}) {
  return (
    <Popover.Root open={open} onOpenChange={onOpenChange}>
      <Popover.Trigger
        data-part="pick-panel"
        {...stateAttrs("rest", force)}
        onPointerDown={press.onPointerDown}
        className={trigger}
      >
        {label}
        <Icon name="down" size={14} />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner side="bottom" align="end" sideOffset={4} className={LAYER.menu}>
          <Popover.Popup aria-label={title} className={`${box} ${look.closing}`}>
            <PickPanelHead title={title} line={line} />
            {children}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

function PickPanelHead({ title, line }: { title: string; line: string }) {
  return (
    <div className="mb-3">
      <h2 className="text-lead leading-6 text-paper">{title}</h2>
      <p className="text-grey-6">{line}</p>
    </div>
  );
}

/** The open panel drawn in place, for the bench. */
export function PickPanelBox({
  title,
  line,
  children,
}: {
  title: string;
  line: string;
  children: ReactNode;
}) {
  return (
    <section data-part="pick-panel-open" aria-label={title} className={box}>
      <PickPanelHead title={title} line={line} />
      {children}
    </section>
  );
}

/** The button drawn in place, for the bench: open or at rest. */
export function PickPanelButton({ label, open = false }: { label: ReactNode; open?: boolean }) {
  return (
    <button type="button" data-popup-open={open || undefined} className={trigger}>
      {label}
      <Icon name="down" size={14} />
    </button>
  );
}
