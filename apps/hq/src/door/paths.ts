// Which addresses under /c are the door's own pages (DoorPage.tsx), and which are their frame (routes.tsx, C2.3).

/** The door's own pages: /c, /c/giris and an invitation's link /c/davet/<token>. Everything else is the frame. */
export function isDoorPage(path: string): boolean {
  const clean = path.length > 1 ? path.replace(/\/+$/, "") : path;
  return clean === "/c" || clean === "/c/giris" || clean.startsWith("/c/davet/");
}

/** The two sides of what is behind the sign-in: the hub (src/hub/HubApp.tsx), and the Panel, which is all the rest. */
export type Side = "hub" | "panel";
export const sideOf = (path: string): Side =>
  /^\/c\/is-birligi([/?#]|$)/.test(path) ? "hub" : "panel";
/** The first page of each. */
export const FIRST: Record<Side, string> = { hub: "/c/is-birligi", panel: "/c/bugun" };
