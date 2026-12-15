// What Dosyalar remembers in the browser: the width of the Gezgin and whether the right section is open.
// Nothing is sent anywhere.

export const SIDE_MIN = 240;
export const SIDE_MAX = 480;
export const SIDE_DEFAULT = 320;
const SIDE_KEY = "nw.files.side";
const RIGHT_KEY = "nw.files.right";

export const clampSide = (px: number) =>
  Number.isFinite(px) ? Math.min(SIDE_MAX, Math.max(SIDE_MIN, Math.round(px))) : SIDE_DEFAULT;

export function readSide(): number {
  try {
    const raw = localStorage.getItem(SIDE_KEY);
    return raw === null ? SIDE_DEFAULT : clampSide(Number(raw));
  } catch {
    return SIDE_DEFAULT;
  }
}
export function keepSide(px: number): void {
  try {
    localStorage.setItem(SIDE_KEY, String(clampSide(px)));
  } catch {
    // Nothing kept.
  }
}

/** The right section is closed unless the person left it open. */
export function readRight(): boolean {
  try {
    return localStorage.getItem(RIGHT_KEY) === "1";
  } catch {
    return false;
  }
}
export function keepRight(open: boolean): void {
  try {
    localStorage.setItem(RIGHT_KEY, open ? "1" : "0");
  } catch {
    // Nothing kept.
  }
}
