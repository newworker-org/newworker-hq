// The fifteen pages, each a function from the slots and the fixed words to HTML. Every box is
// placed in page pixels (1280 x 720), as in the approved deck. Text from the slots sits in a box
// marked data-slot, which `pnpm deck:check` measures; text from the fixed file is marked
// data-fixed. Nothing here draws a shadow, a gradient or a rounded corner except the round things
// of the approved deck: the dots, the people's photographs and the cloud's windows.

import { AREA_COLORS, cloudInner, networkInner } from "./cloud.js";
import type { Fixed } from "./fixed.js";
import type { Slots } from "./slots.js";

export type Deck = { slots: Slots; fixed: Fixed; brainId: string };

export const esc = (s: string): string =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const AREA_COLOR: Record<string, string> = AREA_COLORS.company;

type T = {
  x?: number;
  xr?: number;
  yc: number;
  w?: number;
  lines?: number;
  fs: number;
  lh?: number;
  wt?: 400 | 500;
  ls?: number;
  cls?: string;
  slot?: string;
  style?: string;
};

/** One box of text. `yc` is the middle of the first line, as measured on the approved pages. */
function t(o: T, html: string): string {
  const lh = o.lh ?? Math.round(o.fs * 1.3);
  const lines = o.lines ?? 1;
  const top = o.yc - lh / 2;
  const w = o.w ?? 600;
  const left = o.xr !== undefined ? o.xr - w : (o.x ?? 0);
  const style = `left:${left}px;top:${top}px;width:${w}px;height:${lh * lines}px;font-size:${o.fs}px;line-height:${lh}px;${
    o.wt === 500 ? "font-weight:500;" : ""
  }${o.ls ? `letter-spacing:${o.ls}em;` : ""}${o.style ?? ""}`;
  const attr = o.slot
    ? `data-slot="${o.slot}" data-lines="${lines}"`
    : `data-fixed data-lines="${lines}"`;
  const cls = `t ${o.xr !== undefined ? "r " : ""}${o.cls ?? ""}`.trim();
  return `<div class="${cls}" ${attr} style="${style}">${html}</div>`;
}

const mono = (o: Omit<T, "fs"> & { fs?: number }, html: string): string =>
  t({ fs: 10.5, lh: 14, ls: 0.12, ...o, cls: `mono ${o.cls ?? ""}` }, html);

const MARK = `<svg class="a" style="left:64px;top:35px" width="16" height="16" viewBox="0 0 24 24"><path d="M14 1.25H1.25V22.75H22.75V10" fill="none" stroke="currentColor" stroke-width="2.5"/><rect x="16" y="0" width="8" height="8" fill="#FFD400"/></svg>`;

function frame(
  n: number,
  theme: "night" | "paper",
  section: string | null,
  body: string,
  foot: { label: string; host: string } | null,
): string {
  const logo = `<div class="a" style="left:64px;top:0;color:var(--fg)">${MARK.replace("left:64px", "left:0")}<div class="t nw" style="left:22px;top:30px;font-size:22.3px;line-height:26px;font-weight:500;letter-spacing:-.03em;width:140px">newworker</div></div>`;
  const sec = section
    ? mono({ xr: 1215, yc: 43, w: 300, ls: 0.12, cls: "" }, esc(section)).replace(
        "data-fixed",
        "data-fixed",
      )
    : "";
  const num = String(n).padStart(2, "0");
  const counter = `<div class="t mono nw r" data-fixed style="left:1015px;top:674px;width:200px;font-size:10.5px;line-height:14px;letter-spacing:.12em"><span style="color:var(--fg)">${num}</span> / 15</div>`;
  const preview = foot
    ? `<div class="a yl" style="left:64px;top:677px;width:8px;height:8px"></div>${t(
        { x: 81, yc: 681, w: 400, fs: 10.5, lh: 14, ls: 0.12, cls: "mono" },
        `${esc(foot.label)} <span style="color:var(--fg);text-transform:none;letter-spacing:.06em">${esc(foot.host)}</span>`,
      )}`
    : "";
  return `<section class="page ${theme}" data-page="${n}">${body}${logo}${sec}${counter}${preview}</section>`;
}

/** The title, small (one line, 40 px) or big (64 px), and the line under it. */
function head(
  title: string,
  lead: string | null,
  big: boolean,
  o: { ycTitle?: number; ycLead?: number; leadW?: number; slot?: string } = {},
): string {
  const parts: string[] = [];
  if (big) {
    parts.push(
      t(
        { x: 64, yc: o.ycTitle ?? 140.5, w: 1152, fs: 63.5, lh: 70, wt: 500, ls: -0.03, cls: "nw" },
        esc(title),
      ),
    );
    if (lead)
      parts.push(
        t(
          { x: 64, yc: o.ycLead ?? 210.5, w: o.leadW ?? 1000, fs: 19, lh: 26, cls: "mut nw" },
          esc(lead),
        ),
      );
  } else {
    parts.push(
      t(
        {
          x: 64,
          yc: o.ycTitle ?? 131.5,
          w: 1152,
          fs: 39.6,
          lh: 46,
          wt: 500,
          ls: -0.02,
          cls: "nw",
          slot: o.slot,
        },
        esc(title),
      ),
    );
    if (lead)
      parts.push(
        t(
          { x: 64, yc: o.ycLead ?? 177, w: o.leadW ?? 1000, fs: 17, lh: 24, cls: "mut nw" },
          esc(lead),
        ),
      );
  }
  return parts.join("");
}

const fmt = (n: number): string => n.toLocaleString("tr-TR");

// The cloud as shared <defs>, drawn once for the whole document.
export function cloudDefs(d: Deck): string {
  const areas = d.slots.cover.areas.map((a) => ({ area: a.code, count: a.count }));
  const inner = cloudInner(areas, { brainId: d.brainId });
  const yellow = networkInner(d.slots.cover.records, { brainId: d.brainId });
  // The small windows (pages 2, 5, 9, 12) get their own cloud: fewer dots, each drawn larger, so
  // they still read at a fifth of the size.
  const small = cloudInner(areas, { brainId: d.brainId, density: 0.6, grow: 1.9 });
  return `<svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs><g id="nwc">${inner}</g><g id="nws">${small}</g><g id="nwy">${yellow}</g></defs></svg>`;
}

function cloud(
  x: number,
  y: number,
  w: number,
  h: number,
  vb: string,
  id = "nwc",
  extra = "",
): string {
  return `<svg class="a" style="left:${x}px;top:${y}px;${extra}" width="${w}" height="${h}" viewBox="${vb}"><use href="#${id}"/></svg>`;
}
function cloudCircle(cx: number, cy: number, dia: number, border = ""): string {
  const r = dia / 2;
  return `<div class="cloudwin" style="left:${cx - r}px;top:${cy - r}px;width:${dia}px;height:${dia}px;border-radius:50%;${border}">${cloud(0, 0, dia, dia, "118 -67 1600 1600", "nws")}</div>`;
}

const rule = (x: number, y: number, w: number, cls = "rl", color = ""): string =>
  `<div class="${cls}" style="left:${x}px;top:${y}px;width:${w}px${color ? `;background:${color}` : ""}"></div>`;
const box = (x: number, y: number, w: number, h: number, style: string): string =>
  `<div class="a" style="left:${x}px;top:${y}px;width:${w}px;height:${h}px;${style}"></div>`;

// ---------------------------------------------------------------- 01 cover
function p1({ slots: s, fixed: f, brainId }: Deck): string {
  const counts = [s.cover.pages, s.cover.records, s.cover.links];
  const blocks = counts
    .map(
      (c, i) =>
        `<div style="border-top:1px solid #F2F2EE;min-width:96px"><div class="t nw" data-slot="cover.${["pages", "records", "links"][i]}" style="position:static;font-size:34px;line-height:56px;font-weight:500;letter-spacing:-.02em;height:56px">${fmt(c)}</div><div class="t mono nw" data-fixed style="position:static;font-size:10.5px;line-height:14px;letter-spacing:.12em;margin-top:2px;color:#9C9C96">${esc(f.cover.countLabels[i] as string)}</div></div>`,
    )
    .join("");
  const legend = s.cover.areas
    .map((a, i) => {
      const col = Math.floor(i / 3);
      const row = i % 3;
      const x = col === 0 ? 64 : 213;
      const y = 541 + row * 25;
      return `<div class="dotc" style="left:${x}px;top:${y - 4}px;background:${AREA_COLOR[a.code]}"></div>${t({ x: x + 18, yc: y, w: 140, fs: 12.5, lh: 22, cls: "mut nw", slot: `cover.areas.${i}.label` }, esc(a.label))}`;
    })
    .join("");
  const body = `${cloud(430, 0, 960, 720, "0 0 1920 1440")}
${t({ x: 64, yc: 172, w: 430, fs: 50, lh: 54, wt: 500, ls: -0.03, cls: "nw" }, `newworker <span style="color:#9C9C96;margin-left:.08em">×</span>`)}
${t({ x: 64, yc: 226, w: 430, fs: 50, lh: 54, wt: 500, ls: -0.03, cls: "nw", slot: "company.name" }, esc(s.company.name))}
${t({ x: 64, yc: 285, w: 250, lines: 2, fs: 17, lh: 24, cls: "mut" }, esc(f.cover.lead))}
<div class="a" style="left:64px;top:410px;display:flex;gap:36px">${blocks}</div>
${legend}`;
  void brainId;
  return frame(1, "night", null, body, { label: f.previewLabel, host: s.company.host });
}

// ---------------------------------------------------------------- 02 two things
function p2({ slots: s, fixed: f }: Deck): string {
  const [c1, c2] = f.two.cards;
  const chain = [987, 1021, 1055, 1089]
    .map((x) => `<div class="ag" style="left:${x}px;top:552px"></div>`)
    .join("");
  const body = `${head(f.two.title, f.two.lead, false)}
${box(64, 262, 564, 362, "background:#131312")}
<div class="cloudwin" style="left:354px;top:379px;width:274px;height:245px;background:transparent">${cloud(0, 0, 317, 238, "0 0 1920 1440", "nws")}</div>
${mono({ x: 98, yc: 299, w: 100, cls: "", style: "color:#9C9C96" }, esc(c1.no))}
${t({ x: 98, yc: 329, w: 270, fs: 29.6, lh: 34, wt: 500, ls: -0.01, cls: "nw", style: "color:#F2F2EE" }, esc(c1.name))}
${t({ x: 98, yc: 366, w: 275, lines: 2, fs: 15, lh: 22, style: "color:#C4C4BD" }, esc(c1.text))}
${box(652, 262, 564, 362, "border:1px solid #131312")}
${mono({ x: 686, yc: 300, w: 100 }, esc(c2.no))}
${t({ x: 686, yc: 330, w: 270, fs: 29.6, lh: 34, wt: 500, ls: -0.01, cls: "nw" }, esc(c2.name))}
${t({ x: 686, yc: 367, w: 280, lines: 2, fs: 15, lh: 22, cls: "mut" }, esc(c2.text))}
${box(1007, 561, 116, 2, "background:#131312;left:1007px")}
${chain}
${box(1122, 551, 22, 22, "border:2px solid #131312")}
${box(987, 588, 156, 1, "background:#131312")}`;
  void s;
  return frame(2, "paper", f.two.section, body, null);
}

// ---------------------------------------------------------------- 03 why now
function p3({ slots: s, fixed: f }: Deck): string {
  const cols = f.why.cols
    .map((c, i) => {
      const x = [64, 461, 859][i] as number;
      return `${rule(x, 258, 357)}${mono({ x, yc: 280, w: 300, fs: 10.5, ls: 0.12 }, esc(c.tag))}
${t({ x: x + 1, yc: 327, w: 357, fs: 57.3, lh: 64, wt: 500, ls: -0.03, cls: "nw" }, esc(c.numeral))}
${t({ x, yc: 382.8, w: 357, lines: 2, fs: 19, lh: 24 }, esc(c.text))}
${t({ x, yc: 438.5, w: 357, fs: 11, lh: 15, ls: 0, cls: "nw dim", style: "font-family:'Chivo Mono',monospace" }, esc(c.source))}`;
    })
    .join("");
  const body = `${head(f.why.title, f.why.lead, false)}
${cols}
${box(64, 540, 1152, 92, "background:#131312")}
${mono({ x: 90, yc: 585, w: 270, fs: 10.5, ls: 0.12, slot: "world.tag", style: "color:#9C9C96" }, esc(s.world.tag))}
${t({ x: 360, yc: 572, w: 800, lines: 2, fs: 19.9, lh: 26, slot: "world.line.text", style: "color:#F2F2EE" }, esc(s.world.line.text))}`;
  return frame(3, "paper", f.why.section, body, null);
}

// ---------------------------------------------------------------- 04 six moments
function p4({ slots: s, fixed: f }: Deck): string {
  const hs = f.moments.heads;
  const rows = s.moments
    .map((m, i) => {
      const y = 311.5 + i * 54;
      return `${t({ x: 64, yc: y, w: 350, lines: 1, fs: 17, lh: 22, wt: 500, ls: -0.01, slot: `moments.${i}.name` }, esc(m.name))}
${t({ x: 430, yc: y, w: 400, fs: 15, lh: 22, cls: "dim", slot: `moments.${i}.without` }, esc(m.without))}
${box(841, y - 5, 10, 10, "background:#FFD400;border:1px solid #131312")}
${t({ x: 862, yc: y, w: 354, fs: 15, lh: 22, slot: `moments.${i}.with` }, esc(m.with))}
${rule(64, 340 + i * 54, 1152, "rs")}`;
    })
    .join("");
  const body = `${head(f.moments.title, f.moments.lead, true)}
${rule(64, 252, 1152)}
${mono({ x: 64, yc: 269, w: 200, style: "color:#131312" }, esc(hs[0]))}
${mono({ x: 430, yc: 269, w: 300 }, esc(hs[1]))}
${mono({ x: 841, yc: 269, w: 300, style: "color:#131312" }, esc(hs[2]))}
${rule(64, 286, 1152, "rs")}
${rows}`;
  return frame(4, "paper", f.moments.section, body, null);
}

// ---------------------------------------------------------------- 05 newengine
function p5({ fixed: f }: Deck): string {
  const e = f.engine;
  const C = { x: 852, y: 392, r: 158 };
  const nodes = [
    { x: 852, y: 234 },
    { x: 1002, y: 343 },
    { x: 945, y: 520 },
    { x: 759, y: 520 },
    { x: 701, y: 343 },
  ];
  const arrows = [36, 108, 180, 252, 324].map((deg) => {
    const a = (deg * Math.PI) / 180;
    const px = C.x + C.r * Math.sin(a);
    const py = C.y - C.r * Math.cos(a);
    const rot = deg + 90 - 90; // tangent, clockwise
    return `<path d="M-1 -6L11 0L-1 6Z" fill="#131312" transform="translate(${px - 5} ${py}) rotate(${rot - 90 + 90 - 90 + 90 - 0}) "/>`;
  });
  void arrows;
  const tri = [36, 108, 180, 252, 324]
    .map((deg) => {
      const a = (deg * Math.PI) / 180;
      const px = C.x + C.r * Math.sin(a);
      const py = C.y - C.r * Math.cos(a);
      // direction of travel (clockwise) in screen space is deg (heading from north), +90 turns to tangent
      const heading = deg; // 0 = pointing right at the top of the ring
      return `<path d="M-6 -5L7 0L-6 5Z" fill="#131312" transform="translate(${px} ${py}) rotate(${heading})"/>`;
    })
    .join("");
  const icon = (i: number): string => {
    const n = nodes[i] as { x: number; y: number };
    const base = `left:${n.x - 22}px;top:${n.y - 22}px;width:44px;height:44px;`;
    const frameStyle =
      i === 4 ? "background:#131312;" : "background:#F2F2EE;border:2px solid #131312;";
    const inner = [
      `<svg class="a" style="left:10px;top:10px" width="20" height="20" viewBox="0 0 20 20"><path d="M0 4H20M0 10H20M0 16H11" stroke="#131312" stroke-width="2" fill="none" transform="translate(0 -1) scale(1 1)"/></svg>`,
      `<svg class="a" style="left:6px;top:8px" width="28" height="24" viewBox="0 0 28 24"><path d="M5 18L23 6" stroke="#131312" stroke-width="2"/><circle cx="5" cy="18" r="4.5" fill="#131312"/><circle cx="23" cy="6" r="4.5" fill="#131312"/></svg>`,
      `<svg class="a" style="left:5px;top:10px" width="32" height="20" viewBox="0 0 32 20"><circle cx="8" cy="10" r="7" fill="#131312"/><circle cx="22" cy="10" r="6.5" fill="none" stroke="#131312" stroke-width="1.5" stroke-dasharray="3 2.4"/></svg>`,
      `<svg class="a" style="left:9px;top:9px" width="22" height="22" viewBox="0 0 22 22"><circle cx="11" cy="11" r="8" fill="none" stroke="#131312" stroke-width="2"/></svg>`,
      `<div class="a" style="left:13px;top:13px;width:14px;height:14px;background:#FFD400"></div>`,
    ][i];
    return `<div class="a" style="${base}${frameStyle}">${inner}</div>`;
  };
  const step = (
    i: number,
    side: "c" | "l" | "r",
    x: number,
    ys: [number, number, number],
    w: number,
  ): string => {
    const st = e.steps[i] as { no: string; name: string; text: string };
    const al = side === "r" ? { xr: x } : side === "c" ? { x: x - w / 2 } : { x };
    const cx = side === "c" ? "c" : "";
    return `${mono({ ...al, yc: ys[0], w, cls: cx, style: `${side === "c" ? "text-align:center;" : ""}color:#73736E` }, esc(st.no))}
${t({ ...al, yc: ys[1], w, fs: 21, lh: 26, wt: 500, ls: -0.01, cls: `nw ${cx}` }, esc(st.name))}
${t({ ...al, yc: ys[2], w, lines: 2, fs: 13, lh: 19, cls: `mut ${cx}` }, esc(st.text))}`;
  };
  const body = `<div class="a" style="left:64px;top:171px;width:8px;height:8px;border-radius:50%;background:#131312"></div>
${box(71, 171, 18, 2, "background:#131312")}
${box(89, 167, 10, 10, "background:#FFD400;border:1px solid #131312")}
${t({ x: 112, yc: 168, w: 190, fs: 39.2, lh: 46, wt: 500, ls: -0.025, cls: "nw", slot: undefined }, esc(e.word))}
${mono({ x: 304, yc: 179, w: 40, fs: 10, ls: 0.12, style: "text-transform:none" }, esc(e.version))}
${t({ x: 64, yc: 253.5, w: 340, lines: 3, fs: 39.6, lh: 44, wt: 500, ls: -0.02 }, esc(e.title))}
${t({ x: 64, yc: 396, w: 290, lines: 3, fs: 17, lh: 24, cls: "mut" }, esc(e.text))}
<svg class="a" style="left:0;top:0" width="1280" height="720"><circle cx="${C.x}" cy="${C.y}" r="${C.r}" fill="none" stroke="#131312" stroke-width="2"/>${tri}</svg>
${cloudCircle(C.x, C.y, 200)}
${nodes.map((_, i) => icon(i)).join("")}
${step(0, "c", 852, [137, 157, 181], 240)}
${step(1, "l", 1042, [320, 340, 364], 180)}
${step(2, "l", 985, [513, 533, 557], 150)}
${step(3, "r", 719, [513, 533, 557], 200)}
${step(4, "r", 662, [320, 340, 364], 200)}`;
  return frame(5, "paper", e.section, body, null);
}

// ---------------------------------------------------------------- 06 numbers
function p6({ fixed: f }: Deck): string {
  const n = f.numbers;
  const blocks = n.blocks
    .map((b, bi) => {
      const col = bi % 2;
      const x0 = col === 0 ? 64 : 672;
      const top = bi < 2 ? 196 : 366;
      const barX = x0 + 164;
      const rowC = bi < 2 ? [267, 293.5, 321.5] : [437, 463, 491];
      const rows = b.rows
        .map((r, ri) => {
          const yc = rowC[ri] as number;
          const hero = ri === 0;
          const len = hero ? Math.round(r.bar * 290) : Math.max(r.bar * 290, 3);
          const label = hero
            ? mono(
                { x: x0, yc, w: 160, ls: 0.03, style: "color:#F2F2EE;text-transform:none" },
                esc(r.label),
              )
            : mono(
                {
                  x: x0,
                  yc: bi < 2 && r.label.length > 20 ? yc - 6 : yc,
                  w: 150,
                  lines: bi < 2 && r.label.length > 20 ? 2 : 1,
                  fs: 10.5,
                  lh: 12,
                  ls: 0.03,
                  style: `white-space:normal;margin-top:${bi < 2 ? 0 : 0}px`,
                },
                esc(r.label),
              );
          const bar = hero
            ? box(barX, yc - 8, len, 16, "background:#FFD400")
            : box(barX, yc - 4, len, 8, "background:#73736E");
          const val = hero
            ? t(
                {
                  x: barX + len + 10,
                  yc,
                  w: 120,
                  fs: 21.7,
                  lh: 28,
                  cls: "nw",
                  style: "color:#F2F2EE",
                },
                esc(r.value),
              )
            : t(
                {
                  x: barX + len + 10,
                  yc,
                  w: 120,
                  fs: 12,
                  lh: 16,
                  cls: "nw",
                  style: "font-family:'Chivo Mono',monospace;color:#C4C4BD",
                },
                esc(r.value),
              );
          return `${label}${bar}${val}`;
        })
        .join("");
      return `${t({ x: x0, yc: top + 17, w: 544, fs: 19.8, lh: 26, cls: "nw", style: "color:#F2F2EE" }, esc(b.title))}${rule(x0, top + 43, 544, "rs", "#9C9C96")}${rows}`;
    })
    .join("");
  const body = `${head(n.title, null, false)}
${box(1045, 132, 8, 8, "border-radius:50%;background:#F2F2EE;left:1045px;width:7px;height:7px;top:132px")}
${box(1052, 135, 12, 2, "background:#F2F2EE")}
${box(1063, 131, 10, 10, "background:#FFD400;border:1px solid #131312")}
${t({ x: 1076, yc: 130, w: 125, fs: 25, lh: 30, wt: 500, ls: -0.02, cls: "nw", style: "color:#F2F2EE" }, esc(f.engine.word))}
${mono({ x: 1201, yc: 137, w: 20, fs: 8, ls: 0.1, style: "text-transform:none" }, esc(f.engine.version))}
${blocks}
${t({ x: 64, yc: 633, w: 1090, lines: 2, fs: 10.5, lh: 17, ls: 0.04, cls: "dim", style: "font-family:'Chivo Mono',monospace" }, esc(n.note))}`;
  return frame(6, "night", n.section, body, null);
}

// ---------------------------------------------------------------- 07 answer
function p7({ slots: s, fixed: f }: Deck): string {
  const a = f.answer;
  const heads = [
    mono({ x: 64, yc: 269, w: 250 }, esc(a.heads[0])),
    mono({ x: 384, yc: 269, w: 300 }, esc(a.heads[1])),
    mono({ x: 936, yc: 269, w: 250 }, esc(a.heads[2])),
    rule(64, 287, 270, "rs", "#3A3A36"),
    rule(384, 287, 500, "rs", "#3A3A36"),
    rule(936, 287, 280, "rs", "#3A3A36"),
  ].join("");
  // The answer's items stand one under another in one box; a rule above each but the first.
  const items = `<div class="a" data-slot="answer.items" style="left:384px;top:297.5px;width:500px;height:292px">${s.answer.items
    .map((it, i) => {
      const chips = it.refs.map((r) => `<span class="chip">${r}</span>`).join("");
      return `<div style="position:relative;${i > 0 ? "margin-top:20.5px" : ""}">${i > 0 ? '<div class="rs" style="top:-7.5px;left:0;width:500px;background:#3A3A36"></div>' : ""}<div data-slot="answer.items.${i}.head" class="nw" style="height:30px;font-size:18px;line-height:30px;font-weight:500;letter-spacing:-.01em;color:#F2F2EE">${esc(it.head)}</div><div data-slot="answer.items.${i}.text" style="font-size:14px;line-height:20.5px;color:#C4C4BD">${esc(it.text)}${chips}</div></div>`;
    })
    .join("")}</div>`;
  const sources = s.answer.sources
    .map((src, i) => {
      const yy = 313 + i * 45;
      return `<div class="a chipw" style="left:936px;top:${yy - 7}px">${i + 1}</div>
${t({ x: 968, yc: yy, w: 248, fs: 13.5, lh: 20, cls: "nw", slot: `answer.sources.${i}.name`, style: "color:#F2F2EE" }, esc(src.name))}
${mono({ x: 968, yc: yy + 18, w: 248, fs: 10.5, lh: 14, ls: 0.025, slot: `answer.sources.${i}.date`, style: "color:#9C9C96" }, esc(src.date))}`;
    })
    .join("");
  const body = `${head(a.title, a.lead, true)}
${heads}
${t({ x: 64, yc: 316, w: 270, lines: 2, fs: 22.7, lh: 28, slot: "answer.question", style: "color:#F2F2EE" }, esc(s.answer.question))}
${items}${sources}
${rule(64, 606, 1152, "rs", "#3A3A36")}
${mono({ x: 64, yc: 632, w: 200, cls: "y", style: "color:#FFD400" }, esc(a.unknownLabel))}
${t({ x: 384, yc: 630, w: 832, lines: 1, fs: 15, lh: 26, slot: "answer.unknown.text", style: "color:#C4C4BD" }, esc(s.answer.unknown.text))}`;
  return frame(7, "night", a.section, body, null);
}

// ---------------------------------------------------------------- 08 memory
function p8({ slots: s, fixed: f }: Deck): string {
  const m = f.memory;
  const list = (
    items: { name: string; note: string }[],
    x: number,
    kind: "goes" | "stays",
  ): string =>
    items
      .map((it, i) => {
        const yc = 304.5 + i * 39;
        const strike = kind === "stays" ? "text-decoration:line-through;color:#4A4A46;" : "";
        return `${t({ x, yc, w: 240, fs: 16, lh: 27, wt: 500, ls: -0.01, cls: "nw", slot: `memory.${kind}.${i}.name`, style: strike }, esc(it.name))}
${t({ x: x + 246, yc: yc + 0.5, w: 290, fs: 13, lh: 22, cls: "dim nw", slot: `memory.${kind}.${i}.note` }, esc(it.note))}
${rule(x, 324 + i * 39, 540, "rs")}`;
      })
      .join("");
  const st = s.memory.stale;
  const body = `${head(m.title, m.lead, true)}
${rule(64, 252, 540)}${rule(676, 252, 540)}
<div class="a" style="left:64px;top:268px;width:10px;height:10px;border-radius:50%;background:#131312"></div>
${mono({ x: 84, yc: 272, w: 100, style: "color:#131312" }, esc(m.goesLabel))}
<div class="a" style="left:676px;top:268px;width:10px;height:10px;border-radius:50%;border:1.5px solid #131312"></div>
${mono({ x: 696, yc: 272, w: 100, style: "color:#131312" }, esc(m.staysLabel))}
${list(s.memory.goes, 64, "goes")}${list(s.memory.stays, 676, "stays")}
${box(64, 516, 1152, 128, "background:#131312")}
${mono({ x: 90, yc: 543, w: 300, style: "color:#9C9C96" }, esc(m.staleLabel))}
${t({ x: 90, yc: 570.8, w: 320, lines: 2, fs: 19, lh: 24, slot: "memory.stale.question", style: "color:#F2F2EE" }, esc(st.question))}
${mono({ x: 444, yc: 549.8, w: 400, ls: 0.1, slot: "memory.stale.closedLabel", style: "color:#9C9C96" }, esc(st.closedLabel))}
${mono({ x: 950, yc: 549, w: 200, style: "color:#FFD400" }, esc(m.currentLabel))}
${box(444, 581, 493, 2, "background:#73736E")}${box(936, 574, 1, 16, "background:#F2F2EE")}${box(937, 581, 253, 2, "background:#FFD400")}
${t({ x: 444, yc: 606, w: 480, fs: 14, lh: 25, slot: "memory.stale.closedText", style: "color:#F2F2EE" }, esc(st.closedText))}
${t({ x: 950, yc: 606, w: 260, fs: 14, lh: 25, slot: "memory.stale.currentText", style: "color:#F2F2EE" }, esc(st.currentText))}`;
  return frame(8, "paper", m.section, body, null);
}

// ---------------------------------------------------------------- 09 the loop
function p9({ fixed: f }: Deck): string {
  const l = f.loop;
  const X = [396, 596, 796, 996];
  const cols = l.steps
    .map((st, i) => {
      const x = X[i] as number;
      return `${mono({ x, yc: 381, w: 190, style: "color:#9C9C96" }, esc(st.label))}
${t({ x, yc: 402, w: 190, fs: 21, lh: 36, wt: 500, ls: -0.01, cls: "nw", style: "color:#F2F2EE" }, esc(st.name))}
${t({ x, yc: 426.5, w: 190, fs: 13, lh: 22, style: "color:#C4C4BD" }, esc(st.text))}`;
    })
    .join("");
  const log = l.log
    .map((e, i) => {
      const x = [170, 383, 596, 810, 1023][i] as number;
      return `${mono({ x, yc: 588, w: 190, style: "color:#9C9C96" }, esc(e.time))}
${mono({ x, yc: 606, w: 190, style: "color:#F2F2EE" }, esc(e.who))}
${t({ x, yc: 623.5, w: 200, fs: 13, lh: 22, style: "color:#C4C4BD" }, esc(e.text))}`;
    })
    .join("");
  const body = `${head(l.title, l.lead, false)}
${cloudCircle(196, 368, 208, "border:1px solid #4A4A46")}
${mono({ x: 174, yc: 491, w: 100, style: "color:#9C9C96" }, esc(l.brainLabel))}
<svg class="a" style="left:0;top:0" width="1280" height="720" fill="none">
<path d="M277 303C380 238 520 232 600 322" stroke="#FFD400" stroke-width="1.5"/><path d="M-5 -6L9 0L-5 6Z" fill="#FFD400" transform="translate(606 327) rotate(48)"/>
<path d="M810 325C790 280 700 270 648 322" stroke="#F2F2EE" stroke-width="1.5" stroke-dasharray="3 3"/><path d="M-5 -5L7 0L-5 5Z" fill="#F2F2EE" transform="translate(642 327) rotate(125)"/>
<circle cx="410" cy="348" r="9" stroke="#F2F2EE" stroke-width="2"/>
<path d="M424 348H574M646 348H790M824 348H990" stroke="#F2F2EE" stroke-width="2"/>
<path d="M-6 -5L6 0L-6 5Z" fill="#F2F2EE" transform="translate(796 348)"/><path d="M-6 -5L6 0L-6 5Z" fill="#F2F2EE" transform="translate(995 348)"/>
<rect x="797" y="335" width="26" height="26" stroke="#FFD400" stroke-width="2"/><path d="M804 348l5 5 9-10" stroke="#FFD400" stroke-width="2"/>
<rect x="997" y="335" width="26" height="26" stroke="#F2F2EE" stroke-width="2"/>
<path d="M1024 348H1180V500H256V462" stroke="#FFD400" stroke-width="1.5"/><path d="M-5 -6L7 0L-5 6Z" fill="#FFD400" transform="translate(256 457) rotate(-90)"/>
</svg>
${box(574, 338, 20, 20, "background:#FFD400")}${box(600, 338, 20, 20, "background:#FFD400")}${box(626, 338, 20, 20, "background:#FFD400")}
${mono({ x: 370, yc: 237, w: 200, style: "color:#FFD400" }, esc(l.readLabel))}
${mono({ x: 668, yc: 269.8, w: 250, ls: 0.1, style: "color:#9C9C96" }, esc(l.returnLabel))}
${mono({ x: 280, yc: 485.8, w: 600, ls: 0.1, style: "color:#FFD400" }, esc(l.writeLabel))}
${cols}
${rule(64, 566, 1152, "rs", "#3A3A36")}
${mono({ x: 64, yc: 588, w: 90, style: "color:#F2F2EE" }, esc(l.logLabel))}
${log}`;
  return frame(9, "night", l.section, body, null);
}

// ---------------------------------------------------------------- 10 one brain, teams round it
function p10({ slots: s, fixed: f }: Deck): string {
  const a = f.around;
  const chips = s.cover.areas
    .map((_a, k) => {
      // Row by row on this page, column by column on the cover.
      const col = k % 2;
      const row = Math.floor(k / 2);
      const i = col * 3 + row;
      const ar = s.cover.areas[i] as (typeof s.cover.areas)[number];
      const x = col === 0 ? 88 : 227;
      const y = 345 + row * 54;
      return `${box(x, y, col === 0 ? 130 : 129, 45, "border:1px solid #3A3A36")}
<div class="dotc" style="left:${x + 12}px;top:${y + 18}px;background:${AREA_COLOR[ar.code]}"></div>
${t({ x: x + 29, yc: y + 21.5, w: 95, fs: 12.5, lh: 22, cls: "nw", slot: `cover.areas.${i}.short`, style: "color:#C4C4BD" }, esc(ar.short))}`;
    })
    .join("");
  const ROWS = [
    { y: 252, h: 95 },
    { y: 361, h: 80 },
    { y: 456, h: 80 },
    { y: 551, h: 80 },
  ];
  const teams = s.teams
    .map((tm, i) => {
      const r = ROWS[i] as { y: number; h: number };
      const first = i === 0;
      const cy = r.y + r.h / 2;
      const sq = Array.from({ length: tm.agents }, (_, k) =>
        first
          ? box(477 + k * 21, cy - 7, 14, 14, "background:#FFD400")
          : box(477 + k * 21, cy - 7, 14, 14, "border:2px solid #131312"),
      ).join("");
      const dark = first ? "background:#131312;" : "border:1px solid #73736E;";
      const nameY = first ? 287 : r.y + 28;
      const textY = first ? 312.5 : r.y + 53.5;
      return `${box(452, r.y, 764, r.h, dark)}${sq}
${t({ x: 593, yc: nameY, w: 500, fs: 20.7, lh: 36, wt: 500, ls: -0.01, cls: "nw", slot: `teams.${i}.name`, style: first ? "color:#F2F2EE" : "" }, esc(tm.name))}
${t({ x: 593, yc: textY, w: 520, fs: 13.5, lh: 23, slot: `teams.${i}.text`, style: first ? "color:#C4C4BD" : "color:#4A4A46" }, esc(tm.text))}
${mono({ xr: 1190, yc: first ? 309 : r.y + 40, w: 80, style: first ? "color:#9C9C96" : "" }, `${tm.agents} ${esc(a.agentUnit)}`)}`;
    })
    .join("");
  const body = `${head(a.title, a.lead, false)}
${box(64, 252, 316, 366, "background:#131312")}
${mono({ x: 88, yc: 280, w: 100, style: "color:#9C9C96" }, esc(a.brainLabel))}
${t({ x: 88, yc: 307.5, w: 270, fs: 24, lh: 41, wt: 500, ls: -0.015, cls: "nw", slot: "company.name", style: "color:#F2F2EE" }, `${esc(s.company.name)} ${esc(a.brainSuffix)}`)}
${chips}
${box(88, 534, 268, 1, "background:#3A3A36")}
${t({ x: 88, yc: 559.5, w: 200, fs: 17.6, lh: 29, wt: 500, ls: -0.01, cls: "nw", style: "color:#F2F2EE" }, esc(a.brainTeam.name))}
${box(307, 553, 14, 14, "background:#FFD400")}${box(325, 553, 14, 14, "background:#FFD400")}${box(343, 553, 14, 14, "background:#FFD400")}
${t({ x: 88, yc: 585, w: 268, fs: 12.5, lh: 22, style: "color:#C4C4BD" }, esc(a.brainTeam.text))}
${box(380, 435, 36, 1.5, "background:#131312")}${box(415.5, 299, 1.5, 293, "background:#131312")}
${box(417, 299, 35, 1.5, "background:#131312")}
<svg class="a" style="left:0;top:0" width="1280" height="720" fill="none" stroke="#131312" stroke-width="1.5" stroke-dasharray="1.5 3">${[401, 496, 591].map((y) => `<path d="M417 ${y}H452"/>`).join("")}</svg>
${box(412, 295, 9, 9, "background:#FFD400;border:1px solid #131312")}
${teams}
${box(1115, 279, 76, 22, "background:#FFD400")}
${mono({ x: 1115, yc: 290, w: 76, cls: "c", style: "color:#131312;text-align:center" }, esc(a.firstBadge))}`;
  return frame(10, "paper", a.section, body, null);
}

// ---------------------------------------------------------------- 11 the first team
function p11({ slots: s, fixed: f }: Deck): string {
  const ft = f.first;
  const team = s.firstTeam;
  const X = [64, 300, 536, 772, 1008];
  const people = [
    ...team.agents.map((a, i) => ({ ...a, label: `${ft.agentLabel} ${i + 1}`, person: false })),
    { ...team.person, label: ft.personLabel, person: true },
  ];
  const cols = people
    .map((p, i) => {
      const x = X[i] as number;
      const sq = p.person
        ? box(x, 255, 20, 20, "border:2px solid #F2F2EE")
        : box(x, 255, 20, 20, "background:#FFD400");
      const line = p.person ? "" : box(x + 32, 265, 176, 1, "background:#73736E");
      const tri =
        i > 0
          ? `<div class="a" style="left:${x - 8}px;top:261px;width:0;height:0;border-left:7px solid #73736E;border-top:4px solid transparent;border-bottom:4px solid transparent"></div>`
          : "";
      return `${sq}${line}${tri}
${mono({ x, yc: 299, w: 120, style: "color:#9C9C96" }, esc(p.label))}
${t({ x, yc: 323, w: 220, fs: 21, lh: 36, wt: 500, ls: -0.01, cls: "nw", slot: p.person ? "firstTeam.person.verb" : `firstTeam.agents.${i}.verb`, style: "color:#F2F2EE" }, esc(p.verb))}
${t({ x, yc: 349.5, w: 160, lines: 2, fs: 13.5, lh: 20, slot: p.person ? "firstTeam.person.text" : `firstTeam.agents.${i}.text`, style: "color:#C4C4BD" }, esc(p.text))}`;
    })
    .join("");
  const SX = [64, 463, 861];
  const SW = [281, 280, 281];
  const shifts = team.shifts
    .map((sh, i) => {
      const x = SX[i] as number;
      const w = SW[i] as number;
      return `${mono({ x, yc: 464, w: 300, slot: `firstTeam.shifts.${i}.label`, style: "color:#F2F2EE" }, esc(sh.label))}
${mono({ x, yc: 499, w: 70, style: "color:#9C9C96" }, esc(ft.todayLabel))}
${t({ x: x + 74, yc: 497.5, w, fs: 19, lh: 33, cls: "nw", slot: `firstTeam.shifts.${i}.today`, style: "color:#C4C4BD" }, esc(sh.today))}
${box(x + 74, 517, Math.round(w * sh.todayBar), 6, "background:#4A4A46")}
${mono({ x, yc: 573, w: 70, style: "color:#FFD400" }, esc(ft.withLabel))}
${t({ x: x + 74, yc: 554.5, w: w - 20, lines: 2, fs: 29.4, lh: 35, wt: 500, ls: -0.01, slot: `firstTeam.shifts.${i}.with`, style: "color:#F2F2EE" }, esc(sh.with))}
${box(x + 74, 615, Math.round(w * sh.withBar), 10, "background:#FFD400")}`;
    })
    .join("");
  const body = `${head(`${ft.titlePrefix}${team.name}.`, ft.lead, false, { slot: "firstTeam.name" })}
${cols}
${rule(64, 440, 1152, "rl")}
${shifts}`;
  return frame(11, "night", ft.section, body, null);
}

// ---------------------------------------------------------------- 12 the doors
function p12({ fixed: f }: Deck): string {
  const d = f.doors;
  const [hq, morning, teams, phone, own] = d.doors;
  const left = (
    door: (typeof d.doors)[number],
    yl: number,
    yn: number,
    yt: number,
    ysq: number,
    lx: number,
    ly: number,
  ): string =>
    `${mono({ xr: 260, yc: yl, w: 200, style: "color:#131312" }, esc(d.liveLabel))}
${t({ xr: 260, yc: yn, w: 220, fs: 21, lh: 36, wt: 500, ls: -0.01, cls: "nw" }, esc(door.name))}
${t({ xr: 260, yc: yt, w: 230, fs: 13.5, lh: 23, cls: "mut nw" }, esc(door.text))}
${box(293, ysq - 7, 14, 14, "background:#FFD400;border:2px solid #131312")}
<svg class="a" style="left:0;top:0" width="1280" height="720"><path d="M307 ${ysq + 2}L${lx} ${ly}" stroke="#131312" stroke-width="1"/></svg>`;
  const right = (
    door: (typeof d.doors)[number],
    ylab: number,
    yn: number,
    yt: number,
    ysq: number,
    live: boolean,
    ex: number,
    ey: number,
    lines = 1,
  ): string =>
    `${mono({ x: 990, yc: ylab, w: 200, style: live ? "color:#131312" : "" }, esc(live ? d.liveLabel : d.nextLabel))}
${t({ x: 990, yc: yn, w: 226, fs: 21, lh: 36, wt: 500, ls: -0.01, cls: "nw" }, esc(door.name))}
${t({ x: 990, yc: yt, w: 226, lines, fs: 13.5, lh: 19, cls: "mut" }, esc(door.text))}
${box(943, ysq - 7, 14, 14, live ? "background:#FFD400;border:2px solid #131312" : "background:#F2F2EE;border:2px solid #131312")}
<svg class="a" style="left:0;top:0" width="1280" height="720"><path d="M${ex} ${ey}L943 ${ysq}" stroke="#131312" stroke-width="1" ${live ? "" : 'stroke-dasharray="3 3"'}/></svg>`;
  const body = `${head(d.title, d.lead, true)}
${cloudCircle(640, 420, 196)}
${left(hq as (typeof d.doors)[number], 297, 319, 343, 320, 548, 385)}
${left(morning as (typeof d.doors)[number], 477, 499, 523.5, 500, 548, 448)}
${right(teams as (typeof d.doors)[number], 259, 281, 305.5, 282, true, 732, 372)}
${right(phone as (typeof d.doors)[number], 387, 409, 433.5, 410, false, 738, 416)}
${right(own as (typeof d.doors)[number], 505, 527, 551, 528, false, 732, 458, 2)}
${rule(64, 604, 1152, "rl")}
${t({ x: 64, yc: 629.5, w: 1100, fs: 17, lh: 29, wt: 500, ls: -0.01, cls: "nw" }, esc(d.closing))}`;
  return frame(12, "paper", d.section, body, null);
}

// ---------------------------------------------------------------- 13 assurances
function p13({ slots: s, fixed: f }: Deck): string {
  const a = f.assurance;
  // The walls: 40 dots each, placed by a small fixed list so the picture never changes.
  const dots = (n: number, seed: number, color: string): string => {
    let h = seed;
    const r = () => {
      h = (Math.imul(h, 1103515245) + 12345) >>> 0;
      return (h >>> 8) / 16777216;
    };
    return Array.from({ length: n }, () => {
      const x = 14 + r() * 112;
      const y = 14 + r() * 160;
      const d = 2 + r() * 4;
      return `<div class="a" style="left:${x - d / 2}px;top:${y - d / 2}px;width:${d}px;height:${d}px;border-radius:50%;background:${color}"></div>`;
    }).join("");
  };
  const NX = [64, 222, 380];
  const walls = s.partners
    .map((p, i) => {
      const x = NX[i] as number;
      return `${mono({ x, yc: 303, w: 150, slot: `partners.${i}.name`, style: i === 0 ? "color:#F2F2EE" : "color:#9C9C96" }, esc(p.name))}
${box(x, 318, 140, 190, `border:2px solid ${i === 0 ? "#F2F2EE" : "#4A4A46"}`)}
<div class="a" style="left:${x}px;top:318px;width:140px;height:190px">${dots(i === 0 ? 40 : 30, 7 + i * 31, i === 0 ? "#F2F2EE" : "#4A4A46")}</div>`;
    })
    .join("");
  const items = a.items
    .map((it, i) => {
      const x = i % 2 === 0 ? 600 : 926;
      const y = 262 + Math.floor(i / 2) * 112;
      return `${rule(x, y, 290, "rs", "#4A4A46")}
${mono({ x, yc: y + 21, w: 120, style: "color:#9C9C96" }, esc(it.no))}
${t({ x, yc: y + 43.5, w: 290, fs: 19, lh: 33, wt: 500, ls: -0.01, cls: "nw", style: "color:#F2F2EE" }, esc(it.name))}
${t({ x, yc: y + 69.5, w: 290, lines: 2, fs: 13.5, lh: 19, style: "color:#C4C4BD" }, esc(it.text))}`;
    })
    .join("");
  const body = `${head(a.title, a.lead, true)}
${mono({ x: 64, yc: 273, w: 200, style: "color:#9C9C96" }, esc(a.wallLabel))}
${walls}
${box(123, 473, 20, 20, "border:2px solid #F2F2EE;background:#131312")}${box(143, 483, 66, 1, "background:#F2F2EE")}${box(209, 477, 1, 13, "background:#F2F2EE")}
${t({ x: 64, yc: 534.5, w: 390, lines: 2, fs: 14, lh: 20, style: "color:#C4C4BD" }, esc(a.wallText))}
${items}`;
  return frame(13, "night", a.section, body, null);
}

// ---------------------------------------------------------------- 14 how we go
function p14({ fixed: f }: Deck): string {
  const tg = f.together;
  const X = [64, 364, 664, 966];
  const path = tg.path
    .map((p, i) => {
      const x = X[i] as number;
      const reached = i < 2;
      const mk = reached
        ? box(x, 278, 14, 14, "background:#131312")
        : box(x, 278, 14, 14, "background:#FFD400;border:2px solid #131312");
      return `${mono({ x, yc: 257, w: 200, style: "color:#131312" }, esc(p.when))}${mk}
${t({ x, yc: 320, w: 280, fs: 23, lh: 40, wt: 500, ls: -0.015, cls: "nw" }, esc(p.name))}
${t({ x, yc: 348.5, w: 190, lines: 2, fs: 14, lh: 19, cls: "mut" }, esc(p.text))}`;
    })
    .join("");
  const you = tg.you
    .map((y, i) => {
      const x = [64, 297, 530, 764, 997][i] as number;
      const w = i === 0 || i === 4 ? 219 : i === 2 ? 220 : 219;
      return `${box(x, 497, w, 118, "border:1px solid #131312")}
${mono({ x: x + 16, yc: 519, w: 100, style: "color:#73736E" }, esc(y.no))}
${t({ x: x + 16, yc: 543.5, w: 190, fs: 17.8, lh: 31, wt: 500, ls: -0.01, cls: "nw" }, esc(y.name))}
${t({ x: x + 16, yc: 569, w: 190, lines: 2, fs: 12.5, lh: 17, cls: "mut" }, esc(y.text))}`;
    })
    .join("");
  const body = `${head(tg.title, tg.lead, false)}
${box(64, 284, 1152, 2, "background:#C4C4BD")}${box(64, 284, 908, 2, "background:#131312")}
${path}
${rule(64, 446, 1152, "rl")}
${mono({ x: 64, yc: 472, w: 300, style: "color:#131312" }, esc(tg.youLabel))}
${you}`;
  return frame(14, "paper", tg.section, body, null);
}

// ---------------------------------------------------------------- 15 the team
function p15({ slots: s, fixed: f }: Deck): string {
  const tm = f.team;
  const X = [64, 358, 652, 946];
  const cards = [
    ...tm.people.map((p) => ({ name: p.name, role: p.role, text: p.text })),
    tm.brain,
    tm.agents,
  ]
    .map((c, i) => {
      const x = X[i] as number;
      return `${t({ x, yc: 427.5, w: 280, fs: 18.8, lh: 33, wt: 500, ls: -0.01, cls: "nw", style: "color:#F2F2EE" }, esc(c.name))}
${mono({ x, yc: 452, w: 280, style: "color:#9C9C96" }, esc(c.role))}
${t({ x, yc: 475.5, w: 226, lines: 3, fs: 13, lh: 18, style: "color:#C4C4BD" }, esc(c.text))}`;
    })
    .join("");
  const photos = tm.people
    .map((p, i) => {
      const x = X[i] as number;
      return `<div class="a" style="left:${x}px;top:196px;width:270px;height:210px;background:#555 url(${p.photo}) center/cover no-repeat;filter:grayscale(1)"></div>`;
    })
    .join("");
  // Eight small glyphs a row, four rows: each is four squares, some left out.
  const PAT = [0b1111, 0b1011, 0b1110, 0b0111, 0b1111, 0b1101, 0b1011, 0b1111];
  let grid = "";
  for (let r = 0; r < 4; r += 1) {
    for (let c = 0; c < 8; c += 1) {
      const p = PAT[(c + r * 3) % 8] as number;
      for (let k = 0; k < 4; k += 1) {
        if (p & (1 << k)) {
          grid += box(
            946 + c * 35.7 + (k % 2) * 12,
            200 + r * 60 + Math.floor(k / 2) * 12,
            10,
            10,
            "background:#FFD400",
          );
        }
      }
    }
  }
  const body = `${t({ x: 64, yc: 123.5, w: 700, fs: 39.6, lh: 46, wt: 500, ls: -0.02, cls: "nw" }, esc(tm.title))}
${photos}
<svg class="a" style="left:0;top:0" width="1280" height="720" fill="none" stroke="#73736E" stroke-width="1"><path d="M334 300H358M628 261L695 271M628 341L691 338M878 261L946 224M883 297L946 291M878 347L946 379"/></svg>
${cloud(716, 232, 150, 160, "0 0 150 160", "nwy")}
${grid}
${cards}
${rule(64, 566, 1152, "rl")}
${t({ x: 64, yc: 615, w: 900, fs: 49.4, lh: 60, wt: 500, ls: -0.027, cls: "nw" }, esc(tm.closing))}`;
  void s;
  return frame(15, "night", tm.section, body, { label: f.previewLabel, host: s.company.host });
}

export const PAGES: ((d: Deck) => string)[] = [
  p1,
  p2,
  p3,
  p4,
  p5,
  p6,
  p7,
  p8,
  p9,
  p10,
  p11,
  p12,
  p13,
  p14,
  p15,
];
