// The robot's pure parts (task 3.2): the list of pages, the file names, working hours and the
// four judgements (error state, top bar, bottom strip, worker beat). The browser part is
// scripts/robot.ts. Nothing here opens a page, calls the network or reads the clock by itself,
// so every rule can be tested with plain numbers.

/** The two widths every page is opened at: a big monitor and a common laptop. */
export const WIDTHS = [
  { width: 2570, height: 1300 },
  { width: 1536, height: 864 },
] as const;

// ---------- the pages ----------

/** What the robot may fill a route's parameter with. Any other parameter name is a catch-all. */
export const PARAMS = ["slug", "key", "id", "batch"] as const;
export type ParamName = (typeof PARAMS)[number];

/**
 * Every address in the router's source (apps/hq/src/router.tsx), as a pattern like
 * "/brains/$slug/reports". It reads `at("x", ...)`, `reportAt("x", ...)` and `path: "x"`.
 * The root itself has no path and is not a page. Order is the order in the file, no repeats.
 */
export function routePatterns(source: string): string[] {
  const found: string[] = [];
  const pattern = /(?:\bat|\breportAt)\(\s*"([^"]*)"|\bpath:\s*"([^"]*)"/g;
  for (const match of source.matchAll(pattern)) {
    const raw = match[1] ?? match[2] ?? "";
    const path = raw.startsWith("/") ? raw : `/${raw}`;
    if (!found.includes(path)) found.push(path);
  }
  return found;
}

/** The names of the parameters of a pattern: "/brains/$slug/uploads/$batch" gives slug, batch. */
export function paramsOf(pattern: string): string[] {
  return [...pattern.matchAll(/\$([A-Za-z]+)/g)].map((m) => m[1] ?? "");
}

/**
 * True when the robot may open the pattern: it has no parameter, or only the ones in PARAMS.
 * A pattern with another parameter (the "/brains/$slug/$tab" place that says "soon") is a
 * catch-all, not a page.
 */
export function isPage(pattern: string): boolean {
  return paramsOf(pattern).every((p) => (PARAMS as readonly string[]).includes(p));
}

/** The real address, or null when a parameter has no value (no id could be read for it). */
export function fillRoute(
  pattern: string,
  values: Partial<Record<ParamName, string>>,
): string | null {
  let missing = false;
  const path = pattern.replace(/\$([A-Za-z]+)/g, (_all, name: string) => {
    const value = values[name as ParamName];
    if (!value) {
      missing = true;
      return "";
    }
    return encodeURIComponent(value);
  });
  return missing ? null : path;
}

/**
 * The picture's file name. It comes from the pattern and the width only, never from a name or
 * a number found on screen: "/brains/$slug/reports" at 2570 is "brains-slug-reports-2570.png".
 */
export function pictureName(pattern: string, width: number): string {
  const words = pattern
    .split("/")
    .filter(Boolean)
    .map((w) => w.replace(/[^A-Za-z0-9]/g, ""))
    .filter(Boolean);
  return `${words.length > 0 ? words.join("-") : "home"}-${width}.png`;
}

// ---------- working hours ----------

/**
 * Working hours: Monday to Friday, 09:00 to 19:00 in Istanbul. Only inside them must the worker
 * loop be alive. Outside them it may rest, and the robot says the beat check was skipped.
 * The clock is read through the time zone's name, so no offset is written here.
 */
export const WORKING_HOURS = {
  timeZone: "Europe/Istanbul",
  fromHour: 9,
  toHour: 19,
  days: ["Mon", "Tue", "Wed", "Thu", "Fri"],
} as const;

/** How old the newest beat may be, inside working hours. */
export const BEAT_MAX_AGE_MS = 10 * 60 * 1000;

export function isWorkingTime(now: Date): boolean {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: WORKING_HOURS.timeZone,
    weekday: "short",
    hour: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const day = parts.find((p) => p.type === "weekday")?.value ?? "";
  const hour = Number(parts.find((p) => p.type === "hour")?.value ?? "-1");
  return (
    (WORKING_HOURS.days as readonly string[]).includes(day) &&
    hour >= WORKING_HOURS.fromHour &&
    hour < WORKING_HOURS.toHour
  );
}

export type Check = { status: "ok" | "skipped" | "failed"; message: string };

/**
 * The worker loop's beat. The HQ's API does not send the `worker_beat` rows (a row is taken away
 * when the work stops), so the robot reads the newest step the loop wrote, through GET /api/live.
 * `newest` is that step's time, or null when there is no step at all.
 */
export function beatCheck(now: Date, newest: Date | null): Check {
  if (!isWorkingTime(now)) {
    return { status: "skipped", message: "outside working hours (Mon-Fri 09:00-19:00 Istanbul)" };
  }
  if (newest === null) {
    return { status: "failed", message: "the worker loop has written no step and no beat at all" };
  }
  const age = now.getTime() - newest.getTime();
  const minutes = Math.floor(age / 60_000);
  if (age > BEAT_MAX_AGE_MS) {
    return {
      status: "failed",
      message: `the worker loop wrote no beat in the last 10 minutes (the newest is ${minutes} minutes old)`,
    };
  }
  return { status: "ok", message: `the newest beat is ${Math.max(0, minutes)} minutes old` };
}

// ---------- boxes ----------

export type Box = { x: number; y: number; width: number; height: number };
const right = (b: Box) => b.x + b.width;
const bottom = (b: Box) => b.y + b.height;

/** The part two boxes share, as a box, or null when they only touch or do not meet. */
export function overlap(a: Box, b: Box): Box | null {
  const x = Math.max(a.x, b.x);
  const y = Math.max(a.y, b.y);
  const w = Math.min(right(a), right(b)) - x;
  const h = Math.min(bottom(a), bottom(b)) - y;
  return w > 0.5 && h > 0.5 ? { x, y, width: w, height: h } : null;
}

export type Drawn = { label: string; box: Box };

/**
 * What is drawn under the bottom strip: the visible things whose box meets the strip's box. The
 * caller has already left out the strip's own contents and the frame around it. A label is a tag
 * and a class, never text from the screen.
 */
export function underStrip(strip: Box, drawn: readonly Drawn[]): Drawn[] {
  return drawn.filter((d) => overlap(strip, d.box) !== null);
}

// ---------- the top bar ----------

export type Zone = "left" | "middle" | "right";
export const ZONES: readonly Zone[] = ["left", "middle", "right"];
/** Content may stand this far from the bar's own edge, in pixels. */
export const BAR_EDGE_SLACK = 64;
/** The widest empty stretch inside the bar, as a share of its width. */
export const BAR_MAX_GAP = 0.4;

/**
 * The top bar's content must span the bar: each of its three zones (left, middle, right) holds
 * something visible, the left one starts at the bar's left edge, the right one ends at its right
 * edge, and no empty stretch between two neighbours is wider than BAR_MAX_GAP of the bar.
 * `content` is the boxes of the visible things in each zone. Returns plain sentences.
 */
export function barProblems(bar: Box, content: Record<Zone, readonly Box[]>): string[] {
  const problems: string[] = [];
  for (const zone of ZONES) {
    if (content[zone].length === 0) {
      problems.push(`the ${zone} zone of the top bar holds nothing visible`);
    }
  }
  const all = ZONES.flatMap((z) => content[z]).sort((a, b) => a.x - b.x);
  const first = all[0];
  if (first === undefined) return problems;
  if (first.x - bar.x > BAR_EDGE_SLACK) {
    problems.push(
      `the top bar's content starts ${Math.round(first.x - bar.x)} px from its left edge`,
    );
  }
  const end = Math.max(...all.map(right));
  if (right(bar) - end > BAR_EDGE_SLACK) {
    problems.push(
      `the top bar's content ends ${Math.round(right(bar) - end)} px before its right edge`,
    );
  }
  let reach = right(first);
  let widest = 0;
  for (const box of all.slice(1)) {
    widest = Math.max(widest, box.x - reach);
    reach = Math.max(reach, right(box));
  }
  if (widest > bar.width * BAR_MAX_GAP) {
    problems.push(
      `the top bar has an empty stretch of ${Math.round(widest)} px (${Math.round((widest / bar.width) * 100)}% of its width)`,
    );
  }
  return problems;
}

// ---------- an error state on a page ----------

/**
 * Words the HQ shows when something is wrong: a failed ask, a missing page, the sign-in screens.
 * They are fixed words of the app (apps/hq/src/ui/states.tsx, shell/Gate.tsx, places/Brain.tsx),
 * and the router library's own default messages. The app has no error boundary of its own.
 */
export const ERROR_WORDS = [
  "HQ yanıt vermedi",
  "Çevrimdışısınız",
  "Yeniden dene",
  "Sayfa bulunamadı",
  "Bu adreste bir sayfa yok",
  "Giriş yapın",
  "Bu adres listede yok",
  "Something went wrong",
  "Not Found",
];

/** Which error words this page text holds. `alerts` are the texts of visible role="alert" elements. */
export function errorSigns(pageText: string, alerts: readonly string[]): string[] {
  const signs = ERROR_WORDS.filter((w) => pageText.includes(w)).map((w) => `the page says "${w}"`);
  for (const alert of alerts) signs.push(`an alert is showing: "${alert.slice(0, 80)}"`);
  return signs;
}

// ---------- the report ----------

export type PageResult = { name: string; failures: string[]; note?: string };

/** The plain list, page by page: every page, and under a failed one each failure. */
export function report(
  pages: readonly PageResult[],
  beat: Check,
): { text: string; failed: boolean } {
  const lines: string[] = [];
  let failed = false;
  for (const page of pages) {
    if (page.failures.length === 0) {
      lines.push(`ok      ${page.name}${page.note ? ` (${page.note})` : ""}`);
      continue;
    }
    failed = true;
    lines.push(`FAILED  ${page.name}`);
    for (const f of page.failures) lines.push(`          - ${f}`);
  }
  const tag = { failed: "FAILED ", skipped: "skipped", ok: "ok     " }[beat.status];
  lines.push(`${tag} worker beat: ${beat.message}`);
  if (beat.status === "failed") failed = true;
  return { text: lines.join("\n"), failed };
}
