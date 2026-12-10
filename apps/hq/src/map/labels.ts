// Where the labels of the Map go, on the screen. Pure: the drawing part gives it points and widths
// and gets back boxes, so it is tested without WebGL. No label lies on an earlier label, on a hub
// dot or a ball, or outside the room the Map has (the groups panel and a side panel are not in it).

export type Box = { x: number; y: number; w: number; h: number };
export type Room = { left: number; right: number; top: number; bottom: number };
export type Want = {
  kind: "area" | "thing";
  /** The screen point: the area's centre, or the ball's centre. */
  x: number;
  y: number;
  /** The label's width in px. */
  w: number;
  /** A thing: the ball's radius in px. */
  side: number;
};
/**
 * A dot or a ball on the screen. `hard`: a ball or a lit hub, which no label covers. A small bilgi
 * dot is not hard: it blocks a thing's label, never an area's, so every area keeps its name.
 */
export type Dot = { x: number; y: number; r: number; hard?: boolean };

/**
 * Whether a thing's label is wanted. At rest only the areas are named (they are Gruplar's rows); a
 * thing is named while its area is chosen (`filt`) or a dot of it is selected (`sel`), when Gruplar's
 * open list shows the same names.
 */
export function thingLabelShown(at: {
  filt: number;
  sel: number;
  area: number;
  selThing: number;
  thing: number;
}): boolean {
  if (at.sel >= 0) return at.thing >= 0 && at.thing === at.selThing;
  if (at.filt >= 0) return at.area === at.filt;
  return false;
}

/** The height of a label's box, in px. */
export const LABEL_H = 14;
const APART = 4;
const STEP = 18;

/** The text, or its longest start that with "…" measures at most max px. */
export function cut(text: string, max: number, measure: (s: string) => number): string {
  if (measure(text) <= max) return text;
  let lo = 0;
  let hi = text.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (measure(`${text.slice(0, mid).trimEnd()}…`) <= max) lo = mid;
    else hi = mid - 1;
  }
  return `${text.slice(0, lo).trimEnd()}…`;
}

const inside = (b: Box, r: Room) =>
  b.x >= r.left && b.x + b.w <= r.right && b.y >= r.top && b.y + b.h <= r.bottom;

const meets = (a: Box, b: Box) =>
  a.x < b.x + b.w + APART &&
  a.x + a.w + APART > b.x &&
  a.y < b.y + b.h + APART &&
  a.y + a.h + APART > b.y;

export const onDot = (b: Box, d: Dot) => {
  const nx = Math.min(Math.max(d.x, b.x), b.x + b.w);
  const ny = Math.min(Math.max(d.y, b.y), b.y + b.h);
  const r = d.r + 2;
  return (nx - d.x) ** 2 + (ny - d.y) ** 2 < r * r;
};

/** A box for each want, in order, or null where there is no free place. */
export function fitLabels(
  wants: Want[],
  room: Room,
  dots: Dot[],
  maxThings = Infinity,
): (Box | null)[] {
  const done: Box[] = [];
  let things = 0;
  return wants.map((want) => {
    // Past the cap a thing's label is not tried at all.
    if (want.kind === "thing" && things >= maxThings) return null;
    const free = (b: Box) => inside(b, room) && !done.some((d) => meets(b, d));
    let found: Box | null = null;
    if (want.kind === "area") {
      // An area's name always shows (part 13): first a place clear of every hub, near its own
      // spot along the slice's edge; else one clear only of the other names.
      if (want.w <= room.right - room.left) {
        const tries: Box[] = [];
        for (const dy of [0, -STEP, STEP, -2 * STEP, 2 * STEP, -3 * STEP, 3 * STEP])
          for (const dx of [0, -want.w / 2, want.w / 2, -want.w, want.w]) {
            const x = Math.min(Math.max(want.x - want.w / 2 + dx, room.left), room.right - want.w);
            const y = Math.min(
              Math.max(want.y - LABEL_H / 2 + dy, room.top),
              room.bottom - LABEL_H,
            );
            tries.push({ x, y, w: want.w, h: LABEL_H });
          }
        found =
          tries.find((b) => free(b) && !dots.some((d) => d.hard && onDot(b, d))) ??
          tries.find(free) ??
          null;
      }
    } else {
      const y = want.y - LABEL_H / 2;
      // Clear of its ball: the label starts past the ball's edge, never on it.
      const right = want.x + want.side + 6;
      const left = want.x - want.side - 6 - want.w;
      for (const x of right + want.w > room.right ? [left, right] : [right, left]) {
        const b = { x, y, w: want.w, h: LABEL_H };
        if (free(b) && !dots.some((d) => onDot(b, d))) {
          found = b;
          break;
        }
      }
    }
    if (found) {
      done.push(found);
      if (want.kind === "thing") things++;
    }
    return found;
  });
}
