// A template while it is being changed: the same stages as texts one can type into, each with a key that stays when the
// rows change places. Pure.

import type { HubTemplateFile } from "@hq/contracts";
import { S } from "./words.js";

export type TestRow = { key: string; sentence: string; limit: string };
export type StageRow = {
  key: string;
  name: string;
  days: string;
  deliveries: { key: string; name: string }[];
  tests: TestRow[];
};
/** `from`: the version it was changed from. */
export type Editing = { from: number; rows: StageRow[] };

let made = 0;
export const newKey = () => `new${++made}-${Math.random().toString(36).slice(2, 8)}`;

export const rowsFrom = (file: HubTemplateFile): StageRow[] =>
  file.stages.map((s, i) => ({
    key: `s${i}`,
    name: s.name,
    days: String(s.working_days),
    deliveries: s.deliveries.map((name, j) => ({ key: `d${j}`, name })),
    tests: s.tests.map((t, j) => ({
      key: `t${j}`,
      sentence: t.sentence,
      limit: t.limit === undefined ? "" : String(t.limit).replace(".", ","),
    })),
  }));

/** A whole number of days that a template takes, or null. */
export function daysOf(typed: string): number | null {
  const n = /^\d{1,3}$/.test(typed.trim()) ? Number(typed) : 0;
  return n >= 1 && n <= 750 ? n : null;
}
/** A limit: empty is none, null is no number. */
export function limitOf(typed: string): number | undefined | null {
  const text = typed.trim().replace(",", ".");
  if (text === "") return undefined;
  return /^-?\d{1,12}(\.\d{1,6})?$/.test(text) ? Number(text) : null;
}

/** The rows in the order of their days. One without a day stays where it is, after the row before it. */
export function inOrder(rows: StageRow[]): StageRow[] {
  let last = 0;
  const at = rows.map((row) => {
    last = daysOf(row.days) ?? last;
    return { row, day: last };
  });
  return at.sort((a, b) => a.day - b.day).map(({ row }) => row);
}

/** What still has to be put right, by the key of the row (a test: "<stage>/<test>") and the field in it. */
export function faultsOf(rows: StageRow[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const row of rows) {
    if (row.name.trim() === "") out[`${row.key}.name`] = S.need.name;
    if (daysOf(row.days) === null) out[`${row.key}.days`] = S.need.days;
    for (const t of row.tests) {
      if (limitOf(t.limit) === null) out[`${row.key}/${t.key}.limit`] = S.need.limit;
      if (t.sentence.trim() === "" && t.limit.trim() !== "")
        out[`${row.key}/${t.key}.sentence`] = S.need.sentence;
    }
  }
  return out;
}

/** The file these rows say. An empty delivery or test is left out. Asked only when faultsOf finds none. */
export const fileOf = (rows: StageRow[]): HubTemplateFile => ({
  stages: inOrder(rows).map((row) => ({
    name: row.name.trim(),
    working_days: daysOf(row.days) ?? 1,
    deliveries: row.deliveries.map((d) => d.name.trim()).filter((name) => name !== ""),
    tests: row.tests
      .filter((t) => t.sentence.trim() !== "")
      .map((t) => {
        const limit = limitOf(t.limit);
        return { sentence: t.sentence.trim(), ...(typeof limit === "number" ? { limit } : {}) };
      }),
  })),
});
