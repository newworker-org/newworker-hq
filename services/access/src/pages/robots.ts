// robots.txt, read the way RFC 9309 asks: the groups that name a robot win over the group for every robot, and of a
// group's rules the longest that matches wins, "allow" on a tie. Pure: no network.

type Rule = { allow: boolean; path: string };
type Group = { names: string[]; rules: Rule[] };

function groupsOf(text: string): Group[] {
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
        group = { names: [], rules: [] };
        groups.push(group);
      }
      group.names.push(value.toLowerCase());
      naming = true;
    } else if (key === "allow" || key === "disallow") {
      naming = false;
      // An empty rule closes and opens nothing.
      if (group !== null && value !== "") group.rules.push({ allow: key === "allow", path: value });
    }
  }
  return groups;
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
 * in: by the groups that name it, or by the group for every robot ("*") when none does.
 */
export function robotsClosedTo(
  text: string,
  path: string,
  names: readonly string[],
): string | null {
  const groups = groupsOf(text);
  const asked = written(path);
  for (const name of names) {
    const own = groups.filter((g) => g.names.includes(name.toLowerCase()));
    const rules = (own.length > 0 ? own : groups.filter((g) => g.names.includes("*"))).flatMap(
      (g) => g.rules,
    );
    let best: Rule | null = null;
    for (const r of rules) {
      const rule = { ...r, path: written(r.path) };
      if (!matches(rule.path, asked)) continue;
      const longer = best === null ? 1 : rule.path.length - best.path.length;
      if (longer > 0 || (longer === 0 && rule.allow)) best = rule;
    }
    if (best !== null && !best.allow) return own.length > 0 ? name : "*";
  }
  return null;
}
