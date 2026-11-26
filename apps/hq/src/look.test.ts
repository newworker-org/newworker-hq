// @vitest-environment node
// The rules of the look that are easy to break (design/README.md, CLAUDE.md rule 8).
// It builds the app the way "vite build" does and reads the CSS that would be shipped,
// so a class that draws a shadow fails here however it is spelled. Then it reads the source
// for what never reaches the CSS: case changed by code, and inline styles.

import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { build } from "vite";
import { beforeAll, describe, expect, it } from "vitest";

const src = import.meta.dirname;
const read = (...path: string[]) => readFileSync(join(src, ...path), "utf8");

// ---------- colours ----------

/** A colour as "r,g,b,a", so "#F4F1FB29" and "rgba(244, 241, 251, .16)" are the same thing. */
function colour(text: string): string | null {
  const hex = /^#([0-9a-f]{3,8})$/i.exec(text)?.[1];
  if (hex && [3, 4, 6, 8].includes(hex.length)) {
    const full = hex.length < 6 ? hex.replace(/./g, "$&$&") : hex;
    const [r, g, b, a = 255] = (full.match(/../g) ?? []).map((pair) => Number.parseInt(pair, 16));
    return [r, g, b, Math.round((a / 255) * 100) / 100].join(",");
  }
  const parts = /^rgba?\(([^)]*)\)$/i
    .exec(text)?.[1]
    ?.split(/[\s,/]+/)
    .filter(Boolean);
  if (!parts || parts.length < 3 || parts.some((part) => !/^[\d.]+%?$/.test(part))) return null;
  const [r, g, b, a = "1"] = parts;
  const alpha = a.endsWith("%") ? Number.parseFloat(a) / 100 : Number(a);
  return [Number(r), Number(g), Number(b), Math.round(alpha * 100) / 100].join(",");
}
const literal = /#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\([^()]*\)/gi;
const colours = (text: string) =>
  (text.match(literal) ?? []).map((found) => colour(found) ?? found);

// Every colour that has a name in CSS. "text-[red]" would reach the build as a name.
const NAMED = new Set(
  `aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet
  brown burlywood cadetblue chartreuse chocolate coral cornflowerblue cornsilk crimson cyan darkblue
  darkcyan darkgoldenrod darkgray darkgreen darkgrey darkkhaki darkmagenta darkolivegreen darkorange
  darkorchid darkred darksalmon darkseagreen darkslateblue darkslategray darkslategrey darkturquoise
  darkviolet deeppink deepskyblue dimgray dimgrey dodgerblue firebrick floralwhite forestgreen fuchsia
  gainsboro ghostwhite gold goldenrod gray green greenyellow grey honeydew hotpink indianred indigo
  ivory khaki lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral lightcyan
  lightgoldenrodyellow lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen lightskyblue
  lightslategray lightslategrey lightsteelblue lightyellow lime limegreen linen magenta maroon
  mediumaquamarine mediumblue mediumorchid mediumpurple mediumseagreen mediumslateblue
  mediumspringgreen mediumturquoise mediumvioletred midnightblue mintcream mistyrose moccasin
  navajowhite navy oldlace olive olivedrab orange orangered orchid palegoldenrod palegreen
  paleturquoise palevioletred papayawhip peachpuff peru pink plum powderblue purple rebeccapurple red
  rosybrown royalblue saddlebrown salmon sandybrown seagreen seashell sienna silver skyblue slateblue
  slategray slategrey snow springgreen steelblue tan teal thistle tomato turquoise violet wheat white
  whitesmoke yellow yellowgreen`.split(/\s+/),
);

/** The colours of the look, as index.css names them. */
const tokens = new Map(
  Array.from(read("index.css").matchAll(/--color-([\w-]+):\s*([^;]+);/g), (found) => [
    found[1] as string,
    colour((found[2] as string).trim()) ?? (found[2] as string),
  ]),
);
const allowed = new Set(tokens.values());

describe("the tokens", () => {
  it("are the colours of design/README.md, all of them and no other", () => {
    const page = read("..", "..", "..", "design", "README.md");
    const section = page.slice(page.indexOf("## Tokens"), page.indexOf("## Rules"));
    const approved = new Set(colours(section));
    expect(approved.size).toBeGreaterThan(15);
    expect([...allowed].sort()).toEqual([...approved].sort());
  });
});

// ---------- the CSS that would be shipped ----------

describe("the built CSS", () => {
  let css = "";
  let rules: { name: string; value: string }[] = [];

  beforeAll(async () => {
    const made = await build({
      root: join(src, ".."),
      logLevel: "silent",
      build: { write: false },
    });
    const files = (Array.isArray(made) ? made : [made]).flatMap((one) =>
      "output" in one ? one.output : [],
    );
    css = files
      .flatMap((file) =>
        file.type === "asset" && file.fileName.endsWith(".css") ? [file.source] : [],
      )
      .join("\n")
      // A condition is a question to the browser. Nothing in it is drawn.
      .replace(/@(supports|media|container)[^{]*\{/g, "@$1{");
    rules = Array.from(css.matchAll(/(?<=[{;])\s*([-\w]+)\s*:\s*([^;{}]+)/g), (found) => ({
      name: found[1] as string,
      value: (found[2] as string).trim(),
    }));
  }, 60_000);

  const lines = (wrong: (rule: { name: string; value: string }) => boolean) =>
    rules.filter(wrong).map((rule) => `${rule.name}: ${rule.value}`);

  it("is the app's CSS", () => {
    expect(css).toContain(".lbl{");
    expect(rules.length).toBeGreaterThan(200);
  });

  it("never changes the case of text", () => {
    // Turkish "i" must not become "I". Labels in capitals are typed as capitals in the source.
    expect(lines((rule) => rule.name === "text-transform")).toEqual([]);
  });

  it("has no shadow, no glow, no blur", () => {
    const shadow = /^(box-shadow|text-shadow|filter|backdrop-filter|-webkit-backdrop-filter)$/;
    expect(lines((rule) => shadow.test(rule.name) && rule.value !== "none")).toEqual([]);
  });

  it("has no radius", () => {
    expect(lines((rule) => /radius/.test(rule.name) && !/^0(px)?$/.test(rule.value))).toEqual([]);
  });

  it("has no gradient and no background picture", () => {
    const picture = /^(background-image|border-image|mask|mask-image|-webkit-mask-image)/;
    expect(
      lines(
        (rule) =>
          (picture.test(rule.name) && rule.value !== "none") ||
          /gradient\(/.test(rule.value) ||
          (/url\(/.test(rule.value) && rule.name !== "src"),
      ),
    ).toEqual([]);
  });

  it("has no motion", () => {
    expect(lines((rule) => /^(transition|animation)/.test(rule.name))).toEqual([]);
    expect(css).not.toContain("@keyframes");
  });

  it("draws only the colours of the look", () => {
    // Tailwind's own reset greys a placeholder with this line. index.css overrides it with "label".
    const reset = "color: color-mix(in oklab, currentcolor 50%, transparent)";
    const clear = (found: string) => found.endsWith(",0");
    const wrong = lines((rule) => {
      const value = rule.value.replace(/--[\w-]+/g, "").replace(/"[^"]*"|'[^']*'/g, "");
      const names = value.toLowerCase().split(/[^a-z-]+/);
      return (
        colours(value).some((found) => !allowed.has(found) && !clear(found)) ||
        names.some((name) => NAMED.has(name))
      );
    });
    expect(wrong.filter((line) => line !== reset)).toEqual([]);
    // Anywhere else in the file too: a selector, an at-rule.
    expect(colours(css).filter((found) => !allowed.has(found) && !clear(found))).toEqual([]);
    expect(css).toContain("::placeholder{color:var(--color-label)}");
  });

  it("ships only woff2 files of Latin and Latin Extended", () => {
    const fonts = Array.from(css.matchAll(/url\(([^)]+)\)/g), (found) => found[1] as string);
    expect(fonts.length).toBe(14);
    expect(fonts.filter((file) => !/-latin(-ext)?-\d00-normal-[\w-]+\.woff2$/.test(file))).toEqual(
      [],
    );
  });
});

// ---------- the source ----------

describe("the source", () => {
  const files = readdirSync(src, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && /\.(css|tsx?|html)$/.test(entry.name))
    .map((entry) => join(entry.parentPath, entry.name))
    .filter((file) => file !== import.meta.filename);

  function linesWith(pattern: RegExp, among = files): string[] {
    return among.flatMap((file) =>
      readFileSync(file, "utf8")
        .split("\n")
        .flatMap((line, i) => (pattern.test(line) ? [`${relative(src, file)}:${i + 1}`] : [])),
    );
  }

  it("never changes the case of text, by CSS or by code", () => {
    expect(files.length).toBeGreaterThan(15);
    expect(linesWith(/text-transform|textTransform/)).toEqual([]);
    expect(linesWith(/(?<![\w-])(uppercase|lowercase|capitalize|normal-case)(?![\w-])/)).toEqual(
      [],
    );
    expect(linesWith(/toUpperCase|toLocaleUpperCase/)).toEqual([]);
  });

  it("sets no inline style: every colour and size comes from index.css", () => {
    expect(linesWith(/\bstyle\s*=|\.style\b|cssText/)).toEqual([]);
  });

  it("names no colour outside index.css", () => {
    const shipped = files.filter((file) => !/[/\\]test[/\\]|\.test\.tsx?$|index\.css$/.test(file));
    expect(linesWith(/#[0-9a-f]{3,8}\b|\b(rgba?|hsla?|oklch|oklab)\(/i, shipped)).toEqual([]);
  });
});
