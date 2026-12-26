// What is laid over the customer's pages, and a day as one types it: without a screen.

import type { HubOursDraft, HubOursPlan, HubPlan, HubStage } from "@hq/contracts";
import { describe, expect, it } from "vitest";
import { play } from "../../../preview/played.js";
import { dayFrom, written } from "./days.js";
import { behind, homeOver, madeWhole, planOver, stageOverWhole } from "./drafts.js";

const DAY = "2026-12-24";
const read = async <T>(path: string) => (await (await play("agency", DAY, 0)(path)).json()) as T;
const draft = (
  id: string,
  object: HubOursDraft["object"],
  change: HubOursDraft["change"],
  on: Partial<HubOursDraft> = {},
): HubOursDraft => ({
  ...{ id, object, change, object_id: null, stage: null, was: null, person: null },
  ...{ state: "waiting" as const, by: null, at: `${DAY}T09:00:00+03:00`, ...on },
});
const over = <T extends object>(answer: T, drafts: HubOursDraft[]) =>
  ({ ...answer, marks: { drafts, hidden: [], notes: [] } }) as T;

describe("changes laid over the page", () => {
  it("leave it as it is where there are none", async () => {
    const plan = over(await read<HubPlan>("/plan"), []);
    expect(planOver(plan)).toBe(plan);
  });

  it("move a stage, add one behind another and count them anew", async () => {
    const plan = await read<HubPlan>("/plan");
    const [, shift] = plan.products;
    const ids = shift?.stages.map((one) => one.id) ?? [];
    const added = { product_id: shift?.id, name: "Örnek yeni", day: "2027-06-01", after: ids[0] };
    const found = planOver(
      over(plan, [
        draft("new", "stage", added),
        draft("d2", "stage", { after: null, name: "Örnek ad" }, { object_id: ids[2] }),
        draft("d3", "delivery", { stage_id: "new", name: "Örnek teslim" }),
      ]),
    ).products[1];
    expect(found?.stages.map((one) => one.id)).toEqual([
      ids[2],
      ids[0],
      "new",
      ids[1],
      ...ids.slice(3),
    ]);
    expect(found?.stages.map((one) => one.order)).toEqual(ids.concat("new").map((_, i) => i + 1));
    expect(found?.stages[0]?.name).toBe("Örnek ad");
    expect(found?.stages[2]).toMatchObject({ no: 0, date: "2027-06-01", state: "planned" });
    expect(found?.stages[2]?.deliveries).toMatchObject([{ name: "Örnek teslim" }]);
    expect(found?.end).toBe("2027-06-01");
  });

  it("say of a stage what the customer will read, and keep what is taken out in sight", async () => {
    const stage = await read<HubStage>("/stages/9");
    const [first] = stage.deliveries;
    const on = { stage: 9 };
    const found = stageOverWhole(
      over(stage, [
        draft("d1", "stage_date", { stage_id: stage.id, day: "2027-02-12", reason: "Örnek" }, on),
        draft("d2", "approval", { stage_id: stage.id }, on),
        draft("d3", "delivery", { removed: true }, { ...on, object_id: first?.id }),
        draft("d4", "test", { stage_id: stage.id, sentence: "Örnek test", limit: 5 }, on),
      ]),
    );
    expect(found).toMatchObject({ date: stage.date, asked_date: "2027-02-12", state: "asked" });
    expect(found.dates.at(-1)).toMatchObject({ state: "asked", reason: "Örnek" });
    expect(found.deliveries).toHaveLength(stage.deliveries.length);
    expect(found.tests.at(-1)).toMatchObject({ id: "d4", sentence: "Örnek test", limit: 5 });
  });

  it("take a question back", async () => {
    const stage = await read<HubStage>("/stages/8");
    const open = stage.dates.find((one) => one.state === "asked");
    const back = draft("d1", "stage_date", { taken_back: true }, { stage: 8, object_id: open?.id });
    const found = stageOverWhole(over(stage, [back]));
    expect(found.asked_date).toBeNull();
    expect(found.dates.some((one) => one.state === "asked")).toBe(false);
  });

  it("make a whole stage of a draft, with what hangs on it", async () => {
    const plan = await read<HubPlan>("/plan");
    const made = { product_id: plan.products[1]?.id, name: "Örnek yeni", day: "2027-06-01" };
    const all = over(plan, [
      draft("new", "stage", made),
      draft("t", "test", { stage_id: "new", sentence: "Örnek test" }),
    ]) as HubOursPlan;
    expect(madeWhole(all, "new")).toMatchObject({
      ...{ name: "Örnek yeni", no: 0, deliveries: [] },
      tests: [{ sentence: "Örnek test", results: [] }],
      product: { product: "newshift" },
    });
    expect(madeWhole(all, plan.products[1]?.stages[0]?.id ?? "")).toBeNull();
  });

  it("show the first day's note as it is written", async () => {
    const person = { id: "p", name: "Örnek Ada", title: null, side: "ours" as const };
    const letter = draft("l", "letter", { text: "Örnek merhaba" }, { person });
    const found = homeOver(over(await read("/home"), [letter]));
    expect(found.letter).toMatchObject({ text: "Örnek merhaba", signed_by: person });
  });
});

describe("a row that is moved", () => {
  it("stands behind the one before its new place", () => {
    const ids = ["a", "b", "c"];
    expect([0, 1, 2, 9].map((to) => behind(ids, "a", to))).toEqual([null, "b", "c", "c"]);
    expect(behind(ids, "c", 1)).toBe("a");
  });
});

describe("a day as it is typed", () => {
  const day = (text: string) => dayFrom(text, DAY);
  it("is read in the ways one writes it", () => {
    for (const text of [
      "14 Ocak",
      "14 oca",
      "14 OCAK 2027",
      "14.1",
      "14.01.2027",
      "14/1/2027",
      "2027-01-14",
    ])
      expect(day(text), text).toBe("2027-01-14");
    expect(day("24 Aralık")).toBe(DAY);
    expect(day("23 Aralık")).toBe("2027-12-23");
    expect(day("3 Şubat")).toBe("2027-02-03");
    expect(day("29 Şubat")).toBe("2028-02-29");
  });
  it("is none where it is no day", () => {
    for (const text of ["", "Ocak", "31 Şubat 2027", "45.1", "14 Foo", "14.13"])
      expect(day(text), text).toBeNull();
  });
  it("is written with its year when that is another one", () => {
    expect(written("2026-12-30", DAY)).toBe("30 Aralık");
    expect(day(written("2027-01-14", DAY))).toBe("2027-01-14");
  });
});
