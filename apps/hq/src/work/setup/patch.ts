// What a person changes in a team's settings, as sums: the settings with the changes laid over them, what is changed in
// which section, and what must be put right before it can be sent. A draft of the team and a single start use the same.
// The service decides in the end; here it is only said early (docs/contracts/workspace.md, "One patch, two uses"). Pure.

import type { WorkPatch, WorkSettings } from "@hq/contracts";

export type Depth = WorkSettings["depth"]["now"];
export type Question = WorkSettings["questions"][number];
export type Place = WorkSettings["places"][number];
export type Gate = WorkSettings["gates"][number];
export type Signal = WorkSettings["score"]["parts"][number]["signals"][number];
export type Assumption = WorkSettings["assumptions"][number];

/** The parts of the settings a person opens, by their word in the address. */
export type SectionKey =
  | "hizmetler"
  | "sorular"
  | "kaynaklar"
  | "kapilar"
  | "puanlama"
  | "varsayimlar"
  | "sinirlar"
  | "ciktilar"
  | "kurallar";
const HOLDS: Record<SectionKey, (keyof WorkPatch)[]> = {
  hizmetler: ["services"],
  sorular: ["depth", "questions", "ownQuestions"],
  kaynaklar: ["places"],
  kapilar: ["gates"],
  puanlama: ["line", "points"],
  varsayimlar: ["assumptions"],
  sinirlar: ["limits"],
  ciktilar: ["outputs"],
  kurallar: ["rules", "never", "clients"],
};

const DEPTHS: Depth[] = ["quick", "standard", "deep"];
/** Is a question asked when the team works this deep? */
export const askedAt = (q: Pick<Question, "on" | "depth">, depth: Depth) =>
  q.on && DEPTHS.indexOf(q.depth) <= DEPTHS.indexOf(depth);
export const askedCount = (s: WorkSettings, depth = s.depth.now) =>
  s.questions.filter((q) => askedAt(q, depth)).length;

/** A place the team reads: open, and it lets a program in. */
export const isRead = (place: Place) => place.on && place.state === "reads";
/** A place no switch can open. The place says why. */
export const isShut = (place: Place) =>
  ["permission", "person", "door"].includes(place.state) ||
  (place.state === "off" && place.reason !== null);

/** A gate that measures the score measures it against the team's own line: that number is changed there, once. */
export const isLine = (check: Gate["checks"][number], s: WorkSettings) =>
  check.unit === "puan" && check.min === s.score.line;

export const signalsOf = (s: WorkSettings) => s.score.parts.flatMap((part) => part.signals);
/** Every point there is. It has to be 100. */
export const FULL = 100;
export const pointsOf = (s: WorkSettings) =>
  signalsOf(s).reduce((sum, signal) => sum + signal.points, 0);

const on = <T extends { key: string; on: boolean }>(list: T[], by?: Record<string, boolean>) =>
  by ? list.map((x) => ({ ...x, on: by[x.key] ?? x.on })) : list;

function rated(signal: Signal, points: number | undefined): Signal {
  if (points === undefined || points === signal.points) return signal;
  // A half keeps its share, and stays between nothing and the whole, as the service counts it.
  const half =
    signal.half === null || signal.points === 0
      ? signal.half
      : Math.max(1, Math.min(points - 1, Math.round((signal.half * points) / signal.points)));
  const at = { full: points, half: half ?? 0, none: 0 } as Record<string, number>;
  return {
    ...signal,
    points,
    half,
    levels: signal.levels.map((level) => ({ ...level, points: at[level.key] ?? level.points })),
  };
}

/** The fewest points a signal can have: one, and two where there is a half. */
export const leastOf = (signal: Signal) => (signal.half === null ? 1 : 2);

/** The settings with the changes laid over them. */
export function applied(base: WorkSettings, patch: WorkPatch): WorkSettings {
  const line = patch.line ?? base.score.line;
  return {
    ...base,
    depth: { ...base.depth, now: patch.depth ?? base.depth.now },
    services: on(base.services, patch.services),
    questions: [
      ...on(base.questions, patch.questions),
      ...(patch.ownQuestions ?? []).map(
        (q): Question => ({
          ...{ key: q.key, ask: q.ask, part: { key: "own", name: "" }, depth: "standard" as const },
          ...{ must: false, on: true, own: true, freshDays: null, sources: [], feeds: [] },
          needs: null,
        }),
      ),
    ],
    places: on(base.places, patch.places).map((place) =>
      place.on && place.state === "off" ? { ...place, state: "reads" as const } : place,
    ),
    gates: base.gates.map((gate) => {
      const by = patch.gates?.[gate.key];
      return {
        ...gate,
        onPass: by?.onPass ?? gate.onPass,
        onFail: by?.onFail ?? gate.onFail,
        approver: by?.approver ?? gate.approver,
        checks: gate.checks.map((check) => ({
          ...check,
          min: isLine(check, base) ? line : (by?.checks?.[check.key] ?? check.min),
        })),
      };
    }),
    score: {
      line,
      parts: base.score.parts.map((part) => {
        const signals = part.signals.map((s) => rated(s, patch.points?.[s.key]));
        const points = patch.points ? signals.reduce((sum, s) => sum + s.points, 0) : part.points;
        return { ...part, signals, points };
      }),
    },
    rules: on(base.rules, patch.rules),
    assumptions: base.assumptions.map((one) => {
      const by = patch.assumptions?.[one.key];
      return by ? { ...one, state: by.state, says: by.says ?? one.says, by: null } : one;
    }),
    never: patch.never ?? base.never,
    clients: patch.clients ?? base.clients,
    limits: { ...base.limits, ...patch.limits },
    outputs: on(base.outputs, patch.outputs),
  };
}

const kept = <T>(all: Record<string, T> | undefined, differs: (key: string, value: T) => boolean) =>
  Object.fromEntries(Object.entries(all ?? {}).filter(([key, value]) => differs(key, value)));
const filled = (x: unknown) =>
  x !== undefined && !(typeof x === "object" && x !== null && Object.keys(x).length === 0);
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Without what says the same as the settings: a switch put back is no change. */
export function tidy(base: WorkSettings, patch: WorkPatch): WorkPatch {
  const switched = (list: { key: string; on: boolean }[], by?: Record<string, boolean>) =>
    kept(by, (key, value) => list.find((x) => x.key === key)?.on !== value);
  const gates = Object.entries(patch.gates ?? {}).map(([key, by]) => {
    const gate = base.gates.find((g) => g.key === key);
    const checks = kept(
      by.checks,
      (k, n) => gate?.checks.find((check) => check.key === k)?.min !== n,
    );
    const rest = Object.entries(by).filter(
      ([k, v]) => k !== "checks" && gate?.[k as "onPass"] !== v,
    );
    return [key, { ...Object.fromEntries(rest), ...(filled(checks) ? { checks } : {}) }] as const;
  });
  const next: WorkPatch = {
    depth: patch.depth === base.depth.now ? undefined : patch.depth,
    services: switched(base.services, patch.services),
    questions: switched(base.questions, patch.questions),
    ownQuestions: patch.ownQuestions?.length ? patch.ownQuestions : undefined,
    places: switched(base.places, patch.places),
    gates: Object.fromEntries(gates.filter(([, by]) => filled(by))),
    line: patch.line === base.score.line ? undefined : patch.line,
    points: kept(patch.points, (k, n) => signalsOf(base).find((s) => s.key === k)?.points !== n),
    rules: switched(base.rules, patch.rules),
    assumptions: kept(patch.assumptions, (k, by) => {
      const one = base.assumptions.find((a) => a.key === k);
      return one?.state !== by.state || (by.says !== undefined && by.says !== one.says);
    }),
    never: same(patch.never, base.never) ? undefined : patch.never,
    clients: same(patch.clients, base.clients) ? undefined : patch.clients,
    limits: Object.fromEntries(
      Object.entries(patch.limits ?? {}).filter(
        ([k, v]) => v !== undefined && base.limits[k as "runUsd"] !== v,
      ),
    ),
    outputs: switched(base.outputs, patch.outputs),
  };
  // An empty list is a change ("nobody is on it any more"), an empty record is none.
  return Object.fromEntries(Object.entries(next).filter(([, v]) => Array.isArray(v) || filled(v)));
}

/** The changes with one more. What stands in a record is added to it, a list takes the place of the old one. */
export function change(base: WorkSettings, patch: WorkPatch, by: WorkPatch): WorkPatch {
  const gates = { ...patch.gates };
  for (const [key, next] of Object.entries(by.gates ?? {})) {
    const old = gates[key];
    gates[key] = { ...old, ...next, checks: { ...old?.checks, ...next.checks } };
  }
  return tidy(base, {
    ...patch,
    ...by,
    services: { ...patch.services, ...by.services },
    questions: { ...patch.questions, ...by.questions },
    places: { ...patch.places, ...by.places },
    points: { ...patch.points, ...by.points },
    rules: { ...patch.rules, ...by.rules },
    assumptions: { ...patch.assumptions, ...by.assumptions },
    limits: { ...patch.limits, ...by.limits },
    outputs: { ...patch.outputs, ...by.outputs },
    gates,
  });
}

/** How many things are changed: in one section, or in all of them. */
export function changesIn(patch: WorkPatch, section?: SectionKey): number {
  const keys = section ? HOLDS[section] : (Object.keys(patch) as (keyof WorkPatch)[]);
  return keys.reduce((sum, key) => {
    const value = patch[key];
    if (value === undefined) return sum;
    if (key === "never" || key === "clients" || typeof value !== "object") return sum + 1;
    return sum + (Array.isArray(value) ? value.length : Object.keys(value).length);
  }, 0);
}
/** "Varsayılana dön": the changes without those of one section. */
export function without(patch: WorkPatch, section: SectionKey): WorkPatch {
  return Object.fromEntries(
    Object.entries(patch).filter(([key]) => !HOLDS[section].includes(key as keyof WorkPatch)),
  );
}

/**
 * The points a person set stay, and what is left of 100 is shared among the others as they stood to each other. Null:
 * nothing is left to share, or nobody to share it with.
 */
export function shared(base: WorkSettings, patch: WorkPatch): Record<string, number> | null {
  const set = patch.points ?? {};
  const others = signalsOf(base).filter((s) => set[s.key] === undefined);
  const left = FULL - Object.values(set).reduce((sum, n) => sum + n, 0);
  const were = others.reduce((sum, s) => sum + s.points, 0);
  if (left < 0 || were === 0) return null;
  const exact = others.map((s) => ({ key: s.key, n: (s.points * left) / were }));
  const out = Object.fromEntries(exact.map(({ key, n }) => [key, Math.floor(n)]));
  // The whole points lost by rounding down go to those who lost most.
  let rest = left - Object.values(out).reduce((sum, n) => sum + n, 0);
  for (const { key } of exact.sort((a, b) => (b.n % 1) - (a.n % 1))) {
    if (rest < 1) break;
    out[key] = (out[key] ?? 0) + 1;
    rest -= 1;
  }
  return others.every((s) => (out[s.key] ?? 0) >= leastOf(s)) ? out : null;
}

/** What must be put right before anything can be saved, tried or started, and where. */
export function problemOf(s: WorkSettings): { section: SectionKey; line: string } | null {
  const points = pointsOf(s);
  if (s.score.parts.length > 0 && points !== FULL)
    return { section: "puanlama", line: `Puanların toplamı ${points}. Toplam 100 olmalı.` };
  if (s.services.length > 0 && !s.services.some((one) => one.on))
    return { section: "hizmetler", line: "En az bir hizmet açık kalmalı." };
  if (s.limits.runUsd <= 0)
    return { section: "sinirlar", line: "Bir çalışmanın sınırı 0 $ olamaz." };
  if (s.limits.monthUsd !== null && s.limits.runUsd > s.limits.monthUsd)
    return { section: "sinirlar", line: "Bir çalışmanın sınırı ayın sınırını aşamaz." };
  return null;
}

/** A pasted list: a company a line, its name and its address in any order, parted by a comma, a semicolon or a tab. */
export function readList(pasted: string): { name: string; address: string | null }[] {
  const isAddress = (word: string) => /^(https?:\/\/)?[\w-]+(\.[\w-]+)+(\/\S*)?$/i.test(word);
  const seen = new Set<string>();
  return pasted.split("\n").flatMap((row) => {
    const cells = row
      .split(/[,;\t]/)
      .map((cell) => cell.trim())
      .filter(Boolean);
    // "Örnek Kahve ornek-kahve.example" without a comma
    const last = cells.length === 1 ? cells[0]?.split(/\s+/) : undefined;
    if (last && last.length > 1 && isAddress(last.at(-1) as string))
      cells.splice(0, 1, last.slice(0, -1).join(" "), last.at(-1) as string);
    const address = cells.find(isAddress) ?? null;
    const name = cells.find((cell) => cell !== address) ?? address;
    if (!name || seen.has(name.toLocaleLowerCase("tr"))) return [];
    seen.add(name.toLocaleLowerCase("tr"));
    return [{ name, address }];
  });
}
