// The changes that are not published, laid over what the customer reads: the page then looks as it will once they are
// published. Without a screen, so a test can read it. What is taken out stays among the rows of a stage's window, where
// it can be taken back (StageRows.tsx draws it struck through).

import {
  type HubHome,
  type HubOursDraft,
  type HubOursEdit,
  type HubPlan,
  type HubStage,
  type HubStageShort,
  placed,
} from "@hq/contracts";

type Changes = {
  [O in HubOursEdit["object"]]: UnionToIntersection<Extract<HubOursEdit, { object: O }>["change"]>;
};
type UnionToIntersection<U> = (U extends unknown ? (one: Partial<U>) => void : never) extends (
  all: infer I,
) => void
  ? I
  : never;
/** One change, with the words its object can have (contracts/hub-ours-drafts.ts). */
export type Change<O extends HubOursEdit["object"]> = HubOursDraft & { change: Changes[O] };

export const changesOf = <O extends HubOursEdit["object"]>(drafts: HubOursDraft[], object: O) =>
  drafts.filter((one) => one.object === object) as Change<O>[];
/** The draft of a row: what changes in it, or the one it comes from. */
export const draftOf = (drafts: HubOursDraft[], row: string) =>
  drafts.find((one) => one.object_id === row || one.id === row);

export const marksOf = (answer: object | undefined) =>
  (answer as { marks?: { drafts: HubOursDraft[] } } | undefined)?.marks?.drafts ?? [];

/** Puts rows in the order they get, the new ones among them. */
function inOrder<R extends { id: string }>(
  rows: R[],
  drafts: Change<"stage" | "delivery" | "test">[],
) {
  const moves = drafts
    .filter((one) => one.object_id === null || one.change.after !== undefined)
    .map((one) => ({ id: one.object_id ?? one.id, after: one.change.after }))
    .filter((one) => rows.some((row) => row.id === one.id));
  const made = new Set(drafts.filter((one) => one.object_id === null).map((one) => one.id));
  const there = rows.filter((row) => !made.has(row.id)).map((row) => row.id);
  const at = new Map(placed(there, moves).map((id, i) => [id, i]));
  return [...rows].sort((a, b) => (at.get(a.id) ?? 0) - (at.get(b.id) ?? 0));
}

/** The words of a stage as they will be. */
function stageOver<S extends HubStageShort>(stage: S, drafts: HubOursDraft[]): S {
  const own = changesOf(drafts, "stage").find((one) => one.object_id === stage.id);
  const days = changesOf(drafts, "stage_date");
  const asked = days.find((one) => one.change.stage_id === stage.id)?.change.day;
  const dayBack = days.some((one) => one.change.taken_back && one.stage === stage.no);
  const approvals = changesOf(drafts, "approval");
  const wants = approvals.some((one) => one.change.stage_id === stage.id);
  const back = approvals.some((one) => one.change.taken_back && one.stage === stage.no);
  const { name, state, ready } = { ...stage, ...own?.change } as HubStageShort;
  return {
    ...stage,
    name,
    ready,
    state: wants ? "asked" : back && state === "asked" ? "working" : state,
    approver: own && own.change.approver !== undefined ? own.person : stage.approver,
    asked_date: asked ?? (dayBack ? null : stage.asked_date),
  };
}

/** A stage that is not published yet. It has no number, so its `no` is 0. */
function madeStage(draft: Change<"stage">): HubStageShort {
  const day = draft.change.day as string;
  return {
    ...{ id: draft.id, no: 0, order: 0, name: draft.change.name as string, state: "planned" },
    ...{ date: day, first_date: day, asked_date: null, closed_on: null, ready: 0 },
    approver: draft.person,
  };
}

type Product<S> = { id: string; end: string | null; stages: S[] };
function productsOver<S extends HubStageShort, P extends Product<S>>(
  products: P[],
  drafts: HubOursDraft[],
  whole: (stage: HubStageShort) => S,
): P[] {
  const changes = changesOf(drafts, "stage");
  return products.map((product) => {
    const made = changes.filter(
      (one) => one.object_id === null && one.change.product_id === product.id,
    );
    const rows = [
      ...product.stages.map((one) => stageOver(one, drafts)),
      ...made.map((one) => whole(madeStage(one))),
    ];
    const stages = inOrder(rows, changes).map((one, i) => ({ ...one, order: i + 1 }));
    const days = stages.filter((one) => one.state !== "dropped").map((one) => one.date);
    return { ...product, stages, end: days.sort().at(-1) ?? null };
  });
}

export function homeOver(home: HubHome): HubHome {
  const drafts = marksOf(home);
  if (drafts.length === 0) return home;
  const letter = changesOf(drafts, "letter")[0];
  const signed = letter?.person ?? home.letter?.signed_by;
  return {
    ...home,
    products: productsOver(home.products, drafts, (one) => one),
    letter:
      letter?.change.text && signed
        ? { text: letter.change.text, signed_by: signed, at: letter.at }
        : home.letter,
  };
}

type Short = HubPlan["products"][number]["stages"][number];
export function planOver(plan: HubPlan): HubPlan {
  const drafts = marksOf(plan);
  if (drafts.length === 0) return plan;
  const products = productsOver<Short, HubPlan["products"][number]>(
    plan.products,
    drafts,
    (one) => ({ ...one, deliveries: [] }),
  );
  const changes = changesOf(drafts, "delivery");
  const over = (stage: Short): Short => {
    // On our side they come with their id (hubOursPlan).
    const there = stage.deliveries as (Short["deliveries"][number] & { id: string })[];
    const rows = [
      ...there.map((one) => ({
        ...one,
        ...changes.find((draft) => draft.object_id === one.id)?.change,
      })),
      ...changes
        .filter((one) => one.object_id === null && one.change.stage_id === stage.id)
        .map((one) => ({ state: "planned" as const, ...one.change, id: one.id })),
    ].filter((one) => !("removed" in one && one.removed));
    return {
      ...stage,
      deliveries: inOrder(rows, changes).map((one) => ({
        id: one.id,
        name: one.name as string,
        state: one.state,
      })),
    };
  };
  return {
    ...plan,
    products: products.map((one) => ({ ...one, stages: one.stages.map(over) })),
  };
}

type Delivery = HubStage["deliveries"][number];
type Test = HubStage["tests"][number];
export const stageOverWhole = (stage: HubStage): HubStage => wholeOver(stage, marksOf(stage));

function wholeOver(stage: HubStage, drafts: HubOursDraft[]): HubStage {
  if (drafts.length === 0) return stage;
  const own = changesOf(drafts, "stage").find((one) => one.object_id === stage.id);
  const mine = <C extends Change<"delivery" | "test">>(all: C[]) =>
    all.filter((one) => one.object_id !== null || one.change.stage_id === stage.id);
  const deliveries = mine(changesOf(drafts, "delivery"));
  const tests = mine(changesOf(drafts, "test"));
  const asks = changesOf(drafts, "stage_date");
  const asked = asks.find((one) => one.change.stage_id === stage.id);
  const answered = asked || asks.some((one) => one.change.taken_back);
  const file = { file: null, link: null, page: null };
  return {
    ...stageOver(stage, drafts),
    dropped_reason: own?.change.reason ?? stage.dropped_reason,
    dates: [
      ...stage.dates.filter((one) => !(answered && one.state === "asked")),
      ...(asked
        ? [
            {
              ...{ id: asked.id, date: asked.change.day as string, state: "asked" as const },
              ...{ reason: asked.change.reason ?? null, asked_by: asked.by, asked_at: asked.at },
              ...{ answered_by: null, answered_at: null, note: null },
            },
          ]
        : []),
    ],
    deliveries: inOrder(
      [
        ...stage.deliveries.map((one): Delivery => {
          const change = deliveries.find((draft) => draft.object_id === one.id)?.change;
          const { name, state, line, link } = { ...one, ...change };
          return { ...one, name, state, line, link };
        }),
        ...deliveries
          .filter((one) => one.object_id === null)
          .map(
            ({ id, change: c }): Delivery => ({
              ...{ id, name: c.name as string, state: c.state ?? "planned", line: c.line ?? null },
              ...{ ...file, link: c.link ?? null },
            }),
          ),
      ],
      deliveries,
    ),
    tests: inOrder(
      [
        ...stage.tests.map((one) =>
          testOver(
            one,
            tests.find((draft) => draft.object_id === one.id),
          ),
        ),
        ...tests
          .filter((one) => one.object_id === null)
          .map((one) => testOver({ id: one.id, sentence: "", limit: null, results: [] }, one)),
      ],
      tests,
    ),
  };
}

function testOver(test: Test, draft: Change<"test"> | undefined): Test {
  if (!draft) return test;
  const { sentence, limit, result } = draft.change;
  return {
    ...test,
    sentence: sentence ?? test.sentence,
    limit: limit === undefined ? test.limit : limit,
    results: result
      ? [
          ...test.results,
          {
            ...{ id: draft.id, on: result.day, passed: result.passed },
            ...{ result: result.result, out_of: result.out_of },
          },
        ]
      : test.results,
  };
}

/** A new stage whole, as its window shows it: from its draft and what hangs on it. */
export function madeWhole(plan: HubPlan | undefined, id: string): HubStage | null {
  const drafts = marksOf(plan);
  const product = plan && planOver(plan).products.find((p) => p.stages.some((s) => s.id === id));
  const short = product?.stages.find((one) => one.id === id && one.no === 0);
  if (!product || !short) return null;
  const { deliveries: _, ...stage } = short;
  const first = { id, date: stage.date, state: "first" as const, reason: null };
  const nobody = { asked_by: null, answered_by: null, answered_at: null, note: null };
  return wholeOver(
    {
      ...stage,
      product: { id: product.id, product: product.product, line: product.line },
      dropped_reason: null,
      dates: [{ ...first, ...nobody, asked_at: draftOf(drafts, id)?.at ?? "" }],
      ...{ deliveries: [], tests: [], approvals: [], decisions: [] },
      can: { answer_date: false, answer_approval: false },
    },
    drafts.filter((one) => (one.change as { stage_id?: string }).stage_id === id),
  );
}

/** Behind which row the one at `from` stands once it is put at `to`: null is the first place. */
export function behind(ids: string[], id: string, to: number): string | null {
  const others = ids.filter((one) => one !== id);
  return others[Math.min(Math.max(to, 0), others.length) - 1] ?? null;
}
