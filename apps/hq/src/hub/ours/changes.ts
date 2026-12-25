// The list of what is not published, in words: each change as it was and as it will be. Without a screen, so a test can
// read it. What the service says of each is in contracts/hub-ours-publish.ts.

import type { HubOursChange, HubOursChanges, HubOursEdit } from "@hq/contracts";
import { dayMonth } from "../dates.js";
import { nameOf } from "../People.js";
import { W } from "../words.js";
import { O } from "./words.js";

type Words = Record<string, unknown>;
export type ChangeLine = {
  /** The word of the row it changes. Null: the change is one thing, a new row or a question. */
  key: string | null;
  label: string;
  before: string | null;
  after: string;
  /** What stands there now, where that is another thing than the draft was written over. */
  now: string | null;
};

const number = (n: unknown) => `${n}`.replace(".", ",");
const text = (value: unknown) => (typeof value === "string" ? value : null);
const joined = (...parts: (string | null | false | undefined)[]) =>
  parts.filter(Boolean).join(", ");

type Result = { day: string; passed: boolean; result: number | null; out_of: number | null };
const resultIn = (r: Result) =>
  joined(
    r.passed ? W.passed : W.failedTest,
    r.result !== null && number(r.result) + (r.out_of === null ? "" : ` / ${number(r.out_of)}`),
    dayMonth(r.day),
  );

function wordOf(key: string, words: Words | null, change: HubOursChange, people: Names): string {
  const value = words?.[key] ?? null;
  if (key === "approver") return people.find((one) => one.id === value)?.name ?? O.nobody;
  if (value === null) return O.none;
  if (key === "state") {
    if (change.object === "delivery") return W.deliveryState[value as "ready"] ?? O.none;
    if (value === "asked") return W.waitsApproval;
    return joined(W.stageState[value as "done"], value === "dropped" && text(words?.reason));
  }
  if (key === "ready") return `%${value}`;
  if (key === "until") return dayMonth(value as string);
  if (key === "result") return resultIn(value as Result);
  return typeof value === "number" ? number(value) : `${value}`;
}
type Names = HubOursChanges["people"];

/** Everything one draft changes. A row says each of its words apart, so that one of them can be taken back alone. */
export function linesOf(change: HubOursChange, people: Names): ChangeLine[] {
  const { object, change: c, now } = change;
  const one = (
    label: string,
    before: string | null,
    after: string,
    stands: string | null = null,
  ) => [{ key: null, label, before, after, now: change.clash?.why === "changed" ? stands : null }];
  if (c.taken_back) return one(object === "approval" ? O.askApproval : O.newDay, null, O.isBack);
  if (c.removed) return one(O.remove, null, O.isRemoved);
  if (object === "approval") return one(O.askApproval, null, O.isAsked);
  if (object === "stage_date") {
    const seen = (c.seen ?? {}) as Words;
    const day = (words: Words | null) => {
      const found = text(words?.asked) ?? text(words?.agreed);
      return found && dayMonth(found);
    };
    const after = joined(dayMonth(c.day as string), text(c.reason));
    return one(O.newDay, text(seen.agreed) && dayMonth(seen.agreed as string), after, day(now));
  }
  if (object === "measure_value") {
    const word = (value: unknown) => (typeof value === "number" ? number(value) : O.none);
    return one(dayMonth(c.day as string), word(c.seen), number(c.value), word(now?.value));
  }
  if (object === "letter")
    return one(O.letter, text(change.was?.text), text(c.text) ?? "", text(now?.text) ?? O.none);
  if (change.object_id === null) {
    const words =
      object === "stage"
        ? joined(dayMonth(c.day as string), change.person && nameOf(change.person))
        : object === "delivery"
          ? joined(W.deliveryState[(c.state as "planned") ?? "planned"], text(c.line), text(c.link))
          : object === "test"
            ? joined(
                typeof c.limit === "number" && W.limit(number(c.limit)),
                c.result ? resultIn(c.result as Result) : W.notTried,
              )
            : joined(change.person && nameOf(change.person), text(c.may));
    return one(O.fresh[object] ?? O.changeName, null, words);
  }
  return Object.keys(c)
    .filter((key) => key !== "reason")
    .map((key) => {
      const clashes = change.clash?.why === "changed" && change.clash.keys.includes(key);
      const [from, to] = change.place ?? [];
      const place = key === "after";
      return {
        key,
        label: (key === "sentence" ? O.sentence : O.words[key]) ?? O.changeName,
        before: place ? (from ? O.place(from) : null) : wordOf(key, change.was, change, people),
        after: place ? O.place(to ?? 1) : wordOf(key, c, change, people),
        now: clashes ? wordOf(key, now, change, people) : null,
      };
    });
}

/** The same change, written once more over what stands there now. */
export function again({ object, object_id, change: c }: HubOursChange, key: string | null) {
  const { seen: _, signed_by: __, ...words } = c;
  if (key === null) return { object, change: words } as HubOursEdit;
  const reason = key === "state" && c.reason ? { reason: c.reason } : {};
  return { object, id: object_id, change: { [key]: c[key], ...reason } } as HubOursEdit;
}

export const countOf = (found: HubOursChanges) =>
  found.changes.reduce((n, one) => n + linesOf(one, found.people).length, 0);
/** How many of them wait for one of us to choose. */
export const clashesIn = (found: HubOursChanges) =>
  found.changes.filter((one) => one.clash !== null).length;
