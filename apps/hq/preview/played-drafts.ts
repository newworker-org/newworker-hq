// The drafts of our side, played: the rules of services/access/src/data/hub/ours/drafts.ts over the sample's rows, as far
// as the screens can tell the two apart.

import type {
  HubOursChanges,
  HubOursDraft,
  HubOursEdit,
  HubPeople,
  HubPerson,
  HubStage,
} from "@hq/contracts";
import type { Customer } from "./played.js";
import { asChange } from "./played-publish.js";

type Words = Record<string, unknown>;
export class Refused extends Error {}
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

export function playDrafts(
  stages: () => HubStage[],
  people: HubPeople,
  by: HubPerson | null,
  at: string,
  data: Customer,
) {
  const drafts: HubOursDraft[] = [];
  const person = (change: Words) =>
    [...people.theirs, ...people.ours].find((one) =>
      [change.approver, change.our_person, change.signed_by].includes(one.id),
    ) ?? null;
  const drop = (gone: HubOursDraft) => void drafts.splice(drafts.indexOf(gone), 1);

  function write(edit: HubOursEdit, change: Words, was: Words | null, stage: number | null) {
    const found = {
      ...{ id: crypto.randomUUID(), object: edit.object, object_id: edit.id ?? null },
      ...{ stage, change, was, person: person(change), state: "waiting" as const, by, at },
    };
    drafts.push(found);
    return found.id;
  }
  const rewrite = (draft: HubOursDraft, change: Words) => {
    Object.assign(draft, { change, person: person(change) });
    return draft.id;
  };

  /** What stands there now, in the words of a change, and the stage it is in. */
  function nowOf({ object, id }: HubOursEdit): { now: Words; stage: HubStage | null } | null {
    if (object === "system_access") return { now: { until: null }, stage: null };
    for (const stage of stages()) {
      const behind = (rows: { id: string }[]) => {
        const i = rows.findIndex((one) => one.id === id);
        return { after: rows[i - 1]?.id ?? null };
      };
      if (object === "stage" && stage.id === id) {
        const rows = stages().filter((one) => one.product.id === stage.product.id);
        const { name, state, ready, approver, dropped_reason } = stage;
        const words = { name, state, ready, approver: approver?.id, reason: dropped_reason };
        return { stage, now: { ...words, ...behind(rows) } };
      }
      const delivery = stage.deliveries.find((one) => one.id === id);
      if (delivery)
        return { stage, now: { ...delivery, removed: false, ...behind(stage.deliveries) } };
      const test = stage.tests.find((one) => one.id === id);
      if (test)
        return { stage, now: { ...test, removed: false, result: null, ...behind(stage.tests) } };
      if ([...stage.dates, ...stage.approvals].some((one) => one.id === id))
        return { stage, now: { taken_back: false } };
    }
    return null;
  }

  const nowOfDraft = (one: HubOursDraft) =>
    nowOf({ object: one.object, id: one.object_id } as HubOursEdit);

  function edit(e: HubOursEdit): string | null {
    const change = e.change as Words;
    const made = drafts.find((one) => one.object_id === null && one.id === e.id);
    if (made) {
      if (change.removed || change.taken_back) return (drop(made), null);
      return rewrite(made, { ...made.change, ...change });
    }
    if (e.id) {
      const found = nowOf(e);
      if (!found) throw new Refused("not_found");
      if (found.stage?.state === "done") throw new Refused("stage_closed");
      const draft = drafts.find((one) => one.object_id === e.id);
      const next = { ...draft?.change, ...change };
      if (e.object === "stage" && next.state !== "dropped") delete next.reason;
      for (const key of Object.keys(next)) if (same(next[key], found.now[key])) delete next[key];
      if (Object.keys(next).length === 0) {
        if (draft) drop(draft);
        return null;
      }
      // What is written now was written over what stands there now.
      if (draft) draft.was = found.now;
      return draft ? rewrite(draft, next) : write(e, next, found.now, found.stage?.no ?? null);
    }
    const on = stages().find((one) => one.id === change.stage_id);
    /** The one draft of a new day, a new question, a value or the letter. */
    const one = drafts.find(
      (d) =>
        d.object === e.object &&
        ["stage_date", "approval", "measure_value", "letter"].includes(e.object) &&
        ["stage_id", "measure_id"].every((key) => same(d.change[key], change[key])) &&
        d.object_id === null,
    );
    if (e.object === "stage_date" && [on?.date, on?.asked_date].includes(change.day as string)) {
      if (!one) throw new Refused("same_day");
      return (drop(one), null);
    }
    const next =
      e.object === "letter"
        ? { ...change, signed_by: by?.id }
        : e.object === "stage_date"
          ? { ...change, seen: { agreed: on?.date, asked: on?.asked_date ?? null } }
          : change;
    return one ? rewrite(one, next) : write(e, next, null, on?.no ?? null);
  }

  return {
    drafts,
    edit,
    changes: (): HubOursChanges => ({
      changes: drafts.map((one) =>
        asChange(one, drafts, data, (one.object_id && (nowOfDraft(one)?.now ?? null)) || null),
      ),
      people: people.theirs,
      seen: `s${JSON.stringify(drafts).length}-${drafts.map((one) => JSON.stringify(one.change).length).join("-")}`.slice(
        0,
        100,
      ),
    }),
    takeBack: (ids: string[], only?: string) => {
      const one = drafts.find((d) => d.id === ids[0]);
      if (only && one && Object.keys(one.change).some((key) => key !== only && key !== "reason")) {
        delete one.change[only];
        if (only === "state") delete one.change.reason;
        return;
      }
      for (const id of ids) {
        const found = drafts.find((one) => one.id === id);
        if (!found) throw new Refused("not_found");
        drop(found);
        for (const child of drafts.filter((one) => one.change.stage_id === id)) drop(child);
      }
    },
  };
}
