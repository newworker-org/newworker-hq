// The Map's free turn (W4.1): a full round up and a full round sideways end where they began,
// the slow turn takes 180 s a round, and a double press levels the Map.

import { Quaternion, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import {
  apart,
  DRAG,
  GLIDE_MAX,
  glide,
  glideStart,
  level,
  REST_TILT,
  ROUND_S,
  spin,
  spinning,
  start,
  turnBy,
} from "./turn.js";

const ROUND_PX = (2 * Math.PI) / DRAG;
const close = (a: Quaternion, b: Quaternion) => expect(apart(a, b)).toBeLessThan(1e-6);

/** Drag in small steps, as a hand does. */
function drag(q: Quaternion, dx: number, dy: number, steps = 400): Quaternion {
  let now = q;
  for (let i = 0; i < steps; i++) now = turnBy(now, dx / steps, dy / steps);
  return now;
}

describe("the free turn", () => {
  it("turns a full round up and comes back where it began", () => {
    const q = start();
    close(drag(q, 0, ROUND_PX), q);
  });

  it("turns a full round sideways and comes back where it began", () => {
    const q = start();
    close(drag(q, ROUND_PX, 0), q);
  });

  it("goes past upside down: half a round up stands the Map on its head, no end stop", () => {
    const q = new Quaternion();
    const head = drag(q, 0, ROUND_PX / 2);
    const up = new Vector3(0, 1, 0).applyQuaternion(head);
    expect(up.y).toBeCloseTo(-1, 6);
    // And a little more keeps going: the old clamp stopped at 1.4 rad.
    const more = drag(head, 0, 50);
    expect(apart(more, head)).toBeCloseTo(50 * DRAG, 6);
  });

  it("measures one slow round as 180 s within 2 s", () => {
    let q = start();
    const begin = q.clone();
    let t = 0;
    const dt = 1 / 60;
    let passedHalf = false;
    for (;;) {
      q = spin(q, dt);
      t += dt;
      if (apart(q, begin) > 3) passedHalf = true;
      if (passedHalf && apart(q, begin) < 0.01) break;
      if (t > ROUND_S * 2) throw new Error("never came round");
    }
    expect(Math.abs(t - 180)).toBeLessThan(2);
  });

  it("levels the Map to its rest tilt and keeps its heading", () => {
    const q = start();
    const tipped = drag(q, 0, 900);
    const flat = level(tipped);
    const up = new Vector3(0, 1, 0).applyQuaternion(flat);
    expect(up.y).toBeCloseTo(Math.cos(REST_TILT), 6);
    // Turned only by the slow turn, levelling changes nothing.
    const turned = spin(q, 47);
    close(level(turned), turned);
  });

  it("levels even when looked at straight from above", () => {
    const above = drag(new Quaternion(), 0, ROUND_PX / 4);
    const flat = level(above);
    expect(new Vector3(0, 1, 0).applyQuaternion(flat).y).toBeCloseTo(Math.cos(REST_TILT), 6);
  });

  it("lets a glide die away to a stop", () => {
    let s = 2;
    let t = 0;
    while (s !== 0 && t < 10) {
      s = glide(s, 1 / 60);
      t += 1 / 60;
    }
    expect(s).toBe(0);
    expect(t).toBeLessThan(3);
  });

  it("keeps a hard flick's glide short", () => {
    let s = glideStart(5000);
    expect(s).toBe(GLIDE_MAX);
    let travel = 0;
    while (s !== 0) {
      travel += s / 60;
      s = glide(s, 1 / 60);
    }
    expect(travel).toBeLessThan(160);
  });

  it("drags the right way: a drag down tips the Map's top toward the reader", () => {
    const q = turnBy(new Quaternion(), 0, 100);
    expect(new Vector3(0, 1, 0).applyQuaternion(q).z).toBeGreaterThan(0);
  });
});

describe("when the slow turn runs", () => {
  const free = { on: true, reduced: false, held: false, over: false, selected: false };
  it("runs only when nothing holds it", () => {
    expect(spinning(free)).toBe(true);
  });
  it("waits while the pointer is on the Map, a dot or area is chosen, or a hand holds it", () => {
    expect(spinning({ ...free, over: true })).toBe(false);
    expect(spinning({ ...free, selected: true })).toBe(false);
    expect(spinning({ ...free, held: true })).toBe(false);
  });
  it("never runs with reduced motion, nor after Durdur", () => {
    expect(spinning({ ...free, reduced: true })).toBe(false);
    expect(spinning({ ...free, on: false })).toBe(false);
  });
});
