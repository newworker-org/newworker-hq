// A panel: the one box of the workspace. A head with a name, then rows, a form or a figure. No box stands in it
// (design/workspace.md).

import { type ReactNode, useId } from "react";
import { L, type Search } from "../go.js";

export function Panel({
  title,
  count,
  link,
  side,
  children,
  className = "",
  flush = true,
}: {
  title: string;
  count?: number;
  /** Where the whole of it stands. */
  link?: { to: string; label: string; search?: Search };
  /** Something small at the head's right in place of the link. */
  side?: ReactNode;
  children: ReactNode;
  className?: string;
  /** Rows go to the edge. False: the inside has the panel's own air (words, a figure). */
  flush?: boolean;
}) {
  const id = useId();
  return (
    <section aria-labelledby={id} className={`min-w-0 border border-grey-2 bg-grey-1 ${className}`}>
      <header className="flex h-11 items-center gap-3 border-b border-grey-2 px-4">
        <h2 id={id} className="text-lead font-medium">
          {title}
          {count !== undefined && <span className="num ml-2 text-grey-5">{count}</span>}
        </h2>
        <div className="ml-auto flex items-center gap-3">
          {side}
          {link && (
            <L to={link.to} search={link.search} className="lbl-plain text-grey-6 hov:text-paper">
              {link.label}
            </L>
          )}
        </div>
      </header>
      {flush ? children : <div className="p-4">{children}</div>}
    </section>
  );
}

/** One plain sentence where rows would stand, and at most one thing to do. */
export function Nothing({ line, children }: { line: string; children?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-4 px-4 py-5 text-grey-5">
      <p>{line}</p>
      {children}
    </div>
  );
}
