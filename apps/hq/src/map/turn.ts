// The Map's turn as one rotation (a quaternion), so a drag turns it in every direction, all the
// way round, with no end stop. Pure: three.js maths only, no drawing, so it is tested in node.
//
// Screen axes: a drag to the side turns the Map round the screen's up line, a drag up or down
// round the screen's side line. Both act on the rotation as it stands (pre-multiplied), so
// "up" is always up for the reader, whatever way the Map already faces.

import { Euler, Quaternion, Vector3 } from "three";

/** One round of the slow turn, in seconds (esad 13 Dec: the Map spins too fast; halved). */
export const ROUND_S = 360;
/** The slow turn's speed: one round in ROUND_S. */
export const SPIN = (2 * Math.PI) / ROUND_S;
/** Radians a pixel of drag turns the Map. */
export const DRAG = 0.006;
/** How fast a glide dies away after release, per second. */
export const GLIDE_DECAY = 4;
/** The fastest a glide may start, in drag pixels a second: at most about 150 px of travel. */
export const GLIDE_MAX = 600;
/** The tilt the Map rests at: a little from above. */
export const REST_TILT = 0.2;

const UP = new Vector3(0, 1, 0);
const SIDE = new Vector3(1, 0, 0);
const turnAbout = (axis: Vector3, angle: number) => new Quaternion().setFromAxisAngle(axis, angle);

/** The rotation the Map starts at. */
export function start(): Quaternion {
  return new Quaternion().setFromEuler(new Euler(REST_TILT, -0.35, 0, "XYZ"));
}

/** Turn by a drag of dx, dy pixels (or by a glide's step). Returns a new rotation. */
export function turnBy(q: Quaternion, dx: number, dy: number): Quaternion {
  const side = turnAbout(UP, dx * DRAG);
  const up = turnAbout(SIDE, dy * DRAG);
  return up.multiply(side).multiply(q).normalize();
}

/**
 * The slow turn for dt seconds: round the Map's own up line (post-multiplied), so at rest it
 * turns like a globe and never wobbles; turned over by hand, it turns round its own line still.
 */
export function spin(q: Quaternion, dt: number): Quaternion {
  return q
    .clone()
    .multiply(turnAbout(UP, dt * SPIN))
    .normalize();
}

/**
 * The level rotation nearest to q: the same heading, the Map upright again at its rest tilt.
 * The heading is where the Map's own front (its z line) points, seen from above, once the
 * rest tilt is taken off.
 */
export function level(q: Quaternion): Quaternion {
  // Take the rest tilt off first: a level rotation is then a pure turn round the up line.
  const r = turnAbout(SIDE, -REST_TILT).multiply(q);
  const front = new Vector3(0, 0, 1).applyQuaternion(r);
  let heading = Math.atan2(front.x, front.z);
  // Looked at straight from above or below, the front says nothing: take its side line.
  if (Math.hypot(front.x, front.z) < 1e-3) {
    const side = new Vector3(1, 0, 0).applyQuaternion(r);
    heading = Math.atan2(-side.z, side.x);
  }
  return new Quaternion().setFromEuler(new Euler(REST_TILT, heading, 0, "XYZ"));
}

/** How far apart two rotations are, in radians (0 = the same). */
export function apart(a: Quaternion, b: Quaternion): number {
  return a.angleTo(b);
}

/** One step of a glide: the speed left after dt seconds. */
export function glide(speed: number, dt: number): number {
  const left = speed * Math.exp(-dt * GLIDE_DECAY);
  return Math.abs(left) < 1 ? 0 : left;
}

/** A glide's starting speed, capped so a hard flick still glides only a short way. */
export function glideStart(speed: number): number {
  return Math.max(-GLIDE_MAX, Math.min(GLIDE_MAX, speed));
}

/** Whether the slow turn runs now: on, no reduced motion, nothing held, pointed at or chosen. */
export function spinning(at: {
  on: boolean;
  reduced: boolean;
  held: boolean;
  over: boolean;
  selected: boolean;
}): boolean {
  return at.on && !at.reduced && !at.held && !at.over && !at.selected;
}
