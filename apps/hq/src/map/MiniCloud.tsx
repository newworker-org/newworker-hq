// The small cloud: one Brain's Map drawn small and turning slowly (frame round 3, mini()).
// Bugün (task 2) uses it too.
//
// Call: a flat 2D canvas, not WebGL. Many small clouds sit on one page, and a page may hold only a
// few WebGL contexts, so every cloud projects the same placed dots (place.ts, the Map's own
// placement and area colours) onto a 2D canvas, as the preview does. All clouds share one
// animation loop, and it runs only while a cloud on screen is turning.
// The Map is asked for only when the cloud first comes into view (lazy). Turning is the Map's slow
// turn; with "reduce motion" it stands still.

import { useEffect, useMemo, useRef, useState } from "react";
import { mapQuery, useAsked } from "../api/queries.js";
import { type Cloud, cloudOf, DOT_PX, project } from "./mini.js";
import { place } from "./place.js";

const reduced = () =>
  typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Radians a second. The Map's own turn is this slow. */
const TURN = 0.12;

type Handle = { draw: (dt: number) => boolean; onScreen: boolean; dirty: boolean };
const handles = new Set<Handle>();
let frame = 0;
let last = 0;

function tick(now: number) {
  const dt = Math.min((now - last) / 1000, 0.1);
  last = now;
  let again = false;
  for (const h of handles) if (h.onScreen && h.draw(dt)) again = true;
  frame = again ? requestAnimationFrame(tick) : 0;
}
function wake() {
  if (frame || typeof requestAnimationFrame !== "function") return;
  last = performance.now();
  frame = requestAnimationFrame(tick);
}

function tokens(): string[] {
  const root = getComputedStyle(document.documentElement);
  const token = (name: string) => root.getPropertyValue(name).trim();
  return [token("--nw-paper"), ...[1, 2, 3, 4, 5, 6].map((n) => token(`--nw-data-${n}`))];
}

/** Draws one cloud into its canvas. Answers true while it must be drawn again (it is turning). */
function paint(
  canvas: HTMLCanvasElement,
  cloud: Cloud,
  angle: number,
  x: Float32Array,
  y: Float32Array,
  colours: string[],
) {
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  if (!w || !h) return;
  const dpr = Math.min(globalThis.devicePixelRatio || 1, 2);
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  }
  const g = canvas.getContext?.("2d");
  if (!g) return;
  project(cloud, angle, w, h, x, y);
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, w, h);
  g.lineWidth = 0.6;
  g.globalAlpha = 0.3;
  for (const t of cloud.ties) {
    g.strokeStyle = colours[t.colour] ?? colours[0] ?? "";
    g.beginPath();
    g.moveTo(x[t.a] as number, y[t.a] as number);
    g.lineTo(x[t.b] as number, y[t.b] as number);
    g.stroke();
  }
  g.globalAlpha = 1;
  for (let i = cloud.n - 1; i >= 0; i--) {
    const colour = colours[cloud.colour[i] as number] ?? colours[0] ?? "";
    g.beginPath();
    g.arc(x[i] as number, y[i] as number, DOT_PX[cloud.level[i] as 0 | 1 | 2], 0, Math.PI * 2);
    if (cloud.hole[i]) {
      g.strokeStyle = colour;
      g.globalAlpha = 0.7;
      g.stroke();
      g.globalAlpha = 1;
    } else {
      g.fillStyle = colour;
      g.fill();
    }
  }
}

type Props = {
  slug: string;
  /** Turns slowly while on screen. Others stand still (and are drawn once). */
  turning?: boolean;
  className?: string;
};

export function MiniCloud({ slug, turning = false, className = "" }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  // Lazy: nothing is asked until the cloud has been in view once.
  const [seen, setSeen] = useState(typeof IntersectionObserver === "undefined");
  const onScreen = useRef(typeof IntersectionObserver === "undefined");
  const asked = useAsked({ ...mapQuery(slug), enabled: seen });
  const cloud = useMemo(() => (asked.data ? cloudOf(place(asked.data)) : null), [asked.data]);
  const empty = cloud !== null && cloud.n <= 1;

  // In view or not, and size changes.
  const handle = useRef<Handle>({ draw: () => false, onScreen: onScreen.current, dirty: true });
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const h = handle.current;
    let watchView: IntersectionObserver | undefined;
    let watchSize: ResizeObserver | undefined;
    if (typeof IntersectionObserver !== "undefined") {
      watchView = new IntersectionObserver((entries) => {
        const on = entries.some((e) => e.isIntersecting);
        h.onScreen = on;
        if (on) {
          setSeen(true);
          h.dirty = true;
          wake();
        }
      });
      watchView.observe(el);
    }
    if (typeof ResizeObserver !== "undefined") {
      watchSize = new ResizeObserver(() => {
        h.dirty = true;
        wake();
      });
      watchSize.observe(el);
    }
    return () => {
      watchView?.disconnect();
      watchSize?.disconnect();
    };
  }, []);

  // Draw, and turn while asked to.
  useEffect(() => {
    const c = canvas.current;
    const h = handle.current;
    if (!c || !cloud || cloud.n <= 1) return;
    const x = new Float32Array(cloud.n);
    const y = new Float32Array(cloud.n);
    const spin = turning && !reduced();
    // Each Brain starts at its own angle, from its name, so a row of clouds is not one picture.
    let angle = [...slug].reduce((s, ch) => (s * 31 + ch.charCodeAt(0)) % 628, 0) / 100;
    const colours = tokens();
    h.dirty = true;
    h.draw = (dt) => {
      if (spin) angle += dt * TURN;
      if (spin || h.dirty) {
        h.dirty = false;
        paint(c, cloud, angle, x, y, colours);
      }
      return spin;
    };
    handles.add(h);
    wake();
    return () => {
      handles.delete(h);
    };
  }, [cloud, turning, slug]);

  const line = empty
    ? "Henüz bilgi yok."
    : asked.code !== null && asked.data === undefined
      ? "Harita alınamadı."
      : null;
  return (
    <div ref={box} className={`relative min-h-0 ${className}`}>
      <div aria-hidden="true" className="size-full">
        <canvas ref={canvas} className="block size-full" />
      </div>
      {line && (
        <p className="absolute inset-0 grid place-items-center text-[12px] text-grey-5">{line}</p>
      )}
    </div>
  );
}
