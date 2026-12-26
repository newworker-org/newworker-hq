// The menu at the left, the same in the workspace and in the hub: its rows, the column it stands in, and on a phone the
// button in the bar that opens it over the page.

import { type LucideIcon, X } from "lucide-react";
import type { ReactNode } from "react";
import { BareButton } from "../../ui/parts/Bare.js";
import { Button } from "../../ui/parts/Button.js";
import { L } from "../go.js";
import { W } from "../words.js";

export function Sign({ of: Glyph }: { of: LucideIcon }) {
  return (
    <Glyph
      aria-hidden="true"
      size={16}
      strokeWidth={1.6}
      strokeLinecap="square"
      strokeLinejoin="miter"
      className="flex-none text-grey-5"
    />
  );
}

export function MenuLine({
  to,
  here,
  children,
  onGo,
}: {
  to: string;
  here: boolean;
  children: ReactNode;
  onGo?: () => void;
}) {
  return (
    <L
      to={to}
      here={here}
      onGo={onGo}
      className={`flex h-8.5 items-center gap-3 px-3 -outline-offset-2! max-rail:h-11 ${here ? "bg-grey-2 text-paper" : "text-grey-6 hov:bg-grey-2 hov:text-paper"}`}
    >
      {children}
    </L>
  );
}

export function MenuGroup({ name, children }: { name?: string; children: ReactNode }) {
  return (
    <div className="grid px-2">
      {name && <h2 className="lbl-plain px-3 pb-1.5 font-normal text-grey-5">{name}</h2>}
      {children}
    </div>
  );
}

/** The column of the menu. On a phone it lies over the page while it is `open`. */
export function Side({
  open,
  onClose,
  children,
}: {
  open: boolean;
  onClose: () => void;
  /** The menu. `onGo`: a page was chosen. */
  children: (onGo?: () => void) => ReactNode;
}) {
  return (
    <>
      <aside
        data-noprint=""
        className="flex w-56 flex-none flex-col border-r border-grey-2 max-rail:hidden"
      >
        {children()}
      </aside>
      {open && (
        <div className="absolute inset-0 z-30 flex flex-col bg-night rail:hidden">
          <div className="flex h-11 flex-none items-center justify-between border-b border-grey-2 px-4">
            <span className="font-medium">{W.menu}</span>
            <Button kind="icon" label="Kapat" glyph={X} onPress={onClose} />
          </div>
          {children(onClose)}
        </div>
      )}
    </>
  );
}

export function MenuButton({ onPress }: { onPress: () => void }) {
  return (
    <BareButton
      onPress={onPress}
      label={W.openMenu}
      className="lbl-plain ml-2 h-9 px-2 text-grey-6 rail:hidden"
    >
      {W.menu}
    </BareButton>
  );
}
