// The one window of the workspace: in the middle, for one short thing (a source, an answer). It never comes from the
// side, and a second one never lies over it.

import { Dialog } from "@base-ui/react/dialog";
import { X } from "lucide-react";
import type { ReactNode } from "react";
import { LAYER } from "../../ui/layers.js";
import { Button } from "../../ui/parts/Button.js";
import { look } from "../../ui/parts/state.js";

export function Box({
  open,
  onClose,
  title,
  side,
  children,
  foot,
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  /** At the head's right, before the cross. */
  side?: ReactNode;
  children: ReactNode;
  foot?: ReactNode;
}) {
  return (
    <Dialog.Root open={open} onOpenChange={(next) => !next && onClose()}>
      <Dialog.Portal>
        <Dialog.Backdrop
          className={`fixed inset-0 bg-night opacity-60 transition-opacity data-[ending-style]:opacity-0 ${LAYER.dialog}`}
        />
        <Dialog.Popup
          className={`fixed top-1/2 left-1/2 flex max-h-[84vh] w-160 max-w-[calc(100vw-32px)] -translate-x-1/2 -translate-y-1/2 flex-col border border-grey-3 bg-grey-1 text-paper outline-none ${LAYER.dialog} ${look.closing}`}
        >
          <header className="flex h-12 flex-none items-center gap-3 border-b border-grey-2 pr-2 pl-5">
            <Dialog.Title className="min-w-0 flex-1 truncate font-medium">{title}</Dialog.Title>
            {side}
            <Button kind="icon" label="Kapat" keys="Esc" glyph={X} onPress={onClose} />
          </header>
          <div className="min-h-0 flex-1 overflow-auto p-5">{children}</div>
          {foot && (
            <footer className="flex flex-none flex-wrap items-center justify-end gap-2 border-t border-grey-2 px-5 py-3">
              {foot}
            </footer>
          )}
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
