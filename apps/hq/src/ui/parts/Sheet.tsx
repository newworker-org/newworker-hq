// Sheet (thing, fact, source), design/README.md 11.4: 400 wide on the right, between the bar and
// the strip; slides in 320; the Map does not move; the next thing replaces it; Alt+← goes back.
// Copies Google Maps' place sheet. `contained`: inside a box (the bench), not the screen.

import { type ReactNode, useEffect, useState } from "react";
import { LAYER } from "../layers.js";
import { LoadLine } from "./Busy.js";
import { Button } from "./Button.js";

export function Sheet({
  title,
  kind,
  children,
  onClose,
  onBack,
  loading = false,
  error,
  contained = false,
}: {
  title: string;
  /** "Şey", "Bilgi", "Kaynak". */
  kind: string;
  children?: ReactNode;
  onClose?: () => void;
  /** Alt+←: the thing before. */
  onBack?: () => void;
  loading?: boolean;
  error?: string;
  contained?: boolean;
}) {
  // Closing is 180: it fades, and tells the caller when the fade is over.
  const [closing, setClosing] = useState(false);
  const close = () => setClosing(true);
  useEffect(() => {
    if (contained) return;
    const keys = (event: KeyboardEvent) => {
      if (event.key === "ArrowLeft" && event.altKey && onBack) onBack();
      if (event.key === "Escape" && !event.defaultPrevented) setClosing(true);
    };
    window.addEventListener("keydown", keys);
    return () => window.removeEventListener("keydown", keys);
  }, [contained, onBack]);
  return (
    <aside
      data-part="sheet"
      aria-label={title}
      data-closing={closing || undefined}
      onTransitionEnd={(event) => {
        if (closing && event.target === event.currentTarget) onClose?.();
      }}
      className={`transition-opacity data-[closing]:opacity-0 ${contained ? "absolute top-0 bottom-0" : "fixed top-(--bar-h) bottom-8"} right-0 flex w-[400px] flex-col border-l border-grey-2 bg-night ${LAYER.float} slide-in-right`}
    >
      <header className="relative flex h-12 flex-none items-center gap-2 border-b border-grey-2 px-3">
        {onBack && <Button kind="icon" size="S" icon="back" label="Geri" onPress={onBack} />}
        <div className="min-w-0 flex-1">
          <p className="lbl text-grey-5">{kind}</p>
          <p className="truncate font-medium">{title}</p>
        </div>
        <Button kind="icon" size="S" icon="close" label="Kapat" keys="Esc" onPress={close} />
        {loading && <LoadLine />}
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto p-3">
        {error ? (
          <p role="alert" className="text-grey-6">
            {error}
          </p>
        ) : loading ? (
          <div aria-hidden="true" className="grid gap-2">
            <i className="block h-3 w-4/5 bg-grey-2" />
            <i className="block h-3 w-3/5 bg-grey-2" />
            <i className="block h-3 w-2/3 bg-grey-2" />
          </div>
        ) : (
          children
        )}
      </div>
    </aside>
  );
}
