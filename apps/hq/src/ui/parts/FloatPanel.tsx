// Floating panel (groups), design/README.md 11.4: 280 wide, 12 from the edges; closed it is one
// 32 square in its corner; the Map never moves; open or closed is kept per person (in this
// browser). Copies Figma's floating panels.

import { type ReactNode, useState } from "react";
import { LAYER } from "../layers.js";
import { Button } from "./Button.js";

function kept(key: string, fallback: boolean): boolean {
  try {
    const value = localStorage.getItem(`nw.panel.${key}`);
    return value === null ? fallback : value === "1";
  } catch {
    return fallback;
  }
}

export function FloatPanel({
  id,
  title,
  children,
  open: forced,
  contained = false,
}: {
  /** The key its open or closed state is kept under. */
  id: string;
  title: string;
  children: ReactNode;
  /** The bench: drawn open or closed, whatever was kept. */
  open?: boolean;
  contained?: boolean;
}) {
  const [own, setOwn] = useState(() => kept(id, true));
  const open = forced ?? own;
  const set = (next: boolean) => {
    setOwn(next);
    try {
      localStorage.setItem(`nw.panel.${id}`, next ? "1" : "0");
    } catch {
      // A browser that keeps nothing still opens and closes the panel.
    }
  };
  const place = `${contained ? "absolute" : "fixed"} top-3 left-3 ${LAYER.float}`;
  if (!open) {
    return (
      <div data-part="panel" className={`${place} border border-grey-2 bg-night`}>
        <Button kind="icon" icon="menu" label={`${title} aç`} onPress={() => set(true)} />
      </div>
    );
  }
  return (
    <section
      data-part="panel"
      aria-label={title}
      className={`${place} flex max-h-[calc(100%-24px)] w-[280px] flex-col border border-grey-2 bg-night`}
    >
      <header className="flex h-8 flex-none items-center justify-between border-b border-grey-2 pl-3">
        <h2 className="lbl text-grey-5">{title}</h2>
        <Button kind="icon" icon="close" label={`${title} kapat`} onPress={() => set(false)} />
      </header>
      <div className="min-h-0 overflow-y-auto py-1">{children}</div>
    </section>
  );
}
