// The Map: one closed part. Placed data in; it draws the dots and lines with three.js and answers
// touch (turn, zoom, hover, pick, select, one area alone). Ported from the approved Map
// (preview/hq-map-1/src.html, the BrainMap object). It is loaded with import() so the first
// screen stays light, and only where WebGL works.
//
// Colours come from the --nw-* tokens of index.css, read once at start. The overlay (names, the
// hover tip, the square round the selected dot) is an SVG drawn by attributes, never inline styles.

import {
  BufferAttribute,
  BufferGeometry,
  Group,
  LineSegments,
  Matrix4,
  PerspectiveCamera,
  Points,
  type Quaternion,
  Scene,
  ShaderMaterial,
  Vector3,
  WebGLRenderer,
} from "three";
import { AREA_FILL, pick as colourClass } from "./colours.js";
import { cut, type Dot, fitLabels, LABEL_H, thingLabelShown, type Want } from "./labels.js";
import { drawnLines, halves, linkColours } from "./links.js";
import { litLines } from "./lit.js";
import { LAYERS, type Layers, type Paint, rampAt } from "./look.js";
import type { Placed, Vec } from "./place.js";
import { glide, glideStart, level, spin, spinning, start, turnBy } from "./turn.js";

export type MapEvents = {
  /** A dot was selected (or -1: nothing). */
  select(dot: number): void;
  /** The slow turn stopped or started. */
  turn(on: boolean): void;
  /** How many px of the Map's right side a panel lies over (0 when none). */
  cover?(): number;
  /** The Map let go of what setLit lit: a dot was selected or an area lit. */
  unlit?(): void;
};

/** What YALNIZ GÖSTER and a press on the legend take away. */
export type Show = {
  /** Indices of placed.things that Yalnız göster removed. */
  hide: ReadonlySet<number>;
  /** The one legend group shown (a palette index, or an area under Alan); null shows all. */
  group: number | null;
};
const SHOW_ALL: Show = { hide: new Set(), group: null };

export type MapHandle = {
  load(placed: Placed, names: (dot: number) => { name: string; sub: string }): void;
  select(dot: number, fly?: boolean): void;
  /** Light one area and grey the rest; `fly` (the default) also brings the area into view. */
  setFilter(area: number, fly?: boolean): void;
  /**
   * Pointing at a row of the search list: light that area or that topic for as long as the pointer stays, without
   * moving the view and without touching the selection, the area or what setLit lit. Null lets go.
   */
  hover(at: { area: number } | { thing: number } | null): void;
  /**
   * Light only these topics (indexes of placed.things) and their facts, as setFilter lights one area: a site
   * pressed in "Okunan siteler" (design 1, part 10.3). Null lets go. A selection or setFilter ends it.
   */
  setLit(things: readonly number[] | null): void;
  /** Show the whole Brain again (Sığdır). */
  fit(): void;
  /** Come to the selected dot again (Odakla). */
  focus(): void;
  /** Come closer (a factor under 1) or step back (over 1). */
  zoom(by: number): void;
  setTurn(on: boolean): void;
  readonly turning: boolean;
  /**
   * What is drawn (Katmanlar) and how it is coloured (Görünüm). `paint` is Durum, Yaş or
   * Kaynak (look.ts paint), or null for today's colours by area. `show` takes things away, never
   * dims them: the placed things Yalnız göster removed, and the one legend group left standing.
   */
  setLook(layers: Layers, paint: Paint | null, show?: Show): void;
  /**
   * Where a card w by h may stand beside a dot, in the Map's own pixels: on the side with fewer
   * lit dots, clear of the tools at the top and the Ask bar at the foot, inside the Map's box. Null
   * only when the dot is behind the eye; a dot off screen gets a card held at the box's edge.
   */
  cardAt(dot: number, w: number, h: number): { x: number; y: number } | null;
  /** Where a dot stands now, in the Map's own pixels; null behind the eye. Read each frame by the pops (R2.3). */
  pointOf(dot: number): { x: number; y: number } | null;
  /** Room kept free on the left for the groups panel, in CSS pixels. */
  setPadLeft(px: number): void;
  destroy(): void;
};

const SVGNS = "http://www.w3.org/2000/svg";
const TAN = Math.tan((19 * Math.PI) / 180);

function unitColour(hex: string): [number, number, number] {
  const h = hex.trim().replace("#", "");
  const full = h.length === 3 ? h.replace(/./g, "$&$&") : h;
  return [0, 2, 4].map((k) => Number.parseInt(full.slice(k, k + 2), 16) / 255) as [
    number,
    number,
    number,
  ];
}

const VP = `attribute vec3 col;attribute float lv;attribute float sz;attribute float st;attribute float hole;attribute float off;
uniform float uPx,uD,uDist;varying vec3 vC;varying float vPx;varying float vL;varying float vF;varying float vS;varying float vH;
uniform vec3 uDim;
void main(){vS=st;vH=hole;vec4 mv=modelViewMatrix*vec4(position,1.);gl_Position=projectionMatrix*mv;
float per=clamp(uDist/-mv.z,.55,1.9);
float s=sz*pow(uPx,.62)*1.25*per*uD;float mn=(lv<.5?16.:lv<1.5?6.:1.7)*uD;float mx=(lv<.5?34.:lv<1.5?22.:8.)*uD;s=clamp(s,mn,mx);
if(st>1.5)s*=1.3;gl_PointSize=s;vPx=s;vL=lv;vF=clamp((per-.75)/.5,0.,1.);
vC=st<.5?uDim:col;if(off>.5){gl_PointSize=0.;gl_Position=vec4(2.,2.,2.,1.);}}`;
const FP = `uniform float uD;uniform vec3 uNight;uniform vec3 uPaper;varying vec3 vC;varying float vPx;varying float vL;varying float vF;varying float vS;varying float vH;
void main(){float r=length(gl_PointCoord-.5)*2.;if(r>1.)discard;vec3 c=mix(mix(vC,uNight,.3),vC,vF);
if(vL<.5){c=r<.5?vC:r<.72?uNight:r<.9?vC:uNight;}
else if(vL<1.5){float e=2.*uD/vPx;c=r<.36?mix(vC,uPaper,vS<.5?0.:.75):r<.36+e?uNight:r>1.-e?uNight:c;}
else if(vH>.5){if(r<1.-min(.55,2.*uD/vPx))discard;}
else if(vPx>5.*uD&&r>1.-1.6*uD/vPx)c=uNight;
gl_FragColor=vec4(c,1.);}`;
// A link line (B2): two halves, each its end's area colour, mixed with the night ground in JS (never
// by opacity). `col` is the colour at rest (about a fifth), `cf` the full colour of a link of the
// chosen thing, `cd` a tenth for every other link while something is chosen or pointed at. Past the
// 300 strongest, a line shows only when lit.
const VL = `attribute vec3 col;attribute vec3 cf;attribute vec3 cd;attribute float st;attribute float off;attribute float top;varying vec3 vC;varying float vA;
void main(){gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
vA=off>.5?0.:st>1.5?1.:top<.5?0.:1.;vC=st>1.5?cf:st<.5?cd:col;}`;
const FL =
  "varying vec3 vC;varying float vA;void main(){if(vA<.5)discard;gl_FragColor=vec4(vC,1.);}";

export function createBrainMap(
  canvas: HTMLCanvasElement,
  wrap: HTMLElement,
  overlay: SVGSVGElement,
  on: MapEvents,
): MapHandle {
  const css = getComputedStyle(document.documentElement);
  const tok = (name: string) => unitColour(css.getPropertyValue(name) || "000");
  const COL = [...[1, 2, 3, 4, 5, 6].map((i) => tok(`--nw-data-${i}`)), tok("--nw-grey-5")];
  const PAPER = tok("--nw-paper");
  const LINK_GREY = tok("--nw-grey-5");
  const NIGHT = tok("--nw-night");
  let layers: Layers = { ...LAYERS };
  let painted: Paint | null = null;
  let palette: [number, number, number][] = [];
  const NO_HEAT = tok("--nw-grey-5");
  let show: Show = SHOW_ALL;
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;

  const ren = new WebGLRenderer({
    canvas,
    antialias: true,
    alpha: true,
    premultipliedAlpha: false,
  });
  // The canvas is not opaque: the page's night shows through (and no hole opens under a card).
  ren.setClearColor(0x000000, 0);
  const scene = new Scene();
  const cam = new PerspectiveCamera(38, 1, 1, 20000);
  const grp = new Group();
  const pv = new Group();
  scene.add(grp);
  grp.add(pv);
  const U = {
    uPx: { value: 1 },
    uD: { value: 1 },
    uDist: { value: 900 },
    uNight: { value: new Vector3(...tok("--nw-night")) },
    uPaper: { value: new Vector3(...PAPER) },
    uDim: { value: new Vector3(...tok("--nw-grey-2")) },
  };
  const mP = new ShaderMaterial({ uniforms: U, vertexShader: VP, fragmentShader: FP });
  const mL = new ShaderMaterial({
    uniforms: U,
    vertexShader: VL,
    fragmentShader: FL,
    depthWrite: false,
  });

  // The overlay: area names, thing names, the hover tip and the square.
  const gLabels = document.createElementNS(SVGNS, "g");
  // Every plate lies under every name: a wide plate never covers a neighbour's letters.
  const gPlates = document.createElementNS(SVGNS, "g");
  const marker = document.createElementNS(SVGNS, "rect");
  marker.setAttribute("class", "fill-none stroke-paper");
  marker.setAttribute("visibility", "hidden");
  const tip = document.createElementNS(SVGNS, "g");
  tip.setAttribute("visibility", "hidden");
  const tipBox = document.createElementNS(SVGNS, "rect");
  tipBox.setAttribute("class", "fill-paper");
  tipBox.setAttribute("height", "20");
  tipBox.setAttribute("y", "-11");
  const tipText = document.createElementNS(SVGNS, "text");
  tipText.setAttribute("class", "fill-night text-num font-medium");
  tipText.setAttribute("x", "8");
  tipText.setAttribute("y", "3");
  tip.append(tipBox, tipText);
  overlay.append(gPlates, gLabels, marker, tip);

  // The glow under hot topics (Dikkat only): soft light on its own layer under the canvas, so it is
  // behind every dot and name. Gradients allowed here only: esad 15 Dec 2026 3:25 PM, Görünüm heat map.
  const glowSvg = document.createElementNS(SVGNS, "svg");
  glowSvg.setAttribute("aria-hidden", "true");
  glowSvg.setAttribute("class", "pointer-events-none absolute inset-0 size-full");
  canvas.before(glowSvg);
  const GLOW_STEPS = 6;
  /** Topics cooler than this share of the ramp give no light. */
  const GLOW_FROM = 0.3;
  let glows: { el: SVGCircleElement; thing: number; t: number }[] = [];
  function setGlow() {
    glowSvg.replaceChildren();
    glows = [];
    const ramp = painted?.ramp;
    if (!D || !ramp?.glow) return;
    const defs = document.createElementNS(SVGNS, "defs");
    for (let k = 0; k < GLOW_STEPS; k++) {
      const g = document.createElementNS(SVGNS, "radialGradient");
      g.setAttribute("id", `nw-glow-${k}`);
      const [r, gr, b] = rampAt(palette, GLOW_FROM + ((1 - GLOW_FROM) * (k + 0.5)) / GLOW_STEPS);
      const hex = (x: number) =>
        Math.round(x * 255)
          .toString(16)
          .padStart(2, "0");
      const colour = ["#", hex(r), hex(gr), hex(b)].join("");
      for (const [off, op] of [
        ["0", "1"],
        ["0.4", "0.45"],
        ["1", "0"],
      ] as const) {
        const stop = document.createElementNS(SVGNS, "stop");
        stop.setAttribute("offset", off);
        stop.setAttribute("stop-color", colour);
        stop.setAttribute("stop-opacity", op);
        g.append(stop);
      }
      defs.append(g);
    }
    glowSvg.append(defs);
    D.things.forEach((_, i) => {
      const t = ramp.thing[i];
      if (t === null || t === undefined || t < GLOW_FROM) return;
      const el = document.createElementNS(SVGNS, "circle");
      const k = Math.min(
        GLOW_STEPS - 1,
        Math.floor(((t - GLOW_FROM) / (1 - GLOW_FROM)) * GLOW_STEPS),
      );
      el.setAttribute("fill", `url(#nw-glow-${k})`);
      el.setAttribute("opacity", (0.16 + 0.44 * t).toFixed(2));
      el.setAttribute("visibility", "hidden");
      glowSvg.append(el);
      glows.push({ el, thing: i, t });
    });
  }
  /** Each frame: the light stands under its topic's ball, the hotter the larger. */
  function drawGlow() {
    if (!D) return;
    for (const g of glows) {
      const th = D.things[g.thing];
      const o = th && !show.hide.has(g.thing) ? project(at(th.dot)) : null;
      if (!th || !o) {
        g.el.setAttribute("visibility", "hidden");
        continue;
      }
      const ball = Math.max(th.r * (height() / (2 * o.w * TAN)), 8);
      g.el.setAttribute("cx", o.x.toFixed(1));
      g.el.setAttribute("cy", o.y.toFixed(1));
      g.el.setAttribute("r", (ball * (1.5 + 1.6 * g.t) + 6).toFixed(1));
      g.el.setAttribute("visibility", "visible");
    }
  }

  let D: Placed | null = null;
  /** The person moved the view (wheel, pinch, a zoom button): new data and a new size keep it. */
  let touched = false;
  let names: (dot: number) => { name: string; sub: string } = () => ({ name: "", sub: "" });
  let pts: Points | null = null;
  let lines: LineSegments | null = null;
  let rel: [number, number, number, number][] = [];
  let adj: { off: Uint32Array; nb: Uint32Array } | null = null;
  let r3 = 400;
  let labels: {
    /** A plate of the page's ground behind the name, so it reads over dots (part 13). */
    plate: SVGRectElement;
    el: SVGTextElement;
    w: number;
    p?: Vec;
    area?: number;
    dot?: number;
    r?: number;
  }[] = [];
  // The Map's turn: one rotation (turn.ts), so a drag goes all the way round, every way.
  let rot = start();
  let goal: Quaternion | null = null;
  // The topic whose card already glided the view sideways once.
  let panned = -1;
  const V = {
    // The speed of a glide after release, in drag pixels a second.
    gx: 0,
    gy: 0,
    over: false,
    dist: 900,
    dT: 900,
    t: [0, 0, 0] as Vec,
    tT: [0, 0, 0] as Vec,
    turn: !reduced,
    sel: -1,
    hov: -1,
    filt: -1,
    /** The topics lit by setLit, or null. */
    lit: null as Set<number> | null,
    padL: 0,
    /** What a pointed row of the search lights for now (hover), above everything else. */
    hl: null as { area: number } | { thing: number } | null,
    mx: 0,
    my: 0,
    mDirty: false,
  };

  const width = () => wrap.clientWidth || 1;
  const height = () => wrap.clientHeight || 1;
  const pxPer = () => height() / (2 * V.dist * TAN);
  /** A dot's legend group: its palette step when painted, else its area; -1 for the company. */
  const groupOf = (dot: number): number => {
    const a = D?.dots.area[dot] ?? -1;
    if (a < 0) return -1;
    if (!painted) return a;
    if (painted.ramp) return 0;
    const th = D?.dots.thing[dot] ?? -1;
    const step = painted.dot.get(dot) ?? (th >= 0 ? painted.thing[th] : undefined);
    return step ?? palette.length - 1;
  };
  const areaColour = (a: number): [number, number, number] =>
    a < 0 ? PAPER : (COL[Math.min(D?.areas[a]?.colour ?? 1, 7) - 1] as [number, number, number]);
  const colourOf = (dot: number): [number, number, number] => {
    const a = D?.dots.area[dot] ?? -1;
    if (painted?.ramp && a >= 0) {
      // Dikkat and Yaş: a smooth ramp over the stops, a dot's own number over its topic's.
      const th = D?.dots.thing[dot] ?? -1;
      const own = painted.ramp.dot.get(dot);
      const t = own !== undefined ? own : th >= 0 ? (painted.ramp.thing[th] ?? null) : null;
      return t === null ? NO_HEAT : rampAt(palette, t);
    }
    if (painted && a >= 0) return palette[groupOf(dot)] ?? LINK_GREY;
    return areaColour(a);
  };
  const at = (i: number): Vec => [
    D?.dots.p[i * 3] ?? 0,
    D?.dots.p[i * 3 + 1] ?? 0,
    D?.dots.p[i * 3 + 2] ?? 0,
  ];

  function fit() {
    const w = width() - V.padL;
    const asp = w / height();
    const pad = height() > 500 ? 1.14 : 1.2;
    V.dT = Math.max((r3 / TAN) * 0.92, (r3 / (TAN * asp)) * 0.8) * pad;
    V.tT = [0, -r3 * 0.05, 0];
  }

  function resize() {
    const w = wrap.clientWidth;
    const h = wrap.clientHeight;
    if (!w || !h) return;
    const dpr = Math.min(devicePixelRatio || 1, 2);
    ren.setPixelRatio(dpr);
    ren.setSize(w, h, false);
    overlay.setAttribute("viewBox", `0 0 ${w} ${h}`);
    glowSvg.setAttribute("viewBox", `0 0 ${w} ${h}`);
    cam.aspect = w / h;
    if (V.padL) cam.setViewOffset(w, h, -V.padL / 2, 0, w, h);
    else cam.clearViewOffset();
    cam.updateProjectionMatrix();
    U.uD.value = dpr;
    // A change of size (a panel, a line over the Map) refits only a view the person has not moved.
    if (D && V.sel < 0 && V.filt < 0 && !touched) fit();
  }
  const watch = new ResizeObserver(resize);
  watch.observe(wrap);

  let loadedOnce = false;
  function load(placed: Placed, nameOf: (dot: number) => { name: string; sub: string }) {
    if (pts && lines) {
      pv.remove(pts, lines);
      pts.geometry.dispose();
      lines.geometry.dispose();
    }
    D = placed;
    names = nameOf;
    const N = placed.dots.n;
    const col = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) col.set(colourOf(i), i * 3);
    const g = new BufferGeometry();
    g.setAttribute("position", new BufferAttribute(placed.dots.p, 3));
    g.setAttribute("col", new BufferAttribute(col, 3));
    g.setAttribute("lv", new BufferAttribute(Float32Array.from(placed.dots.level), 1));
    g.setAttribute("sz", new BufferAttribute(placed.dots.size, 1));
    g.setAttribute(
      "hole",
      new BufferAttribute(
        Float32Array.from(placed.dots.hole, (h) => (h >= 0 ? 1 : 0)),
        1,
      ),
    );
    g.setAttribute("st", new BufferAttribute(new Float32Array(N).fill(1), 1));
    g.setAttribute("off", new BufferAttribute(new Float32Array(N), 1));
    pts = new Points(g, mP);
    pts.frustumCulled = false;
    pts.renderOrder = 2;

    // Lines: only the real links between two things (links.ts, his 11 Dec ruling). No line runs
    // to the company in the middle, and none from a topic to its own facts: its area groups it.
    const drawn = drawnLines(placed);
    rel = drawn.lines.map((r) => [...r] as [number, number, number, number]);
    const E = rel.length;
    // Each link is two segments, four vertices, so every attribute holds four entries a link.
    const lp = new Float32Array(E * 12);
    const lc = new Float32Array(E * 12);
    const lf = new Float32Array(E * 12);
    const ld = new Float32Array(E * 12);
    const top = new Float32Array(E * 4);
    rel.forEach(([a, c], e) => {
      const pa = [0, 1, 2].map((k) => placed.dots.p[a * 3 + k] ?? 0);
      const pc = [0, 1, 2].map((k) => placed.dots.p[c * 3 + k] ?? 0);
      lp.set(halves(pa, pc), e * 12);
      const cols = linkColours(
        [areaColour(placed.dots.area[a] ?? -1), areaColour(placed.dots.area[c] ?? -1)],
        NIGHT,
        drawn.n[e] ?? 1,
      );
      lc.set(cols.rest, e * 12);
      lf.set(cols.full, e * 12);
      ld.set(cols.faint, e * 12);
      top.fill(drawn.atRest[e] ? 1 : 0, e * 4, e * 4 + 4);
    });
    const g2 = new BufferGeometry();
    g2.setAttribute("position", new BufferAttribute(lp, 3));
    g2.setAttribute("col", new BufferAttribute(lc, 3));
    g2.setAttribute("cf", new BufferAttribute(lf, 3));
    g2.setAttribute("cd", new BufferAttribute(ld, 3));
    g2.setAttribute("st", new BufferAttribute(new Float32Array(E * 4).fill(1), 1));
    g2.setAttribute("off", new BufferAttribute(new Float32Array(E * 4), 1));
    g2.setAttribute("top", new BufferAttribute(top, 1));
    lines = new LineSegments(g2, mL);
    lines.frustumCulled = false;
    lines.renderOrder = 1;
    pv.add(lines, pts);

    const off = new Uint32Array(N + 1);
    for (const r of rel) {
      off[r[0] + 1] = (off[r[0] + 1] ?? 0) + 1;
      off[r[1] + 1] = (off[r[1] + 1] ?? 0) + 1;
    }
    for (let i = 0; i < N; i++) off[i + 1] = (off[i + 1] ?? 0) + (off[i] ?? 0);
    const fp = off.slice(0, N);
    const nb = new Uint32Array(E * 2);
    for (const r of rel) {
      const a = fp[r[0]] ?? 0;
      const b = fp[r[1]] ?? 0;
      nb[a] = r[1];
      fp[r[0]] = a + 1;
      nb[b] = r[0];
      fp[r[1]] = b + 1;
    }
    adj = { off, nb };

    const d3: number[] = [];
    for (let i = 0; i < N; i++) d3.push(Math.hypot(...at(i)));
    d3.sort((x, y) => x - y);
    r3 = d3[Math.floor(N * 0.99)] ?? 400;

    makeLabels();
    V.sel = -1;
    V.hov = -1;
    V.filt = -1;
    // The view lights its pressed site again on the new dots (BrainMapView).
    V.lit = null;
    V.hl = null;
    applyLook();
    setGlow();
    // The first load comes in from a little further. A later one (new facts while a file is read) keeps the view
    // where it stands: no jump back, no zoom out. An untouched view glides to the new size of the Brain.
    const first = !loadedOnce;
    loadedOnce = true;
    if (first) {
      fit();
      V.dist = V.dT * 1.25;
      V.t = [...V.tT];
    } else if (!touched) fit();
  }

  // Katmanlar and Görünüm: which dots and lines are off, and the colour of each.
  const hidden = (i: number) =>
    !!D &&
    i > 0 &&
    (((D.dots.hole[i] ?? -1) >= 0 && !layers.holes) ||
      (layers.topicsOnly && D.dots.level[i] === 2) ||
      show.hide.has(D.dots.thing[i] ?? -1) ||
      (show.group !== null && groupOf(i) !== show.group));
  function applyLook() {
    if (!D || !pts || !lines) return;
    const P = D;
    const pOff = (pts.geometry.attributes.off as BufferAttribute).array as Float32Array;
    const col = (pts.geometry.attributes.col as BufferAttribute).array as Float32Array;
    // A fact with no source (Kaynak) is drawn hollow, as an unknown is.
    const hollowAt = (pts.geometry.attributes.hole as BufferAttribute).array as Float32Array;
    for (let i = 0; i < P.dots.n; i++) {
      pOff[i] = hidden(i) ? 1 : 0;
      col.set(colourOf(i), i * 3);
      hollowAt[i] = (P.dots.hole[i] ?? -1) >= 0 || painted?.hollow.has(i) ? 1 : 0;
    }
    const lOff = (lines.geometry.attributes.off as BufferAttribute).array as Float32Array;
    // A link keeps its areas' colours under every colouring.
    rel.forEach(([a, c], e) => {
      const off = !layers.ties || hidden(a) || hidden(c);
      lOff.fill(off ? 1 : 0, e * 4, e * 4 + 4);
    });
    (pts.geometry.attributes.hole as BufferAttribute).needsUpdate = true;
    for (const name of ["off", "col"])
      (pts.geometry.attributes[name] as BufferAttribute).needsUpdate = true;
    (lines.geometry.attributes.off as BufferAttribute).needsUpdate = true;
    // Under Güven, Tazelik and Kaynak colour no longer means area: the area names go grey.
    for (const L of labels)
      if (L.area !== undefined)
        L.el.setAttribute("class", `lbl ${painted ? "fill-grey-6" : (L.el.dataset.fill ?? "")}`);
    // A selected dot that is now off lets go.
    if (V.sel >= 0 && hidden(V.sel)) select(-1);
    if (V.hov >= 0 && hidden(V.hov)) V.hov = -1;
  }

  // A name cut to max px, measured once where it stands (7 px a letter when the browser says 0).
  function setText(el: SVGTextElement, name: string, max: number): number {
    const one = (text: string) => {
      el.textContent = text;
      return el.getComputedTextLength?.() || text.length * 7;
    };
    el.textContent = cut(name, max, one);
    return one(el.textContent);
  }

  /** How far a name's plate reaches past its letters (the design thread's word on PR 294: "Para"). */
  const PLATE_X = 6;
  const PLATE_Y = 4;
  function makePlate(): SVGRectElement {
    const plate = document.createElementNS(SVGNS, "rect");
    plate.setAttribute("class", "fill-night");
    plate.setAttribute("visibility", "hidden");
    return plate;
  }

  function makeLabels() {
    gLabels.replaceChildren();
    gPlates.replaceChildren();
    labels = [];
    if (!D) return;
    const P = D;
    P.areas.forEach((A, ai) => {
      const mine = P.things.filter((t) => t.area === ai);
      const ball = P.emptyBalls[ai];
      const bodies = [
        ...mine.map((t) => ({ p: at(t.dot), r: t.r, w: Math.max(t.claims, 1) })),
        ...(ball ? [{ p: ball.p.map((x) => (x * 430) / P.radius) as Vec, r: ball.r, w: 1 }] : []),
      ];
      if (!bodies.length) return;
      let c: Vec = [0, 0, 0];
      let m = 0;
      for (const b of bodies) {
        for (let q = 0; q < 3; q++) c[q] = (c[q] ?? 0) + (b.p[q] ?? 0) * b.w;
        m += b.w;
      }
      c = c.map((x) => x / m) as Vec;
      const k = 430 / P.radius;
      let far = 0;
      for (const b of bodies)
        far = Math.max(far, Math.hypot(b.p[0] - c[0], b.p[1] - c[1], b.p[2] - c[2]) + b.r * k);
      const l = Math.hypot(...c) || 1;
      const el = document.createElementNS(SVGNS, "text");
      el.dataset.fill = colourClass(AREA_FILL, A.colour);
      el.setAttribute("class", `lbl ${el.dataset.fill}`);
      const plate = makePlate();
      gPlates.append(plate);
      gLabels.append(el);
      labels.push({
        el,
        plate,
        w: setText(el, A.name, 200),
        p: c.map((x) => x + (x / l) * far * 0.9) as Vec,
        area: ai,
      });
    });
    // Every listed thing has a label, shown only while its area is chosen or it is selected
    // (thingLabelShown): then Gruplar's open list names the same things. An area's rest ball has one too ("+2 aday",
    // T8-4), named after the area's own things, as Gruplar's last line "ve 2 aday daha" is.
    [...P.things]
      .sort((a, b) => Number(a.rest > 0) - Number(b.rest > 0) || b.claims - a.claims)
      .forEach((t) => {
        const el = document.createElementNS(SVGNS, "text");
        el.setAttribute("class", "fill-grey-6 text-num");
        const plate = makePlate();
        gPlates.append(plate);
        gLabels.append(el);
        labels.push({
          el,
          plate,
          w: setText(el, t.name, 180),
          dot: t.dot,
          r: t.r * (430 / P.radius),
        });
      });
  }

  const mvp = new Matrix4();
  function project(p: Vec): { x: number; y: number; w: number } | null {
    const e = mvp.elements;
    const [x, y, z] = p;
    const w =
      (e[3] as number) * x + (e[7] as number) * y + (e[11] as number) * z + (e[15] as number);
    if (w <= 0) return null;
    return {
      x:
        (((e[0] as number) * x + (e[4] as number) * y + (e[8] as number) * z + (e[12] as number)) /
          w /
          2 +
          0.5) *
        width(),
      y:
        (-((e[1] as number) * x + (e[5] as number) * y + (e[9] as number) * z + (e[13] as number)) /
          w /
          2 +
          0.5) *
        height(),
      w,
    };
  }
  const sizeOf = (i: number) => {
    const l = D?.dots.level[i] ?? 2;
    const s = (D?.dots.size[i] ?? 3) * pxPer() ** 0.62 * 1.25;
    return Math.min(
      Math.max(s, l === 0 ? 16 : l === 1 ? 6 : 1.7),
      l === 0 ? 34 : l === 1 ? 22 : 11,
    );
  };
  const stOf = () =>
    (pts?.geometry.attributes.st as BufferAttribute | undefined)?.array as Float32Array;

  function pick(mx: number, my: number): number {
    if (!D) return -1;
    const st = stOf();
    let best = -1;
    let bs = 1e9;
    for (let i = 0; i < D.dots.n; i++) {
      if ((st[i] ?? 1) < 0.5 || hidden(i)) continue;
      const o = project(at(i));
      if (!o) continue;
      const dx = o.x - mx;
      const dy = o.y - my;
      const d = dx * dx + dy * dy;
      const r = sizeOf(i) / 2 + 4;
      if (d < r * r) {
        const s = d - (2 - (D.dots.level[i] ?? 2)) * 70 + o.w * 0.02;
        if (s < bs) {
          bs = s;
          best = i;
        }
      }
    }
    return best;
  }

  function paint() {
    if (!D || !pts || !lines || !adj) return;
    const st = stOf();
    const ls = (lines.geometry.attributes.st as BufferAttribute).array as Float32Array;
    const setL = (e: number, v: number) => ls.fill(v, e * 4, e * 4 + 4);
    const thingOf = D.dots.thing;
    const hl = V.hl;
    if (hl) {
      for (let i = 0; i < D.dots.n; i++)
        st[i] =
          i === 0 || ("area" in hl ? D.dots.area[i] === hl.area : thingOf[i] === hl.thing) ? 1 : 0;
      rel.forEach((r, e) => {
        setL(e, st[r[0]] && st[r[1]] ? 1 : 0);
      });
    } else if (V.sel >= 0) {
      const S = V.sel;
      // A hub or a small dot lights its whole topic (a small dot is one of the topic's facts).
      const h = (D.dots.level[S] ?? 0) >= 1 ? (thingOf[S] ?? -1) : -1;
      st.fill(0);
      if (h >= 0) for (let i = 0; i < D.dots.n; i++) if (thingOf[i] === h) st[i] = 1;
      // The topics at the other end of its links keep their colour: walk the links of the topic's
      // hub, since a fact has no line of its own.
      const hub = h >= 0 ? (D.things[h]?.dot ?? S) : S;
      for (let q = adj.off[hub] ?? 0; q < (adj.off[hub + 1] ?? 0); q++) st[adj.nb[q] ?? 0] = 1;
      if (S === 0) {
        // The company in the middle selected: everything stays as at rest (its card opens).
        st.fill(1);
        ls.fill(1);
      } else {
        st[0] = 0;
        const lit = litLines(rel, S, thingOf, D.dots.level);
        for (let e = 0; e < rel.length; e++) setL(e, lit[e] ?? 0);
      }
      st[S] = 2;
    } else if (V.filt >= 0 || V.lit) {
      const lit = V.lit;
      for (let i = 0; i < D.dots.n; i++)
        st[i] = i === 0 || (lit ? lit.has(thingOf[i] ?? -1) : D.dots.area[i] === V.filt) ? 1 : 0;
      rel.forEach((r, e) => {
        setL(e, st[r[0]] && st[r[1]] ? 1 : 0);
      });
    } else {
      st.fill(1);
      ls.fill(1);
    }
    (pts.geometry.attributes.st as BufferAttribute).needsUpdate = true;
    (lines.geometry.attributes.st as BufferAttribute).needsUpdate = true;
  }

  function flyTo(i: number) {
    if (!D) return;
    V.tT = at(i);
    const th = D.dots.level[i] === 1 ? D.things[D.dots.thing[i] ?? 0] : null;
    V.dT = Math.min(V.dT, Math.max(240, (th ? th.r * (430 / D.radius) : 30) * 4.2));
  }

  function select(i: number, fly = false) {
    if (i !== V.sel) panned = -1;
    V.sel = i;
    if (i >= 0) {
      V.filt = -1;
      if (V.lit) on.unlit?.();
      V.lit = null;
    }
    paint();
    if (i >= 0 && fly) flyTo(i);
    on.select(i);
  }

  function setLit(things: readonly number[] | null) {
    V.lit = things ? new Set(things) : null;
    if (things) {
      // A dot's card closes with its selection: React hears it, as from a tap on nothing.
      if (V.sel >= 0) on.select(-1);
      V.sel = -1;
      V.filt = -1;
    }
    paint();
  }

  function hover(at: { area: number } | { thing: number } | null) {
    V.hl = at;
    paint();
  }

  function setFilter(a: number, fly = true) {
    V.sel = -1;
    V.filt = a;
    if (V.lit) on.unlit?.();
    V.lit = null;
    paint();
    if (!fly) return;
    if (a >= 0 && D) {
      let c: Vec = [0, 0, 0];
      let m = 0;
      let r = 0;
      for (let i = 0; i < D.dots.n; i += 3) {
        if (D.dots.area[i] !== a) continue;
        const p = at(i);
        c = [c[0] + p[0], c[1] + p[1], c[2] + p[2]];
        m++;
      }
      if (m) {
        c = c.map((x) => x / m) as Vec;
        for (let i = 0; i < D.dots.n; i += 3) {
          if (D.dots.area[i] !== a) continue;
          const p = at(i);
          r = Math.max(r, Math.hypot(p[0] - c[0], p[1] - c[1], p[2] - c[2]));
        }
        V.tT = c;
        const asp = (width() - V.padL) / height();
        V.dT = Math.max(r / TAN, r / (TAN * asp)) * 1.02 + 60;
      }
    } else {
      touched = false;
      fit();
    }
  }

  // Touch: drag turns, wheel and pinch come closer, a tap picks. The slow turn stops on touch.
  const ptr = new Map<number, [number, number]>();
  let moved = 0;
  let pinch = 0;
  const clampD = (d: number) => Math.min(Math.max(d, 90), r3 * 9);
  let lastMove = 0;
  const down = (e: PointerEvent) => {
    canvas.setPointerCapture(e.pointerId);
    ptr.set(e.pointerId, [e.clientX, e.clientY]);
    moved = 0;
    // A press holds the Map: the glide stops, and so does a levelling under way.
    V.gx = 0;
    V.gy = 0;
    goal = null;
    canvas.dataset.drag = "";
    if (ptr.size === 2) {
      const [a, b] = [...ptr.values()] as [[number, number], [number, number]];
      pinch = Math.hypot(a[0] - b[0], a[1] - b[1]);
    }
  };
  const move = (e: PointerEvent) => {
    const r = canvas.getBoundingClientRect();
    V.mx = e.clientX - r.left;
    V.my = e.clientY - r.top;
    V.mDirty = true;
    const p = ptr.get(e.pointerId);
    if (!p) return;
    const dx = e.clientX - p[0];
    const dy = e.clientY - p[1];
    ptr.set(e.pointerId, [e.clientX, e.clientY]);
    moved += Math.abs(dx) + Math.abs(dy);
    if (ptr.size === 2) {
      const q = [...ptr.values()];
      const a = q[0] as [number, number];
      const b = q[1] as [number, number];
      const d = Math.hypot(a[0] - b[0], a[1] - b[1]);
      if (pinch) {
        V.dT = clampD((V.dT * pinch) / d);
        touched = true;
      }
      pinch = d;
      return;
    }
    rot = turnBy(rot, dx, dy);
    // The hand's speed, smoothed, for the glide after release (the event's own time, so a fast
    // mouse's many events are not read as a slow hand).
    const now = e.timeStamp;
    const dt = Math.max((now - lastMove) / 1000, 1 / 240);
    lastMove = now;
    if (dt < 0.1) {
      V.gx = V.gx * 0.6 + (dx / dt) * 0.4;
      V.gy = V.gy * 0.6 + (dy / dt) * 0.4;
    } else {
      V.gx = 0;
      V.gy = 0;
    }
  };
  const up = (e: PointerEvent) => {
    ptr.delete(e.pointerId);
    pinch = 0;
    delete canvas.dataset.drag;
    // A short glide after release; none with reduced motion, nor after a hand that had stopped.
    if (reduced || ptr.size || e.timeStamp - lastMove > 80) {
      V.gx = 0;
      V.gy = 0;
    } else {
      V.gx = glideStart(V.gx);
      V.gy = glideStart(V.gy);
    }
    if (e.type === "pointerup" && moved < 6) {
      const r = canvas.getBoundingClientRect();
      select(pick(e.clientX - r.left, e.clientY - r.top));
    }
  };
  // A double press on empty space levels the Map.
  const dbl = (e: MouseEvent) => {
    const r = canvas.getBoundingClientRect();
    if (pick(e.clientX - r.left, e.clientY - r.top) >= 0) return;
    V.gx = 0;
    V.gy = 0;
    goal = level(rot);
    if (reduced) {
      rot = goal;
      goal = null;
    }
  };
  // The slow turn waits while the pointer is anywhere on the Map, its tools and cards too.
  const enter = () => {
    V.over = true;
  };
  const out = () => {
    V.over = false;
  };
  const leave = () => {
    V.hov = -1;
    tip.setAttribute("visibility", "hidden");
    delete canvas.dataset.hit;
  };
  const wheel = (e: WheelEvent) => {
    e.preventDefault();
    V.dT = clampD(V.dT * Math.exp(e.deltaY * 0.0012));
    touched = true;
  };
  canvas.addEventListener("pointerdown", down);
  canvas.addEventListener("pointermove", move);
  canvas.addEventListener("pointerup", up);
  canvas.addEventListener("pointercancel", up);
  canvas.addEventListener("pointerleave", leave);
  canvas.addEventListener("wheel", wheel, { passive: false });
  canvas.addEventListener("dblclick", dbl);
  wrap.addEventListener("pointerenter", enter);
  wrap.addEventListener("pointerleave", out);

  // The room a label may stand in: not under the groups panel, nor under a panel over the Map.
  const room = () => ({
    left: V.padL + 8,
    right: width() - (on.cover?.() ?? 0) - 8,
    top: 16,
    bottom: height() - 76,
  });

  let labT = 0;
  function drawLabels(now: number) {
    if (!D || now - labT < 40) return;
    labT = now;
    const wants: Want[] = [];
    const owners: (typeof labels)[number][] = [];
    for (const L of labels) {
      if (L.area !== undefined && L.p) {
        const p = project(L.p);
        if (p && layers.names !== "yok" && (V.filt < 0 || V.filt === L.area) && V.sel < 0) {
          wants.push({ kind: "area", x: p.x, y: p.y, w: L.w, side: 0 });
          owners.push(L);
        }
      } else if (L.dot !== undefined && L.r !== undefined) {
        const shown =
          layers.names !== "yok" &&
          (thingLabelShown({
            filt: V.filt,
            sel: V.sel,
            area: D.dots.area[L.dot] ?? -1,
            selThing: V.sel >= 0 ? (D.dots.thing[V.sel] ?? -1) : -1,
            thing: D.dots.thing[L.dot] ?? -1,
          }) ||
            (layers.names === "hepsi" && V.sel < 0 && V.filt < 0));
        const o = shown ? project(at(L.dot)) : null;
        if (o) {
          // With the small dots off, a name stands beside its hub, not past the ball's edge.
          const ball = L.r * (height() / (2 * o.w * TAN));
          const px = layers.topicsOnly ? sizeOf(L.dot) / 2 + 2 : ball;
          // Adlar: hepsi names every topic that has room beside its own hub, the largest first;
          // otherwise only a topic whose ball is big on screen is named.
          if (
            (ball > 34 || layers.names === "hepsi") &&
            o.x > 0 &&
            o.y > 40 &&
            o.y < height() - 60
          ) {
            wants.push({ kind: "thing", x: o.x, y: o.y, w: L.w, side: px });
            owners.push(L);
          }
        }
      }
    }
    // A label never lies on a ball or a lit hub; a thing's label not on a lit bilgi dot either.
    const st = stOf();
    const dots: Dot[] = [];
    if (wants.length > 0) {
      const hubs = new Set(D.things.map((t) => t.dot));
      for (let i = 0; i < D.dots.n; i++) {
        if ((st && (st[i] ?? 0) < 0.5) || hidden(i)) continue;
        const o = project(at(i));
        if (o) dots.push({ x: o.x, y: o.y, r: sizeOf(i) / 2, hard: hubs.has(i) });
      }
      for (const L of labels) {
        if (L.dot === undefined || L.r === undefined) continue;
        if (st && (st[L.dot] ?? 0) < 0.5) continue;
        const o = project(at(L.dot));
        if (o)
          dots.push({
            x: o.x,
            y: o.y,
            r: layers.topicsOnly ? sizeOf(L.dot) / 2 : L.r * (height() / (2 * o.w * TAN)),
            hard: true,
          });
      }
    }
    const boxes = fitLabels(
      wants,
      room(),
      dots,
      V.sel >= 0 ? 1 : layers.names === "hepsi" ? Number.POSITIVE_INFINITY : 8,
    );
    const shownAt = new Map(owners.map((L, i) => [L, boxes[i] ?? null]));
    for (const L of labels) {
      const box = shownAt.get(L) ?? null;
      if (box) {
        L.el.setAttribute("x", String(Math.round(box.x)));
        L.el.setAttribute("y", String(Math.round(box.y + LABEL_H - 3)));
        // The ground reaches past the letters on every side, so dots end well short of a name.
        L.plate.setAttribute("x", String(Math.round(box.x) - PLATE_X));
        L.plate.setAttribute("y", String(Math.round(box.y) - PLATE_Y));
        L.plate.setAttribute("width", String(Math.round(L.w) + 2 * PLATE_X));
        L.plate.setAttribute("height", String(LABEL_H + 2 * PLATE_Y));
      }
      L.el.setAttribute("visibility", box ? "visible" : "hidden");
      L.plate.setAttribute("visibility", box ? "visible" : "hidden");
    }
  }

  let last = performance.now();
  let frame = 0;
  function tick(now: number) {
    frame = requestAnimationFrame(tick);
    const dt = Math.min((now - last) / 1000, 0.05);
    last = now;
    if (!D) return;
    const k = reduced ? 1 : 1 - Math.exp(-dt * 5);
    // The slow turn: one round in 3 minutes (turn.ts). It waits while the pointer is on the Map,
    // while a dot is selected, and while a hand turns it or a glide runs.
    const gliding = V.gx !== 0 || V.gy !== 0;
    if (gliding && !ptr.size) {
      rot = turnBy(rot, V.gx * dt, V.gy * dt);
      V.gx = glide(V.gx, dt);
      V.gy = glide(V.gy, dt);
    } else if (goal) {
      rot = rot.clone().slerp(goal, k);
      if (rot.angleTo(goal) < 1e-3) {
        rot = goal;
        goal = null;
      }
    } else if (
      spinning({
        on: V.turn,
        reduced,
        held: ptr.size > 0,
        over: V.over,
        selected: V.sel >= 0 || V.filt >= 0 || V.lit !== null,
      })
    )
      rot = spin(rot, dt);
    V.dist += (V.dT - V.dist) * k;
    for (let q = 0; q < 3; q++) V.t[q] = (V.t[q] ?? 0) + ((V.tT[q] ?? 0) - (V.t[q] ?? 0)) * k;
    grp.quaternion.copy(rot);
    pv.position.set(-V.t[0], -V.t[1], -V.t[2]);
    cam.position.set(0, 0, V.dist);
    cam.near = Math.max(1, V.dist - r3 * 4);
    cam.far = V.dist + r3 * 4;
    cam.updateProjectionMatrix();
    U.uPx.value = pxPer();
    U.uDist.value = V.dist;
    grp.updateMatrixWorld(true);
    cam.updateMatrixWorld();
    mvp.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse).multiply(pv.matrixWorld);
    if (V.mDirty && !ptr.size) {
      V.mDirty = false;
      V.hov = pick(V.mx, V.my);
      if (V.hov >= 0) canvas.dataset.hit = "";
      else delete canvas.dataset.hit;
    }
    const o = V.hov >= 0 && V.hov !== V.sel ? project(at(V.hov)) : null;
    if (o) {
      const n = names(V.hov);
      tipText.textContent = n.sub ? `${n.name}  ·  ${n.sub}` : n.name;
      const w = (tipText.textContent.length || 1) * 6.6 + 16;
      tipBox.setAttribute("width", String(Math.round(w)));
      const edge = room().right;
      const tx = o.x + 12 + w > edge ? o.x - 12 - w : o.x + 12;
      tip.setAttribute("transform", `translate(${Math.round(tx)},${Math.round(o.y)})`);
      tip.setAttribute("visibility", "visible");
    } else tip.setAttribute("visibility", "hidden");
    const s = V.sel >= 0 ? project(at(V.sel)) : null;
    if (s) {
      const size = sizeOf(V.sel) * 1.3 + 10;
      marker.setAttribute("x", String(s.x - size / 2));
      marker.setAttribute("y", String(s.y - size / 2));
      marker.setAttribute("width", String(size));
      marker.setAttribute("height", String(size));
      marker.setAttribute("visibility", "visible");
    } else marker.setAttribute("visibility", "hidden");
    drawLabels(now);
    drawGlow();
    ren.render(scene, cam);
  }
  frame = requestAnimationFrame(tick);

  return {
    load,
    select,
    setFilter,
    hover,
    setLit,
    fit() {
      touched = false;
      V.gx = 0;
      V.gy = 0;
      goal = level(rot);
      if (reduced) {
        rot = goal;
        goal = null;
      }
      fit();
    },
    focus() {
      if (V.sel >= 0) flyTo(V.sel);
    },
    zoom(by: number) {
      V.dT = clampD(V.dT * by);
      touched = true;
    },
    setTurn(onNow: boolean) {
      V.turn = onNow && !reduced;
      on.turn(V.turn);
    },
    get turning() {
      return V.turn;
    },
    pointOf(dot: number) {
      if (!D || dot < 0 || dot >= D.dots.n) return null;
      const o = project(at(dot));
      return o ? { x: o.x, y: o.y } : null;
    },
    cardAt(dot: number, w: number, h: number) {
      if (!D) return null;
      const o = project(at(dot));
      if (!o) return null;
      const r = room();
      // The tools group stands in the top 56 px; a card starts below it.
      const top = 60;
      // And it ends above the Ask bar at the foot (about 64 px over the size chart).
      const foot = r.bottom - 64;
      const y = Math.min(Math.max(o.y - h / 2, top), Math.max(top, foot - h));
      const fit = (x: number) => Math.min(Math.max(x, r.left), Math.max(r.left, r.right - w));
      const sides = [fit(o.x + 18), fit(o.x - 18 - w)];
      const st = stOf();
      const lit: { x: number; y: number }[] = [];
      for (let i = 0; i < D.dots.n; i++) {
        if ((st[i] ?? 0) < 0.5 || hidden(i)) continue;
        const p = project(at(i));
        if (p) lit.push(p);
      }
      const score = (x: number) => {
        let n = 0;
        for (const p of lit) if (p.x >= x && p.x <= x + w && p.y >= y && p.y <= y + h) n++;
        // Never over the pressed dot itself.
        if (o.x >= x - 6 && o.x <= x + w + 6 && o.y >= y - 6 && o.y <= y + h + 6) n += 10_000;
        return n;
      };
      if ((D.dots.level[dot] ?? 2) === 1 && lit.length) {
        // A topic's card stands outside the box of its lit dots, on the side with more room.
        let lo = o.x;
        let hi = o.x;
        for (const p of lit) {
          lo = Math.min(lo, p.x);
          hi = Math.max(hi, p.x);
        }
        const freeR = r.right - (hi + 18);
        const freeL = lo - 18 - r.left;
        const onRight = freeR >= w || (freeL < w && freeR >= freeL);
        // Neither side has room: once the view has settled, glide it sideways until one does.
        const settled =
          Math.abs(V.dist - V.dT) < 1 && Math.hypot(...V.t.map((q, i) => q - (V.tT[i] ?? 0))) < 0.5;
        if (freeR < w && freeL < w && settled && panned !== dot) {
          panned = dot;
          const need = onRight ? w - freeR : -(w - freeL);
          const side = new Vector3(1, 0, 0).applyQuaternion(rot.clone().invert());
          const by = need / pxPer();
          V.tT = [
            (V.tT[0] ?? 0) + side.x * by,
            (V.tT[1] ?? 0) + side.y * by,
            (V.tT[2] ?? 0) + side.z * by,
          ];
        }
        return { x: fit(onRight ? hi + 18 : lo - 18 - w), y };
      }
      const [right, left] = sides as [number, number];
      const sr = score(right);
      const sl = score(left);
      // Fewer lit dots wins; a tie goes to the side with more room.
      const x = sr < sl ? right : sl < sr ? left : r.right - o.x >= o.x - r.left ? right : left;
      return { x, y };
    },
    setLook(next: Layers, nextPaint: Paint | null, nextShow: Show = SHOW_ALL) {
      layers = { ...next };
      show = nextShow;
      painted = nextPaint;
      palette = (nextPaint?.tokens ?? []).map((name) => tok(name));
      applyLook();
      setGlow();
      labT = 0;
    },
    setPadLeft(px: number) {
      V.padL = px;
      resize();
    },
    destroy() {
      cancelAnimationFrame(frame);
      watch.disconnect();
      canvas.removeEventListener("pointerdown", down);
      canvas.removeEventListener("pointermove", move);
      canvas.removeEventListener("pointerup", up);
      canvas.removeEventListener("pointercancel", up);
      canvas.removeEventListener("pointerleave", leave);
      canvas.removeEventListener("wheel", wheel);
      canvas.removeEventListener("dblclick", dbl);
      wrap.removeEventListener("pointerenter", enter);
      wrap.removeEventListener("pointerleave", out);
      pts?.geometry.dispose();
      lines?.geometry.dispose();
      mP.dispose();
      mL.dispose();
      ren.dispose();
      overlay.replaceChildren();
      glowSvg.remove();
    },
  };
}
