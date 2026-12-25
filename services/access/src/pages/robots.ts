// robots.txt, read the way RFC 9309 asks: the groups that name a robot win over the group for every robot, and of a
// group's rules the longest that matches wins, "allow" on a tie. "Crawl-delay" is not in that RFC, and sites use it: the
// seconds a robot should leave between two pages. Pure: no network.

type Rule = { allow: boolean; path: string };
/** `pause`: how many seconds each of its names is asked to wait. */
type Group = { names: Set<string>; rules: Rule[]; pause: Map<string, number> };

/** Only our own names and "*" are kept: a file may name any number of others. */
function groupsOf(text: string, ours: readonly string[]): Group[] {
  const known = new Set(["*", ...ours.map((name) => name.toLowerCase())]);
  const groups: Group[] = [];
  let group: Group | null = null;
  let naming = false;
  for (const raw of text.split(/\r\n?|\n/)) {
    const m = /^\s*([a-z-]+)\s*:\s*(.*)$/i.exec(raw.replace(/#.*$/, ""));
    if (!m) continue;
    const key = (m[1] as string).toLowerCase();
    const value = (m[2] as string).trim();
    if (key === "user-agent") {
      if (group === null || !naming) {
        group = { names: new Set(), rules: [], pause: new Map() };
        groups.push(group);
      }
      if (known.has(value.toLowerCase())) group.names.add(value.toLowerCase());
      naming = true;
    } else if (key === "allow" || key === "disallow") {
      naming = false;
      // An empty rule closes and opens nothing.
      if (group !== null && value !== "") group.rules.push({ allow: key === "allow", path: value });
    } else if (key === "crawl-delay") {
      // It ends no group, but it was meant for the names above it only.
      const seconds = /^\d+(\.\d+)?/.exec(value);
      for (const name of group !== null && seconds ? group.names : [])
        group?.pause.set(name, Math.max(group.pause.get(name) ?? 0, Number(seconds?.[0])));
    }
  }
  return groups;
}

/** The groups that speak to a robot: those that name it, or those for every robot ("*") when none does. */
function speakingTo(name: string, groups: readonly Group[]) {
  const own = groups.filter((g) => g.names.has(name.toLowerCase()));
  return own.length > 0
    ? { as: name, groups: own }
    : { as: "*", groups: groups.filter((g) => g.names.has("*")) };
}

/** One way of writing a path: letters outside ASCII as %XX, in capitals. */
const written = (path: string) =>
  path
    .replace(/[^\x20-\x7e]+/g, (part) => encodeURIComponent(part))
    .replace(/%[0-9a-f]{2}/gi, (part) => part.toUpperCase());

/** Whether a rule's path matches from the start: "*" is any run of letters, "$" at the end is the end. No backtracking. */
function matches(rule: string, path: string): boolean {
  const toEnd = rule.endsWith("$");
  const parts = (toEnd ? rule.slice(0, -1) : rule).split("*");
  const first = parts[0] as string;
  if (!path.startsWith(first)) return false;
  let at = first.length;
  if (parts.length === 1) return !toEnd || at === path.length;
  for (const part of parts.slice(1, -1)) {
    const found = path.indexOf(part, at);
    if (found < 0) return false;
    at = found + part.length;
  }
  const last = parts.at(-1) as string;
  if (toEnd) return path.length - last.length >= at && path.endsWith(last);
  return path.indexOf(last, at) >= 0;
}

/**
 * The name whose rules close `path` (with its query) to us, or null when it is open. Each of our names has to be let
 * in.
 */
export function robotsClosedTo(
  text: string,
  path: string,
  names: readonly string[],
): string | null {
  const groups = groupsOf(text, names);
  const asked = written(path);
  for (const name of names) {
    const to = speakingTo(name, groups);
    let best: Rule | null = null;
    for (const r of to.groups.flatMap((g) => g.rules)) {
      const rule = { ...r, path: written(r.path) };
      if (!matches(rule.path, asked)) continue;
      const longer = best === null ? 1 : rule.path.length - best.path.length;
      if (longer > 0 || (longer === 0 && rule.allow)) best = rule;
    }
    if (best !== null && !best.allow) return to.as;
  }
  return null;
}

/** How many seconds the site asks us to leave between two of its pages: the most that any of our names is asked for. */
export function robotsPauseFor(text: string, names: readonly string[]): number {
  const groups = groupsOf(text, names);
  const asked = names.flatMap((name) => {
    const to = speakingTo(name, groups);
    return to.groups.map((g) => g.pause.get(to.as.toLowerCase()) ?? 0);
  });
  return Math.max(0, ...asked);
}

/** Where it says that the site keeps its maps. */
export const robotsMaps = (text: string): string[] => [
  ...new Set(text.split(/[\r\n]+/).flatMap((l) => /^\s*sitemap\s*:\s*(\S+)/i.exec(l)?.[1] ?? [])),
];
