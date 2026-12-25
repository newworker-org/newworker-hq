// A link to another page of the hub: a press goes there, a new tab opens the same address.

import type { ReactNode } from "react";
import { look, press } from "../ui/parts/state.js";
import { useHrefs, useHubNav } from "./nav.js";

export function PageLink({
  to,
  className = "",
  children,
}: {
  to: string;
  className?: string;
  children: ReactNode;
}) {
  const nav = useHubNav();
  const href = useHrefs();
  return (
    <a
      href={href(to)}
      onPointerDown={press.onPointerDown}
      onClick={(event) => {
        if (event.metaKey || event.ctrlKey || event.shiftKey) return;
        event.preventDefault();
        nav.page(to);
      }}
      className={`${look.motion} ${look.focus} ${className}`}
    >
      {children}
    </a>
  );
}
