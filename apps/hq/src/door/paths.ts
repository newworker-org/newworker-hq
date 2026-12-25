// Which addresses under /c are the door's own pages (DoorPage.tsx), and which are their frame (routes.tsx, C2.3).

/** The door's own pages: /c, /c/giris and an invitation's link /c/davet/<token>. Everything else is the frame. */
export function isDoorPage(path: string): boolean {
  const clean = path.length > 1 ? path.replace(/\/+$/, "") : path;
  return clean === "/c" || clean === "/c/giris" || clean.startsWith("/c/davet/");
}

/** The customer's hub and the Panel beside it (src/hub/HubApp.tsx): one app of their own, with their own look. */
export function isHubPage(path: string): boolean {
  return /^\/c\/(is-birligi|panel)(\/|$)/.test(path);
}
