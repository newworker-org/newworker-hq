// Moving in the workspace. Every address stands under /c/alan, and is written in one place (at).

import { useRouter, useRouterState } from "@tanstack/react-router";
import { type ReactNode, useMemo } from "react";
import { look, press } from "../ui/parts/state.js";

export const BASE = "/c/alan";

const team = (key: string) => `/ekipler/${key}`;
/** Every page's address, under BASE. */
export const at = {
  home: "/",
  approvals: (id?: string) => (id ? `/onaylar/${encodeURIComponent(id)}` : "/onaylar"),
  memory: "/hafiza",
  log: "/kayitlar",
  system: (product?: string) => (product ? `/sistem/${product}` : "/sistem"),
  catalogue: "/ekip-ekle",
  usage: "/kullanim",
  people: "/kisiler",
  connections: "/baglantilar",
  settings: "/ayarlar",
  setup: "/kurulum",
  team,
  cases: (key: string) => `${team(key)}/dosyalar`,
  case: (key: string, no: number, tab?: string) =>
    `${team(key)}/dosyalar/${no}${tab ? `/${tab}` : ""}`,
  runs: (key: string) => `${team(key)}/calismalar`,
  run: (key: string, id: string) => `${team(key)}/calismalar/${id}`,
  start: (key: string) => `${team(key)}/baslat`,
  outputs: (key: string) => `${team(key)}/ciktilar`,
  performance: (key: string) => `${team(key)}/performans`,
  config: (key: string, section?: string) =>
    `${team(key)}/yapilandirma${section ? `/${section}` : ""}`,
};

/** What stands after the "?" of an address. An empty value leaves it. */
export type Search = Record<string, string | undefined>;

/** What every address of the app stands under: the workspace's, or the hub's where the same parts are used there. */
const base = (router: { basepath: string }) => `/${router.basepath.replace(/^\/+|\/+$/g, "")}`;

export function useGo() {
  const router = useRouter();
  return useMemo(
    () => ({
      to: (path: string, search: Search = {}) =>
        void router.navigate({ to: path, search } as never),
      /** Changes what the page is asked for, without a step of its own for "back". */
      ask: (search: Search) =>
        void router.navigate({
          to: router.state.location.pathname,
          search: { ...(router.state.location.search as Search), ...search },
          replace: true,
        } as never),
      back: () => router.history.back(),
      href: (path: string, search: Search = {}) => {
        const words = Object.entries(search).filter(([, v]) => v !== undefined) as string[][];
        const asked = words.length > 0 ? `?${new URLSearchParams(words)}` : "";
        return router.history.createHref(`${base(router)}${path === "/" ? "" : path}${asked}`);
      },
    }),
    [router],
  );
}

export const usePath = () => useRouterState({ select: (s) => s.location.pathname });
export const useSearch = () => useRouterState({ select: (s) => s.location.search as Search });

/** A link to a page of the workspace: a press goes there, a new tab opens the same address. */
export function L({
  to,
  search,
  className = "",
  children,
  label,
  here,
  onGo,
  open,
}: {
  to: string;
  search?: Search;
  className?: string;
  children: ReactNode;
  /** Read out in place of the words. */
  label?: string;
  /** This is the page one is on. */
  here?: boolean;
  onGo?: () => void;
  /** What a press does in place of going there (the hub's windows count their own steps). */
  open?: () => void;
}) {
  const go = useGo();
  return (
    <a
      href={go.href(to, search)}
      aria-label={label}
      aria-current={here ? "page" : undefined}
      onPointerDown={press.onPointerDown}
      onClick={(event) => {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
        event.preventDefault();
        onGo?.();
        if (open) open();
        else go.to(to, search);
      }}
      className={`${look.motion} ${look.focus} ${className}`}
    >
      {children}
    </a>
  );
}
