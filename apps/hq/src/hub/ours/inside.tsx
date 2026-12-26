// What our windows share: their padding, what went wrong, and buttons at the foot of a window that belong to its form. The
// window draws its foot apart from its body, so the form puts its buttons there itself.

import { type ReactNode, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { useHubNav } from "../nav.js";
import { sayOurs } from "./api.js";

let foot: HTMLElement | null = null;
const listeners = new Set<() => void>();
const stand = (el: HTMLElement | null) => {
  foot = el;
  for (const tell of listeners) tell();
};
const subscribe = (tell: () => void) => {
  listeners.add(tell);
  return () => void listeners.delete(tell);
};

/** The foot of a window whose body fills it with `InFoot`. */
export const FOOT = { actions: <div ref={stand} className="flex min-w-0 flex-1" /> };
export function InFoot({ children }: { children: ReactNode }) {
  const at = useSyncExternalStore(subscribe, () => foot);
  return at && createPortal(children, at);
}

export const Body = ({ children }: { children: ReactNode }) => (
  <div className="grid gap-6 p-6 max-rail:p-4">{children}</div>
);

export const Wrong = ({ error }: { error: unknown }) =>
  error ? (
    <span role="alert" className="text-(--nw-late-word)">
      {sayOurs(error)}
    </span>
  ) : null;

/** The window has done its work. */
export function useDone() {
  const nav = useHubNav();
  return () => nav.close();
}
