import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { buildFontsModule } from "../../src/cli/deck-fonts.js";
import { photoOk } from "../../src/deck/fixed.js";
import { loadFixed } from "../../src/deck/fixed-file.js";
import { renderDeck } from "../../src/deck/render.js";
import { at, DECK_DIR, sample } from "./helpers.js";

const BRAIN = "4a1b2c3d-0000-4000-8000-000000000001";
const fixed = () => loadFixed(join(DECK_DIR, "fixed.ornek.json"));
const html = () => renderDeck(sample(), fixed(), { brainId: BRAIN });
const text = (h: string) =>
  h
    .replace(/<style[\s\S]*?<\/style>/g, "")
    .replace(/<svg[\s\S]*?<\/svg>/g, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, " ");

describe("renderDeck", () => {
  it("is one Turkish document of 15 pages at the approved size", () => {
    const h = html();
    expect(h.startsWith("<!doctype html>")).toBe(true);
    expect(h).toContain('<html lang="tr">');
    expect((h.match(/<section class="page /g) ?? []).length).toBe(15);
    expect(h).toContain("@page{size:1280px 720px;margin:0}");
    expect(h).toContain("break-after:page");
  });

  it("is the same twice, and changes with the Brain's cloud", () => {
    expect(html()).toBe(html());
    expect(
      renderDeck(sample(), fixed(), { brainId: "4a1b2c3d-0000-4000-8000-000000000009" }),
    ).not.toBe(html());
  });

  it("shows every slot's words", () => {
    const body = text(html());
    const s = sample();
    const words: string[] = [
      s.company.name,
      s.company.host,
      ...s.cover.areas.flatMap((a) => [a.label, a.short]),
      s.world.tag,
      s.world.line.text,
      ...s.moments.flatMap((m) => [m.name, m.without, m.with]),
      s.answer.question,
      ...s.answer.items.flatMap((i) => [i.head, i.text]),
      ...s.answer.sources.flatMap((x) => [x.name, x.date]),
      s.answer.unknown.text,
      ...s.memory.goes.flatMap((g) => [g.name, g.note]),
      ...s.memory.stays.flatMap((g) => [g.name, g.note]),
      s.memory.stale.question,
      s.memory.stale.closedLabel,
      s.memory.stale.closedText,
      s.memory.stale.currentText,
      ...s.teams.flatMap((t) => [t.name, t.text]),
      s.firstTeam.name,
      ...s.firstTeam.agents.flatMap((a) => [a.verb, a.text]),
      s.firstTeam.person.verb,
      s.firstTeam.person.text,
      ...s.firstTeam.shifts.flatMap((x) => [x.label, x.today, x.with]),
      ...s.partners.map((p) => p.name),
    ];
    for (const w of words) expect(body, w).toContain(w);
    for (const n of [s.cover.pages, s.cover.records, s.cover.links])
      expect(body).toContain(String(n));
  });

  it("shows every fixed word of the fixed file", () => {
    const body = text(html());
    const f = fixed();
    for (const w of [
      f.cover.lead,
      f.two.title,
      at(f.why.cols, 1).text,
      f.engine.text,
      f.numbers.note,
      f.loop.writeLabel,
      f.assurance.wallText,
      at(f.together.you, 4).text,
      f.team.closing,
    ]) {
      expect(body, w).toContain(w);
    }
  });

  it("leaves no placeholder behind", () => {
    const body = text(html());
    for (const bad of ["undefined", "null", "NaN", "[object", "{{", "${", "TODO"]) {
      expect(body).not.toContain(bad);
    }
  });

  it("asks no outside host for anything", () => {
    const h = html();
    expect(h).not.toMatch(/https?:\/\//);
    expect(h).not.toMatch(/\/\/[a-z0-9.-]+\.[a-z]{2,}\//i);
    expect(h).not.toMatch(/<link\b|<script\b|@import|<img\b/i);
    for (const m of h.matchAll(/url\(([^)]{0,30})/g)) expect(m[1]).toMatch(/^data:/);
  });

  it("has no rounded corner except the round things, no shadow and no gradient", () => {
    const h = html();
    expect(h).not.toMatch(/box-shadow|text-shadow|gradient|filter:\s*blur|drop-shadow/);
    // border-radius only on the dots, the cloud's windows and the ring
    for (const m of h.matchAll(/border-radius:([^;"}]+)/g)) expect(m[1]).toBe("50%");
  });

  it("embeds only the fonts it uses: Archivo 400 and 500, Chivo Mono 400", () => {
    const h = html();
    expect(h).toContain('font-family:"Archivo"');
    expect(h).toContain('font-family:"Chivo Mono"');
    expect(h).not.toMatch(/font-weight:\s*(600|700|800|900|bold)/);
    expect(h).not.toMatch(/font-family:"Chivo Mono";font-style:normal;font-weight:500/);
  });

  it("refuses a photograph that is not inside the file", () => {
    const f = fixed();
    at(f.team.people, 0).photo = "team/ornek.jpg";
    expect(() => renderDeck(sample(), f, { brainId: BRAIN })).toThrow(/data URL/);
  });

  it("refuses a photograph value that could leave the style attribute or the folder", () => {
    for (const bad of [
      'data:image/png;base64,AAAA");background:url(https://evil.test/x)',
      "data:image/png;base64,AAAA)}</style><script>x</script>",
      "data:image/svg+xml;base64,AAAA",
      "../secret.jpg",
      "team/../../secret.jpg",
      "/etc/passwd",
      "https://evil.test/a.jpg",
    ]) {
      expect(photoOk(bad), bad).toBe(false);
    }
    expect(photoOk("data:image/jpeg;base64,/9j/4AAQSkZJRgABAQ==")).toBe(true);
    expect(photoOk("team/ornek.jpg")).toBe(true);
    const f = fixed();
    at(f.team.people, 0).photo = 'data:image/png;base64,AAAA");background:url(https://evil.test/x)';
    expect(() => renderDeck(sample(), f, { brainId: BRAIN })).toThrow();
  });

  it("makes no element and no outside request out of hostile text in any string slot", () => {
    const payloads = [
      "<script>x</script>",
      "</style><b>x</b>",
      "url(https://evil.test/a)",
      '"><img src=//e.test/a>',
      "<svg onload=x>",
      "&lt;i&gt;&amp;",
    ];
    let k = 0;
    const hostile = (v: unknown, key: string): unknown => {
      if (typeof v === "string") {
        return key === "claims" || key === "code" || /^[0-9a-f-]{36}$/.test(v)
          ? v
          : (payloads[k++ % payloads.length] as string).slice(0, 12).padEnd(12, "x");
      }
      if (Array.isArray(v)) return v.map((x) => hostile(x, key));
      if (v && typeof v === "object")
        return Object.fromEntries(Object.entries(v).map(([a, b]) => [a, hostile(b, a)]));
      return v;
    };
    const bad = hostile(sample(), "") as ReturnType<typeof sample>;
    const tags = (h: string) => (h.match(/<[a-zA-Z][a-zA-Z0-9]*/g) ?? []).length;
    const out = renderDeck(bad, fixed(), { brainId: BRAIN });
    expect(tags(out)).toBe(tags(html()));
    expect(out).not.toMatch(/<(script|img|link|iframe|object|embed)\b/i);
    expect(out).not.toMatch(/\s(src|href|srcset|action|style)="[^"]*(https?:|\/\/)/i);
    // text that says "url(https://...)" is inert; a url( inside a style or an attribute is not
    const code = [...out.matchAll(/<style>[\s\S]*?<\/style>|\sstyle="[^"]*"/g)].map((m) => m[0]);
    for (const c of code)
      for (const m of c.matchAll(/url\(([^)]{0,30})/g)) expect(m[1]).toMatch(/^data:/);
  });

  it("keeps the embedded fonts current with the @fontsource files", () => {
    expect(readFileSync(join(DECK_DIR, "fonts-data.ts"), "utf8")).toBe(buildFontsModule());
  });
});
