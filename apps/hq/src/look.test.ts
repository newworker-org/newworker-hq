// @vitest-environment node
// The rules of the look that are easy to break (design/README.md, CLAUDE.md rule 8):
// only the --nw-* tokens, no radius, no shadow, no gradient, motion on the token timings.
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

/** The colour tokens of the brand, as index.css lists them in :root: --nw-night: #131312; and so on. */
const tokens = new Map(
  Array.from(read("index.css").matchAll(/--nw-([\w-]+):\s*(#[0-9a-f]{3,8})\s*;/gi), (found) => [
    found[1] as string,
    colour(found[2] as string) as string,
  ]),
);
const allowed = new Set(tokens.values());
/** The names for a job (--nw-ground: var(--nw-night);), each the name of one colour token. */
const aliases = new Map(
  Array.from(read("index.css").matchAll(/--nw-([\w-]+):\s*var\(--nw-([\w-]+)\)\s*;/g), (found) => [
    found[1] as string,
    found[2] as string,
  ]),
);

/** The customer's hub (hub/hub.css): the same names with light values, and its own few colours, as design/hub.md lists them. */
const hubCss = read("hub", "hub.css");
const hubLook = readFileSync(join(src, "..", "..", "..", "design", "hub.md"), "utf8");
const hubAllowed = new Set([...colours(hubLook), ...allowed]);
/** The values one rule of hub.css sets, by name: "night" is "#f5f4f0" under data-look="light". */
const valuesOf = (rule: string, name = /--(?:nw-)?([\w-]+):\s*(#[0-9a-f]{6})\s*;/g) => {
  const at = hubCss.indexOf(`${rule} {`);
  if (at < 0) throw new Error(`hub.css has no rule ${rule}`);
  return new Map(
    Array.from(hubCss.slice(at, hubCss.indexOf("}", at)).matchAll(name), (found) => [
      found[1] as string,
      found[2] as string,
    ]),
  );
};

/** The contrast of two colours, 1 to 21, as WCAG 2.2 counts it. */
function contrast(one: string, other: string): number {
  const light = (hex: string) => {
    const [r = 0, g = 0, b = 0] = (hex.slice(1).match(/../g) ?? [])
      .map((pair) => Number.parseInt(pair, 16) / 255)
      .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const [high = 0, low = 0] = [light(one), light(other)].sort((a, b) => b - a);
  return (high + 0.05) / (low + 0.05);
}

describe("the hub's look", () => {
  const light = valuesOf('[data-look="light"]');
  const dark = valuesOf('[data-look="dark"]');
  const value = (values: Map<string, string>, name: string) => {
    const found = values.get(name);
    if (!found) throw new Error(`no ${name}`);
    return found;
  };

  it("gives every colour of the look a light value, and lists each one in design/hub.md", () => {
    for (const name of tokens.keys()) expect(light.has(name), name).toBe(true);
    expect([...new Set(colours(hubCss))].sort()).toEqual([...new Set(colours(hubLook))].sort());
  });

  it("writes every name of the theme again, so it follows the look", () => {
    const names = (css: string) =>
      [...css.matchAll(/--color-([\w-]+):\s*var\(--nw-\1\);/g)].map((found) => found[1]).sort();
    expect(names(hubCss)).toEqual(names(read("index.css")));
  });

  it("keeps words at 4.5 to 1 on every ground they stand on", () => {
    const pairs: [string, string][] = [];
    for (const word of ["paper", "grey-7", "grey-6", "grey-5", "risk"])
      for (const ground of ["night", "grey-1"])
        pairs.push([value(light, word), value(light, ground)]);
    // A pressed or closed control's ground.
    for (const word of ["paper", "grey-6", "grey-5"])
      pairs.push([value(light, word), value(light, "grey-2")]);
    pairs.push([value(light, "paper"), value(light, "yellow")]);
    for (const values of [light, dark])
      for (const kind of ["wait", "good", "late", "meet"])
        pairs.push([value(values, `${kind}-word`), value(values, `${kind}-soft`)]);
    for (const product of ["newmill", "newengine", "newshift", "newfleet", "newkeep"]) {
      const own = valuesOf(`[data-look="light"] [data-product="${product}"]`);
      for (const ground of ["night", "grey-1"])
        pairs.push([value(own, "p-word"), value(light, ground)]);
      pairs.push([value(own, "p-word"), value(own, "p-soft")]);
    }
    expect(
      pairs
        .filter(([word, ground]) => contrast(word, ground) < 4.5)
        .map(([word, ground]) => `${word} on ${ground}: ${contrast(word, ground).toFixed(2)}`),
    ).toEqual([]);
  });
});

describe("the tokens", () => {
  const page = read("..", "..", "..", "design", "README.md");
  const section = page.slice(page.indexOf("## Tokens"), page.indexOf("## Logo"));

  it("are the colours of design/README.md, all of them and no other", () => {
    const approved = new Set(colours(section));
    expect(approved.size).toBe(21);
    expect([...allowed].sort()).toEqual([...approved].sort());
  });

  it("are the brand names: night, paper, yellow, grey 1 to 7, risk, data 1 to 6, doc 1 to 4", () => {
    const names = ["night", "paper", "yellow", "risk"];
    for (let i = 1; i <= 7; i++) names.push(`grey-${i}`);
    for (let i = 1; i <= 6; i++) names.push(`data-${i}`);
    // The document colours keep the first data set, so the Ask look did not change (page 5a).
    for (let i = 1; i <= 4; i++) names.push(`doc-${i}`);
    expect([...tokens.keys()].sort()).toEqual(names.sort());
  });

  it("are the only colours Tailwind knows: each --color-* is one --nw-* token", () => {
    const theme = read("index.css");
    const named = Array.from(theme.matchAll(/--color-([\w-]+):\s*([^;]+);/g), (found) => [
      found[1],
      found[2]?.trim(),
    ]);
    expect(named.length).toBe(tokens.size + aliases.size);
    for (const [name, value] of named) expect(value).toBe(`var(--nw-${name})`);
  });

  it("name a job with an alias of one brand colour, as design/README.md lists them, and add no colour", () => {
    const listed = new Map(
      Array.from(section.matchAll(/`--nw-([\w-]+)` = `--nw-([\w-]+)`/g), (found) => [
        found[1] as string,
        found[2] as string,
      ]),
    );
    expect([...aliases.entries()].sort()).toEqual([...listed.entries()].sort());
    expect([...aliases.keys()].sort()).toEqual(["ground", "ground-raised", "ground-hover"].sort());
    for (const target of aliases.values()) expect(tokens.has(target)).toBe(true);
  });

  it("keep the brand's form and motion: radius 0, 8 px unit, 180, 320 and 420 ms", () => {
    const css = read("index.css");
    expect(css).toMatch(/--nw-radius:\s*0;/);
    expect(css).toMatch(/--nw-unit:\s*8px;/);
    expect(css).toMatch(/--nw-ease:\s*cubic-bezier\(0?\.2, 0, 0, 1\);/);
    expect(css).toMatch(/--nw-fast:\s*180ms;/);
    expect(css).toMatch(/--nw-panel:\s*320ms;/);
    expect(css).toMatch(/--nw-sign:\s*420ms;/);
  });

  it("name the type: Archivo for every word, Chivo Mono kept for a bare figure", () => {
    const css = read("index.css");
    expect(css).toMatch(/--nw-sans:\s*"Archivo"/);
    expect(css).toMatch(/--nw-mono:\s*"Chivo Mono"/);
    expect(css).toMatch(/--font-sans:\s*var\(--nw-sans\)/);
    expect(css).toMatch(/--font-mono:\s*var\(--nw-mono\)/);
  });
});

// ---------- the CSS that would be shipped ----------

describe("the built CSS", () => {
  let css = "";
  /** The hub's own file: loaded on the customer's addresses only, with its own list of colours. */
  let hub = "";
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
    const sheets = files.flatMap((file) =>
      file.type === "asset" && file.fileName.endsWith(".css") ? [String(file.source)] : [],
    );
    hub = sheets.filter((sheet) => sheet.includes("--nw-wait-soft:")).join("\n");
    css = sheets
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

  it("changes the case of text in one place only: the lbl utility, to capitals", () => {
    // The ruled preview's labels are capitals (.lab). html is lang="tr", so the browser turns i into İ.
    // Nothing else may change case.
    expect(lines((rule) => rule.name === "text-transform")).toEqual(["text-transform: uppercase"]);
    const body = /\.lbl\{([^}]*)\}/.exec(css)?.[1] ?? "";
    expect(body).toMatch(/text-transform:\s*uppercase/);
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

  it("moves only on the token timings, and never in a loop", () => {
    // Motion is welcome when it answers a touch or news. A time is a --nw-* token, not a number.
    // A Tailwind transition utility names no time itself: it takes --default-transition-duration,
    // which index.css sets to --nw-fast, and --default-transition-timing-function, set to --nw-ease.
    const time = /^(transition|animation)(-duration|-delay)?$/;
    const literal = /(?<![\w-])(\d*\.?\d+)(ms|s)\b/;
    expect(
      lines((rule) => time.test(rule.name) && literal.test(rule.value.replace(/\b0s\b/g, ""))),
    ).toEqual([]);
    const ease = /^(transition|animation)-timing-function$/;
    const token =
      /^var\(--nw-ease\)$|^var\(--tw-ease,\s*var\(--default-transition-timing-function\)\)$/;
    expect(lines((rule) => ease.test(rule.name) && !token.test(rule.value))).toEqual([]);
    expect(read("index.css")).toMatch(/--default-transition-duration:\s*var\(--nw-fast\)/);
    expect(read("index.css")).toMatch(/--default-transition-timing-function:\s*var\(--nw-ease\)/);
    expect(
      lines(
        (rule) =>
          /^animation(-iteration-count)?$/.test(rule.name) &&
          /infinite/.test(rule.value) &&
          // The one loop design/README.md names for the screen: the live blink.
          !/^nw-blink calc\(var\(--nw-sign\) \* 2\) steps\(1, ?end\) infinite$/.test(rule.value),
      ),
    ).toEqual([]);
  });

  it("draws only the colours of the look", () => {
    // Tailwind's own reset greys a placeholder with this line. index.css overrides it with grey-5.
    const reset = "color: color-mix(in oklab, currentcolor 50%, transparent)";
    const clear = (found: string) => found.endsWith(",0");
    // No see-through shade of a token (text-paper/50 builds to color-mix). Two lines are allowed:
    // Tailwind's placeholder reset above, and the scrim behind a dialog, night at 60%. (call)
    const scrim =
      /^color: ?color-mix\(in (oklab|srgb), (var\(--color-night\)|#131312) 60%, transparent\)$|^background-color: ?color-mix\(in (oklab|srgb), (var\(--color-night\)|#131312) 60%, transparent\)$/;
    expect(
      lines(
        (rule) =>
          /color-mix\(/.test(rule.value) &&
          `${rule.name}: ${rule.value}` !== reset &&
          !scrim.test(`${rule.name}: ${rule.value}`),
      ),
    ).toEqual([]);
    const wrong = lines((rule) => {
      const value = rule.value.replace(/--[\w-]+/g, "").replace(/"[^"]*"|'[^']*'/g, "");
      const names = value.toLowerCase().split(/[^a-z-]+/);
      return (
        colours(value).some((found) => !hubAllowed.has(found) && !clear(found)) ||
        names.some((name) => NAMED.has(name))
      );
    });
    expect(wrong.filter((line) => line !== reset)).toEqual([]);
    // Anywhere else in the file too: a selector, an at-rule.
    expect(colours(css).filter((found) => !hubAllowed.has(found) && !clear(found))).toEqual([]);
    // The hub's colours stand in the hub's own file and in no other.
    expect(hub).toContain("--nw-wait-soft:");
    const ours = css.replaceAll(hub.replace(/@(supports|media|container)[^{]*\{/g, "@$1{"), "");
    expect(ours.length).toBeLessThan(css.length);
    expect(colours(ours).filter((found) => !allowed.has(found) && !clear(found))).toEqual([]);
    expect(css).toContain("::placeholder{color:var(--color-grey-5)}");
  });

  it("ships only woff2 files of Latin and Latin Extended", () => {
    const fonts = Array.from(css.matchAll(/url\(([^)]+)\)/g), (found) => found[1] as string);
    // The hub's own face, one variable file for each of the two (design/hub.md).
    const theirs = fonts.filter((file) => /tasa-orbiter/.test(file));
    expect(theirs.length).toBe(2);
    expect(theirs.filter((file) => !hub.includes(file))).toEqual([]);
    expect(theirs.filter((file) => !/-latin(-ext)?-wght-normal-[\w-]+\.woff2$/.test(file))).toEqual(
      [],
    );
    const ours = fonts.filter((file) => !theirs.includes(file));
    expect(ours.length).toBe(8);
    expect(ours.filter((file) => !/archivo|chivo-mono/.test(file))).toEqual([]);
    expect(ours.filter((file) => !/-latin(-ext)?-\d00-normal-[\w-]+\.woff2$/.test(file))).toEqual(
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

  it("lets only the Ekle panel, the Brain place, the review head and the report page (its writing mark) use the shared yellow square (upload/Alive; the research rounds show it for a round that runs)", () => {
    const users = linesWith(
      /from\s+["'][^"']*upload\/Alive(\.js)?["']|from\s+["']\.\/Alive(\.js)?["']/,
    )
      .map((at) => at.replace(/:\d+$/, ""))
      .sort();
    expect(users).toEqual([
      // Sor's working sign (F1.s, B4): the blink before the step that runs now.
      "ask/Sor.tsx",
      "places/Brain.tsx",
      "reports/Raporlar.tsx",
      "reports/ReportPage.tsx",
      "research/Rounds.tsx",
      "research/StartWindow.tsx",
      // The live round on the Map (R2.2, design 1, parts 10.2, 10.3, 10.6): the step that runs now in the foot, the
      // site read now in "Okunan siteler", and the top line's live blink. Alive, nothing else.
      "research/live/Foot.tsx",
      "research/live/Sites.tsx",
      "research/live/TopLine.tsx",
      "review/Review.tsx",
      // Beyne sor on the prospect's page (sitting 2, D2): the working sign under a question, alive while the Brain writes.
      "share/Beyne.tsx",
      // The flow window (W3.1): the live sign while a job moves, and the square on what needs the person.
      // Muhammed's yes, 10 Dec; parts.test.tsx fails if the part shows yellow anywhere else.
      "ui/parts/Flow.tsx",
      "upload/EkleRead.tsx",
      "upload/EkleWindow.tsx",
    ]);
  });

  it("never changes the case of text, by CSS or by code, except the lbl utility in index.css", () => {
    expect(files.length).toBeGreaterThan(15);
    const others = files.filter((file) => !/[/\\]index\.css$/.test(file));
    expect(linesWith(/text-transform|textTransform/, others)).toEqual([]);
    expect(
      linesWith(/(?<![\w-])(uppercase|lowercase|capitalize|normal-case)(?![\w-])/, others),
    ).toEqual([]);
    expect(linesWith(/toUpperCase|toLocaleUpperCase/)).toEqual([]);
    const css = read("index.css");
    const set = [...css.matchAll(/text-transform:\s*([\w-]+)/g)].map((found) => found[1]);
    expect(set).toEqual(["uppercase"]);
    expect(/@utility lbl \{[^}]*text-transform: uppercase/.test(css)).toBe(true);
  });

  it("speaks in Archivo: the mono face only on a bare figure, never on words (SW5, design/README.md section 2)", () => {
    // The shared label and small-line classes are Archivo.
    const css = read("index.css");
    for (const name of ["lbl", "num"]) {
      const body = new RegExp(`@utility ${name} \\{([^}]*)\\}`).exec(css)?.[1] ?? "";
      expect(body, name).toMatch(/var\(--font-sans\)/);
      expect(body, name).not.toMatch(/mono/);
    }
    // The mono face is named in index.css only by its two token lines (and comments): no other
    // rule or @utility may set it, since a class built on it could be put on words.
    const monoRules = css
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .split("\n")
      .filter((line) => /--font-mono|--nw-mono/.test(line))
      .map((line) => line.trim());
    expect(monoRules).toEqual([
      '--nw-mono: "Chivo Mono", ui-monospace, Menlo, monospace;',
      "--font-mono: var(--nw-mono);",
    ]);
    // A mono class may stand only on an element whose own text has no letters: a count, a time,
    // money. The text is read as the lines that follow the class up to the element's end.
    // An arbitrary font-[...mono...] counts as a mono class. Known limit: words that arrive through a
    // plain {variable} are not seen, since the braces are dropped before the letters are looked for.
    const shipped = files.filter((file) => !/[/\\]test[/\\]|\.test\.tsx?$|\.css$/.test(file));
    const wrong = shipped.flatMap((file) => {
      const lines = readFileSync(file, "utf8").split("\n");
      return lines.flatMap((line, i) => {
        if (!/(?<![\w-])font-mono(?![\w-])|--font-mono|--nw-mono|font-\[[^\]]*[Mm]ono/.test(line))
          return [];
        const after = [
          line.slice(line.search(/font-mono|--font-mono|--nw-mono|font-\[[^\]]*[Mm]ono/)),
          ...lines.slice(i + 1, i + 4),
        ]
          .join(" ")
          .split(/<\//)[0] as string;
        const text = after.slice(after.indexOf(">") + 1).replace(/\{[^}]*\}/g, "");
        return /\p{L}/u.test(text) ? [`${relative(src, file)}:${i + 1}`] : [];
      });
    });
    expect(wrong).toEqual([]);
    // No label typed in capitals. Five shapes, each one a way a capitals label once slipped through:
    // a string of two or more capital words; one long capital word alone on its line; a quoted
    // capital word with a Turkish letter; JSX text that starts with a capital word and runs to a
    // tag or a {value} with no small letter ("KAYNAKLAR · {n}"); a capital word of any length
    // alone on its line (a field label "AD"). A match whose capital words are all short marks
    // that are meant to be capitals (team marks, units) is allowed. A ">" with a space or "=" before
    // it is a comparison or an arrow, and a word that runs on into "_" is a constant, not text.
    const MARKS = new Set(["AR", "TO", "SU", "BE", "GB", "MB", "KB", "HQ"]);
    const shapes = [
      /["`>]\s*[A-ZÇĞİÖŞÜ]{2,}(\s+[A-ZÇĞİÖŞÜ]{2,})+\s*["`<]/,
      /^\s*[A-ZÇĞİÖŞÜ]{4,}(\s+[A-ZÇĞİÖŞÜ]+)*\s*$/,
      /"[A-ZÇĞİÖŞÜ]*[ÇĞİÖŞÜ][A-ZÇĞİÖŞÜ]*"/,
      /(?<![\s=-])>\s*[A-ZÇĞİÖŞÜ]{2,}(?!\w)[^a-zçğıöşü<]*(<|\{)/,
      /^\s*[A-ZÇĞİÖŞÜ]{2,}\s*$/,
    ];
    const capsAt = (line: string) =>
      shapes.some((shape) => {
        const found = shape.exec(line)?.[0];
        return (
          found !== undefined &&
          !(found.match(/[A-ZÇĞİÖŞÜ]{2,}/g) ?? []).every((word) => MARKS.has(word))
        );
      });
    // The two labels that once slipped through, and what must stay allowed.
    expect(capsAt("          <dt className={label}>KAYNAKLAR · {answer.sources.length}</dt>")).toBe(
      true,
    );
    expect(capsAt("                AD")).toBe(true);
    expect(capsAt("    if (chosen.size > MAX_UPLOAD_BYTES) {")).toBe(false);
    expect(capsAt("          <span>{n} MB</span>")).toBe(false);
    const caps = shipped.flatMap((file) =>
      readFileSync(file, "utf8")
        .split("\n")
        .flatMap((line, i) =>
          /^\s*(\/\/|\*|\/\*)/.test(line) || !capsAt(line)
            ? []
            : [`${relative(src, file)}:${i + 1}`],
        ),
    );
    expect(caps).toEqual([]);
  });

  it("sets no inline style: every colour and size comes from index.css", () => {
    // One line may: the window part's `put`, which writes where a window stands and how big it is
    // (dragged, sized, remembered by the person, so not the look's), as four --win-* properties only.
    const put = readFileSync(join(src, "ui", "parts", "Window.tsx"), "utf8")
      .split("\n")
      .flatMap((line, i) => (/\.style\b/.test(line) ? [`ui/parts/Window.tsx:${i + 1}`] : []));
    expect(put).toHaveLength(1);
    const line = readFileSync(join(src, "ui", "parts", "Window.tsx"), "utf8")
      .split("\n")
      .find((l) => /\.style\b/.test(l));
    expect(line).toMatch(/el\.style\.setProperty\(`--win-\$\{k\}`, v\)/);
    // And one place more: the source note of the prospect's page (share/Beyne.tsx) stands where the reader pressed, written
    // as two --note-* properties and nothing else.
    const all = linesWith(/\bstyle\s*=|\.style\b|cssText/);
    const note = all.filter((at) => at.startsWith("share/Beyne.tsx"));
    expect(note).toHaveLength(2);
    const beyne = readFileSync(join(src, "share", "Beyne.tsx"), "utf8").split("\n");
    for (const at of note)
      expect(beyne[Number(at.split(":")[1]) - 1]).toMatch(
        /style\.setProperty\("--note-(top|left)"/,
      );
    expect(all.filter((at) => !at.startsWith("share/Beyne.tsx"))).toEqual(put);
  });

  it('uses yellow only for the logo and the three places ask.md names: it means "alive or needs you"', () => {
    const shipped = files.filter((file) => !/[/\\]test[/\\]|\.test\.tsx?$|index\.css$/.test(file));
    // The approved Ask look (preview 2): yellow only for alive or needs-you (the working sign's moving point), never on a finished
    // answer, so the proof line and the on-state of Sakla and İşaretle are no longer yellow. Listed
    // by line, so one more yellow anywhere, in any file or folder, fails here.
    // Frame round 3 added our own Brain's live square in the picker (gone with the picker, S3.1b), and the
    // yellow corner of the company card drawing (the approved drawing, call 3). B1a adds the small
    // square on a team's mark in the rail while one of its agents works (alive). W1.3 adds the square of a
    // job tile on the left strip that waits for the person (needs you; the design thread's word).
    // The files this branch added are listed by the content of the line, not its number, so an edit above
    // does not move them (the others keep their numbers).
    const byContent = new Set([
      "ask/Sor.tsx",
      "frame/Bar.tsx",
      "frame/PayTab.tsx",
      "frame/YolTab.tsx",
      "hub/Bar.tsx",
      "hub/Mark.tsx",
      "hub/People.tsx",
      "ui/parts/BrainButton.tsx",
      "ui/parts/Composer.tsx",
      "ui/parts/HqMenu.tsx",
      "team/TeamView.tsx",
      "team/TeamWindow.tsx",
      "today/Card.tsx",
      "today/Queue.tsx",
      "ui/parts/PublicTag.tsx",
      "ui/parts/Window.tsx",
      "work/kit/Say.tsx",
    ]);
    const yellow = /(?<![\w-])(fill|bg|text|border|outline)-yellow/;
    const found = shipped.flatMap((file) => {
      const name = relative(src, file).split("\\").join("/");
      return readFileSync(file, "utf8")
        .split("\n")
        .flatMap((line, i) =>
          yellow.test(line)
            ? [byContent.has(name) ? `${name}: ${line.trim()}` : `${name}:${i + 1}`]
            : [],
        );
    });
    expect(found).toEqual([
      // Sor's send button (F1.s, B4): yellow only while the field holds text, the question about to start work.
      'ask/Sor.tsx: const SEND_ON = "cursor-pointer bg-yellow text-night";',
      "ask/Working.tsx:232",
      // Change sets (B10D): the one square on a set that needs the person or is alive (changes/ChangeCard.tsx Mark).
      "changes/ChangeCard.tsx:38",
      // The top bar (S3.1b, A1): the number of what waits for the person (needs you).
      'frame/Bar.tsx: <b className="font-medium text-yellow">{n}</b> bekliyor',
      // Paylaşım (F1.p, A3): the time of a link in its last day (needs you, as the chip's).
      'frame/PayTab.tsx: const tone = over ? "text-grey-5" : last ? "font-medium text-yellow" : "font-medium";',
      // Yol (F1.b, A3): the current phase's square when every ask is met and the move can be made (needs you).
      'frame/YolTab.tsx: {here && <i className={`block size-2.5 ${all ? "bg-yellow" : "bg-paper"}`} />}',
      // The customer's hub (design/hub.md): the number of what waits on the other side (needs you), and the square of a
      // person of ours, which is the hub's own use of yellow.
      'hub/Bar.tsx: className="num grid h-4.5 min-w-4.5 place-items-center bg-yellow px-1 font-medium text-(--nw-on-yellow)"',
      // The mark of a stage that waits for the customer's answer (needs you).
      'hub/Mark.tsx: box: "fill-yellow stroke-(color:--nw-on-yellow) stroke-2",',
      'hub/People.tsx: person.side === "ours" ? "bg-yellow text-(--nw-on-yellow)" : "bg-grey-2 text-grey-6"',
      // The Map's Durum (B2): the swatch and the dots of a fact whose question waits for the person, "Size soruluyor" (needs you).
      "map/look.ts:138",
      // The job page (A2.3): the square of a step that runs now (alive) or waits for the person (needs you).
      "places/Job.tsx:365",
      // The left strip (S3.1c, SPEC A4, A5): the blink of a running tile, the square and words of one that waits for the person, the step on now,
      // the first day's next step, and İşler's marks. Alive, or needs you.
      "shell/FrameRail.tsx:164",
      "shell/Isler.tsx:45",
      "shell/Isler.tsx:48",
      // The bottom strip (S3.1d, sitting 1 A6): one name for its yellow, the live and the waiting square and the
      // open clashes' number (alive or needs you).
      "shell/Strip.tsx:89",
      "shell/StripView.tsx:75",
      "shell/StripView.tsx:77",
      "shell/StripView.tsx:120",
      "shell/StripView.tsx:283",
      "shell/StripView.tsx:344",
      "shell/StripView.tsx:348",
      "shell/StripView.tsx:354",
      "shell/StripView.tsx:378",
      "shell/StripView.tsx:550",
      // A team's window (F1.k, sitting 1 B5): the blink of the node at work (alive), the square, the words and the edge of
      // what waits for the person (needs you), and the "Bekliyor" of an output not decided.
      'team/TeamView.tsx: <i aria-hidden="true" className="live-blink block size-2 bg-yellow" />',
      'team/TeamView.tsx: <i aria-hidden="true" className="block size-2 bg-yellow" />',
      'team/TeamView.tsx: <span className={`mt-1 block ${state === "wait" ? "text-yellow" : "text-grey-6"}`}>',
      'team/TeamView.tsx: className={`flex flex-col gap-1 border p-4 pl-6 ${card.waiting ? "border-yellow" : "border-grey-3"}`}',
      'team/TeamView.tsx: <span className={`truncate ${row.hot ? "text-yellow" : ""}`}>{row.fate}</span>',
      'team/TeamView.tsx: <p className="flex items-center gap-2 font-medium text-yellow">',
      // F1.x: the head's state word of a team's window, 6 px, only before "Çalışıyor" (alive).
      'team/TeamWindow.tsx: <i aria-hidden="true" className="live-blink block size-1.5 flex-none bg-yellow" />',
      // Bugün (F10, sitting 2 C1): the kind's word on a waiting card, line and Hepsi row (needs you).
      'today/Card.tsx: <span className="lbl flex-none text-yellow">{kindWord(entry.line)}</span>',
      'today/Card.tsx: <span className="lbl flex-none text-yellow">{kindWord(entry.line)}</span>',
      'today/Queue.tsx: <span className="lbl w-28 flex-none truncate text-yellow">{kindWord(entry.line)}</span>',
      "ui/bits.tsx:31",
      // Ekle (B2): the one square for "alive now" and "needs you" in the upload panel and its button.
      "upload/Alive.tsx:3",
      // Ekle's Okuma and Sonuç (F1.e2): the square of a file's step that works now (alive), and the figure that waits for you.
      "upload/EkleParts.tsx:364",
      "upload/EkleRead.tsx:195",
      // Bekleyen (B8B): the mark of a line that waits for a person, the one square (waiting/Item.tsx NeedsMark).
      "waiting/Item.tsx:39",
      // The live round's money bar (R2.2, design 1, part 10.6): yellow from 80% of the cap, the warning before the
      // risk colour at the cap. The research brief names it as yellow's one other use on that screen.
      "research/live/Foot.tsx:41",
      // The Brain button (S3.1b, A1.3): the current phase square when it can move on (needs you), and the
      // Dış Beyin chip's time in its last day (needs you, A1.4).
      'ui/parts/BrainButton.tsx: ? `mx-[3px] ${ready ? "border-yellow bg-yellow" : "border-paper bg-paper"} after:absolute after:-inset-1 after:border after:border-paper after:content-[\'\']`',
      'ui/parts/BrainButton.tsx: <span className={`font-medium ${dis.last ? "text-yellow" : "text-paper"}`}>',
      // Ekipler (A2.1): the square of a team card that is Çalışıyor (alive) or Sizi bekliyor (needs you).
      "ui/parts/Card.tsx:425",
      // Ekipler (A2.2): the number of a team's jobs that wait for the person (needs you; designs/4-agent-area.md 4c).
      "ui/parts/Card.tsx:443",
      // Beyne sor's bar (sitting 2, D1): the send button is yellow only while there is text, as Sor's is.
      'ui/parts/Composer.tsx: ? "cursor-pointer border-yellow bg-yellow text-night"',
      // The road of a flow (F1.e2, sitting 1 B2): the small yellow square at the corner of a step that calls a model.
      "ui/parts/Flow.tsx:173",
      // The HQ menu (A2): a Brain's İzle square, and the number on Bugün of what waits (needs you).
      'ui/parts/HqMenu.tsx: className={`block size-2 flex-none ${word === "izle" ? "bg-yellow" : "bg-risk"}`}',
      // The window part (S3.1a, SPEC B1): the small square on a tab whose view waits for the person (needs you).
      // F3: the public tag's time left in its last day, as the chip's.
      'ui/parts/PublicTag.tsx: <span className={`font-medium ${tag.last ? "text-yellow" : "text-paper"}`}>',
      'ui/parts/Window.tsx: {t.dot && <i aria-hidden="true" className="block size-1.5 flex-none bg-yellow" />}',
      // The workspace (design/workspace.md): one tone, "it waits for you". Every word that is yellow there takes it.
      'work/kit/Say.tsx: waits: "text-yellow",',
    ]);
  });

  it("shades no token by opacity, except the dialog scrim", () => {
    const shipped = files.filter((file) => !/[/\\]test[/\\]|\.test\.tsx?$|index\.css$/.test(file));
    expect(linesWith(/-(night|paper|yellow|grey-\d|risk|data-\d)\/\d/, shipped)).toEqual([]);
  });

  it("sets type only on the steps of index.css: the preview's six sizes: figure 44, title 28, head 20, lead 16, name and body 14, num and lbl 12 (SW5b); the answer's 18 px is the one size of its own", () => {
    // A px size, or one of Tailwind's own size names (text-sm is 14 px, off the steps).
    const off = /(?<![\w-])text-(\[\d+(\.\d+)?px\]|xs|sm|base|lg|[2-9]?xl)(?![\w-])/;
    const sized = (line: string) => off.test(line);
    expect(sized('        <p className="text-[14px] text-grey-6">')).toBe(true);
    expect(sized('        <p className="text-sm text-grey-6">')).toBe(true);
    expect(sized('        <p className="text-name text-grey-6">')).toBe(false);
    expect(sized('        <p className="max-w-[62ch] leading-[1.62]">')).toBe(false);
    const skip = [
      // The answer, design/README.md section 2.
      "ask/answer/Answer.tsx",
      // Not in either lane of SW5b: the report's lead keeps the answer's 18 px until its own pass.
      "reports/ReportPage.tsx",
      // P.2: the same lead in the report window, 18 px as on the report page.
      "reports/OneReport.tsx",
      // The prospect's page (S4C): its summary is the answer's one size, 18 px.
      "share/SharePage.tsx",
      // Beyne sor (sitting 2, D2): an answer is the answer's one size, 18 px.
      "share/Beyne.tsx",
    ];
    const shipped = files.filter(
      (file) =>
        !/[/\\]test[/\\]|\.test\.tsx?$|\.css$/.test(file) &&
        !skip.includes(relative(src, file).split("\\").join("/")),
    );
    expect(linesWith(off, shipped)).toEqual([]);
  });

  it("asks for no weight the fonts do not have: the rule is Archivo 400 and 500 (brand book), and only those files are shipped", () => {
    expect(
      linesWith(/(?<![\w-])font-(thin|extralight|light|semibold|bold|extrabold|black)\b/),
    ).toEqual([]);
  });

  it("names no colour outside index.css, and hub.css for the customer's hub", () => {
    const shipped = files.filter(
      (file) => !/[/\\]test[/\\]|\.test\.tsx?$|index\.css$|[/\\]hub[/\\]hub\.css$/.test(file),
    );
    expect(linesWith(/#[0-9a-f]{3,8}\b|\b(rgba?|hsla?|oklch|oklab)\(/i, shipped)).toEqual([]);
  });
});
