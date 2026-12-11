// Facts that pop and glide (design 1, parts 10.4, 10.5): a flat layer over the Map. A fact is born at the right of its
// site's row, holds, glides on a shallow arc to its topic's point on the Map (read again each frame), and lands; it
// stays yellow for 4 s, then takes its area's colour. A fact not yet passed by Denetle is drawn at 60% with an edge;
// passed, it fills; thrown out, it shrinks to nothing and the top line says so. A link grows from its older end once
// both ends stand. The pace (pace.ts) decides when each one starts. What stood before the page opened never moves.
// Drawn on a canvas, in the --nw-* colours; with reduced motion a dot and a line appear in place, yellow for 4 s.

import { useEffect, useRef } from "react";
import { flightMs, glideMs, lineMs, Pace } from "./pace.js";
import type { LiveEvent } from "./useLiveRound.js";

/** Where a topic stands on the Map now, and its area's colour token; null while it is behind the eye. */
export type Target = (
  topicId: string | null,
  area: string | null,
) => { x: number; y: number; colour: string } | null;

const BIRTH = 220;
const HOLD = 120;
const LAND = 180;
const YELLOW_MS = 4_000;
const FADE_MS = 600;
const FILL_MS = 180;
const THROW_MS = 240;
const NEW_RING_MS = 320;
const PULSE_MS = 240;
const DOT = 6;
const EASE = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

type Flight = { id: string; facts: LiveEvent[]; born: number; from: { x: number; y: number } };
type Flat = {
  claims: string[];
  topic: string | null;
  area: string | null;
  landed: number;
  slot: number;
  passedAt: number | null;
  thrownAt: number | null;
};
type Ring = { topic: string | null; area: string | null; at: number; ms: number; grow: number };
type Line = { a: string | null; b: string | null; area: string | null; at: number };

function token(name: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

/** A deterministic small offset, so the facts of one topic stand around its point and not on one pixel. */
function around(slot: number): { dx: number; dy: number } {
  const a = slot * 2.399963;
  const r = 7 + 3 * Math.sqrt(slot);
  return { dx: Math.cos(a) * r, dy: Math.sin(a) * r };
}

export function Pops({
  events,
  target,
  onThrown,
  onUnlanded,
}: {
  events: LiveEvent[];
  target: Target;
  /** How many facts Denetle threw out just now: the top line says it for 4 s. */
  onThrown: (n: number) => void;
  /** How many new facts have not landed yet: the foot's bilgi count rises as each one lands. */
  onUnlanded?: (n: number) => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const seen = useRef(new Set<string>());
  const pace = useRef(new Pace<LiveEvent>());
  const flights = useRef<Flight[]>([]);
  const flats = useRef<Flat[]>([]);
  const rings = useRef<Ring[]>([]);
  const lines = useRef<Line[]>([]);
  const topicsNew = useRef(new Set<string>());
  const perTopic = useRef(new Map<string, number>());
  const frame = useRef(0);
  const targetRef = useRef(target);
  targetRef.current = target;
  const thrownRef = useRef(onThrown);
  thrownRef.current = onThrown;
  const unlandedRef = useRef(onUnlanded);
  unlandedRef.current = onUnlanded;
  const unlanded = useRef(0);
  const tell = (n: number) => {
    if (n === unlanded.current) return;
    unlanded.current = n;
    unlandedRef.current?.(n);
  };
  const kick = useRef<() => void>(() => {});
  const pushedFacts = useRef(0);

  // The loop runs while anything is on the layer, and stops when nothing is.
  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    const ctx = el.getContext("2d");
    if (!ctx) return;
    const reduced =
      typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
    const YELLOW = token("--nw-yellow");
    const PAPER = token("--nw-paper");
    const REST = token("--nw-grey-5");
    let landedFacts = 0;
    const box = () => el.parentElement?.getBoundingClientRect() ?? el.getBoundingClientRect();

    const birthPoint = (host: string | null) => {
      const b = box();
      const row =
        (host ? el.ownerDocument.querySelector(`[data-live-site="${CSS.escape(host)}"]`) : null) ??
        el.ownerDocument.querySelector("[data-live-more]");
      if (!row) return null;
      const r = row.getBoundingClientRect();
      if (r.bottom < b.top || r.top > b.bottom) return null;
      return { x: r.right - b.left + 12, y: r.top - b.top + r.height / 2 };
    };

    const land = (facts: LiveEvent[], now: number) => {
      landedFacts += facts.length;
      const first = facts[0] as LiveEvent;
      const topic = first.topic_id;
      const slot = perTopic.current.get(topic ?? "") ?? 0;
      perTopic.current.set(topic ?? "", slot + facts.length);
      for (const [i, f] of facts.entries())
        flats.current.push({
          claims: f.claim_id ? [f.claim_id] : [],
          topic,
          area: f.area,
          landed: now,
          slot: slot + i,
          passedAt: null,
          thrownAt: null,
        });
      if (topic && topicsNew.current.has(topic)) {
        topicsNew.current.delete(topic);
        rings.current.push({ topic, area: first.area, at: now, ms: NEW_RING_MS, grow: 0 });
      }
      rings.current.push({ topic, area: first.area, at: now, ms: PULSE_MS, grow: 8 });
    };

    const apply = (e: LiveEvent, now: number) => {
      if (e.kind === "link")
        lines.current.push({ a: e.topic_id, b: e.to_topic_id, area: e.area, at: now });
      if (e.kind === "passed" || e.kind === "thrown") {
        const f = flats.current.find((x) => e.claim_id && x.claims.includes(e.claim_id));
        if (f && e.kind === "passed") f.passedAt = now;
        if (f && e.kind === "thrown") f.thrownAt = now;
      }
    };

    const draw = () => {
      frame.current = 0;
      const now = performance.now();
      const dpr = window.devicePixelRatio || 1;
      const w = el.clientWidth;
      const h = el.clientHeight;
      if (el.width !== Math.round(w * dpr) || el.height !== Math.round(h * dpr)) {
        el.width = Math.round(w * dpr);
        el.height = Math.round(h * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      const at = (topic: string | null, area: string | null) => targetRef.current(topic, area);

      // New births, as the pace allows. With reduced motion a fact stands in place at once.
      for (const b of pace.current.births(now)) {
        const from = reduced ? null : birthPoint(b.facts[0]?.host ?? null);
        if (from === null) {
          pace.current.land(b.id);
          land(b.facts, now);
        } else flights.current.push({ id: b.id, facts: b.facts, born: now, from });
      }
      for (const e of pace.current.release()) apply(e, now);

      // Links: grow from the older end; paper at 60% while new, the rest colour after 4 s.
      for (const l of lines.current) {
        const a = at(l.a, l.area);
        const b = at(l.b, l.area);
        if (!a || !b) continue;
        const len = Math.hypot(b.x - a.x, b.y - a.y);
        const t = reduced ? 1 : Math.min(1, (now - l.at) / lineMs(len));
        const grown = 1 - (1 - t) ** 3;
        ctx.globalAlpha = now - l.at < YELLOW_MS ? 0.6 : 1;
        ctx.strokeStyle = now - l.at < YELLOW_MS ? PAPER : REST;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(a.x + (b.x - a.x) * grown, a.y + (b.y - a.y) * grown);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;

      // Landed facts.
      flats.current = flats.current.filter(
        (f) => f.thrownAt === null || now - f.thrownAt < THROW_MS,
      );
      for (const f of flats.current) {
        const p = at(f.topic, f.area);
        if (!p) continue;
        const { dx, dy } = around(f.slot);
        const age = now - f.landed;
        const landing = reduced ? 1 : Math.min(1, age / LAND);
        let size = DOT * (landing < 1 ? 1.3 - 0.3 * EASE(landing) : 1);
        if (f.thrownAt !== null) size *= 1 - Math.min(1, (now - f.thrownAt) / THROW_MS);
        const yellow = age < YELLOW_MS ? 1 : Math.max(0, 1 - (age - YELLOW_MS) / FADE_MS);
        const fill = f.passedAt === null ? 0 : Math.min(1, (now - f.passedAt) / FILL_MS);
        const colour = yellow > 0.5 ? YELLOW : p.colour;
        ctx.globalAlpha = 0.6 + 0.4 * fill;
        ctx.fillStyle = colour;
        ctx.fillRect(p.x + dx - size / 2, p.y + dy - size / 2, size, size);
        if (fill < 1) {
          ctx.globalAlpha = 1;
          ctx.strokeStyle = colour;
          ctx.lineWidth = 1;
          ctx.strokeRect(p.x + dx - size / 2 + 0.5, p.y + dy - size / 2 + 0.5, size - 1, size - 1);
        }
      }
      ctx.globalAlpha = 1;

      // Circles: a new topic's circle draws itself; a landing pulses its topic once.
      rings.current = rings.current.filter((r) => now - r.at < r.ms);
      for (const r of rings.current) {
        const p = at(r.topic, r.area);
        if (!p) continue;
        const t = (now - r.at) / r.ms;
        ctx.strokeStyle = YELLOW;
        ctx.lineWidth = 1;
        ctx.globalAlpha = r.grow > 0 ? 1 - t : 1;
        ctx.beginPath();
        if (r.grow > 0) ctx.arc(p.x, p.y, 6 + r.grow * t, 0, Math.PI * 2);
        else ctx.arc(p.x, p.y, 10, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * t);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;

      // Dots in the air: birth, hold, glide on an arc to a target read this frame, landing.
      flights.current = flights.current.filter((fl) => {
        const first = fl.facts[0] as LiveEvent;
        const to = at(first.topic_id, first.area);
        const age = now - fl.born;
        const dist = to ? Math.hypot(to.x - fl.from.x, to.y - fl.from.y) : 0;
        const glide = glideMs(dist);
        if (!to || age >= flightMs(dist) - LAND) {
          pace.current.land(fl.id);
          land(fl.facts, now);
          return false;
        }
        let x = fl.from.x;
        let y = fl.from.y;
        let size = DOT;
        if (age < BIRTH) {
          const t = age / BIRTH;
          size = DOT * (t < 0.6 ? (t / 0.6) * 1.5 : 1.5 - ((t - 0.6) / 0.4) * 0.5);
          ctx.globalAlpha = 1 - t;
          ctx.strokeStyle = YELLOW;
          ctx.beginPath();
          ctx.arc(x, y, (6 + 12 * t) / 2, 0, Math.PI * 2);
          ctx.stroke();
          ctx.globalAlpha = 1;
        } else if (age >= BIRTH + HOLD) {
          const t = EASE(Math.min(1, (age - BIRTH - HOLD) / glide));
          // A shallow arc: bent to one side by 12% of the distance.
          const mx = (fl.from.x + to.x) / 2 + (to.y - fl.from.y) * 0.12;
          const my = (fl.from.y + to.y) / 2 - (to.x - fl.from.x) * 0.12;
          x = (1 - t) ** 2 * fl.from.x + 2 * (1 - t) * t * mx + t * t * to.x;
          y = (1 - t) ** 2 * fl.from.y + 2 * (1 - t) * t * my + t * t * to.y;
        }
        // In the air a fact is drawn as it will land: its area's colour, at 60% while unchecked (10.4).
        ctx.fillStyle = to.colour;
        ctx.globalAlpha = 0.6;
        ctx.fillRect(x - size / 2, y - size / 2, size, size);
        ctx.globalAlpha = 1;
        ctx.strokeStyle = to.colour;
        ctx.strokeRect(x - size / 2 + 0.5, y - size / 2 + 0.5, size - 1, size - 1);
        if (fl.facts.length > 1) {
          ctx.fillStyle = PAPER;
          ctx.font = `12px ${token("--nw-sans")}`;
          ctx.fillText(`+${fl.facts.length}`, x + 8, y + 4);
        }
        return true;
      });

      tell(Math.max(0, pushedFacts.current - landedFacts));
      const busy =
        flights.current.length > 0 ||
        pace.current.waiting > 0 ||
        flats.current.length > 0 ||
        lines.current.length > 0 ||
        rings.current.length > 0;
      if (busy) frame.current = requestAnimationFrame(draw);
    };
    kick.current = () => {
      if (frame.current === 0) frame.current = requestAnimationFrame(draw);
    };
    kick.current();
    return () => {
      cancelAnimationFrame(frame.current);
      frame.current = 0;
    };
  }, []);

  // The Map read again (its dots changed): it now draws what had landed, so the flat copies go; flights keep going.
  const firstTarget = useRef(target);
  useEffect(() => {
    if (firstTarget.current === target) return;
    firstTarget.current = target;
    // Only what has had its yellow and its verdict goes: a fact still waiting for Denetle, or still yellow, stays.
    const now = performance.now();
    const settled = (at: number) => now - at >= YELLOW_MS + FADE_MS;
    flats.current = flats.current.filter(
      (f) => !settled(f.landed) || (f.passedAt === null && f.thrownAt === null),
    );
    lines.current = lines.current.filter((l) => !settled(l.at));
  }, [target]);

  // New events: what stood before the page opened is left alone; the rest goes to the pace in the order written.
  useEffect(() => {
    const fresh = events.filter((e) => !seen.current.has(e.seq));
    if (fresh.length === 0) return;
    for (const e of fresh) seen.current.add(e.seq);
    const moving = fresh.filter((e) => !e.standing);
    for (const e of moving) if (e.kind === "topic" && e.topic_id) topicsNew.current.add(e.topic_id);
    const thrown = moving.filter((e) => e.kind === "thrown").length;
    if (thrown > 0) thrownRef.current(thrown);
    pushedFacts.current += moving.filter((e) => e.kind === "fact").length;
    pace.current.push(moving.filter((e) => e.kind !== "topic"));
    kick.current();
  }, [events]);

  return (
    <canvas
      ref={canvas}
      aria-hidden="true"
      data-live-pops=""
      className="pointer-events-none absolute inset-0 z-10 block size-full"
    />
  );
}
