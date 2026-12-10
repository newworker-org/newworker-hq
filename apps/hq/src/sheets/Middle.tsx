// A window in the middle of the screen, for what is decided between two things or read whole: the
// clash of two facts and a source's text (designs/work-area.md 11b: "looking happens beside, deciding
// between two things happens in the middle"). At most 1,160 by 704, the page dimmed behind it as the
// preview draws it. Esc, the scrim and Kapat close it; the sheet that opened it stays as it was.
//
// Built on Base UI's Dialog, as the band's windows are (frame/PhasePanel.tsx). When the Flow part of
// ui/parts lands (W3.1), this window moves onto it.

import { Dialog } from "@base-ui/react/dialog";
import { type ReactNode, useEffect, useRef } from "react";
import { useKeyboard } from "../shell/keyboard.js";
import { LAYER } from "../ui/layers.js";
import { Button } from "../ui/parts/Button.js";

export function Middle({
  title,
  sub,
  lead,
  foot,
  onClose,
  children,
}: {
  title: string;
  /** Beside the title, in grey: where it belongs ("Örnek Lojistik · Teslim süresi"). */
  sub?: ReactNode;
  /** Before the title: a mark (a square of the area, a file). */
  lead?: ReactNode;
  foot?: ReactNode;
  onClose: () => void;
  children: ReactNode;
}) {
  const { pin } = useKeyboard();
  const box = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  // The frame's Esc lets go of the newest pin first, so Esc closes this window and not the side panel.
  useEffect(() => pin(() => close.current()), [pin]);
  return (
    <Dialog.Root open onOpenChange={(open) => !open && onClose()}>
      <Dialog.Portal>
        <Dialog.Backdrop className={`fixed inset-0 ${LAYER.dialog} bg-night opacity-80`} />
        <Dialog.Popup
          ref={box}
          // The focus rests on the window itself, not on Kapat: a tip opened by the focus would take the first Esc.
          initialFocus={box}
          data-middle=""
          className={`fixed top-1/2 left-1/2 ${LAYER.dialog} flex max-h-[min(704px,calc(100%-48px))] w-[min(1160px,calc(100%-32px))] -translate-1/2 flex-col border border-grey-3 bg-night outline-none`}
        >
          <header className="flex flex-none items-center gap-3 border-b border-grey-2 py-3 pr-3 pl-5">
            {lead}
            <Dialog.Title className="min-w-0 truncate text-head font-medium">{title}</Dialog.Title>
            {sub !== undefined && (
              <span className="min-w-0 flex-1 truncate text-name text-grey-5">{sub}</span>
            )}
            <span className={sub === undefined ? "flex-1" : ""} />
            <Button kind="icon" icon="close" label="Kapat" keys="Esc" onPress={onClose} />
          </header>
          <div className="min-h-0 flex-1 overflow-auto px-5 py-5">{children}</div>
          {foot !== undefined && (
            <footer className="flex flex-none flex-wrap items-center gap-x-6 gap-y-2 border-t border-grey-2 px-5 py-3">
              {foot}
            </footer>
          )}
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
