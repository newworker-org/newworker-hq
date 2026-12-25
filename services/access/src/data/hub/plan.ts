// The plan: the products of a customer with their stages, one stage whole, and the tasks of both sides.

import type { HubPlan, HubProduct, HubStage, HubStageShort, HubTask } from "@hq/contracts";
import { type Names, names } from "./people.js";
import { type HubTx, rowsOf } from "./tx.js";

type StageRow = Omit<HubStageShort, "approver"> & { approver: string | null; product_id: string };

/** A stage in short. The agreed day, the first one and the one asked for come from hub_stage_day. */
const STAGE = `s.id, s.no, s.ord as order, s.name, s.state, y.agreed as date, y.first as first_date,
               y.asked as asked_date, s.closed_on, s.ready, s.approver, s.product_id`;
const STAGES = "hub_stage s join hub_stage_day y on y.stage_id = s.id";

export async function products(tx: HubTx, who: Names): Promise<HubProduct[]> {
  const rows = await rowsOf<Omit<HubProduct, "end" | "stages">>(
    tx,
    `select id, product, line, state, since as start from customer_product order by since nulls last, product, id`,
  );
  const stages = await rowsOf<StageRow>(tx, `select ${STAGE} from ${STAGES} order by s.ord`);
  return rows.map((product) => {
    const mine = stages.filter((s) => s.product_id === product.id);
    return {
      ...product,
      end: mine.findLast((s) => s.state !== "dropped")?.date ?? null,
      stages: mine.map((s) => ({ ...s, approver: who.of(s.approver) })),
    };
  });
}

type TaskRow = Omit<HubTask, "owner" | "done_by"> & {
  their_person: string | null;
  our_person: string | null;
  done_by: string | null;
};

export async function plan(tx: HubTx): Promise<HubPlan> {
  const who = await names(tx);
  const found = await products(tx, who);
  const deliveries = await rowsOf<{
    stage_id: string;
    name: string;
    state: HubStage["deliveries"][number]["state"];
  }>(
    tx,
    "select stage_id, name, state from hub_delivery where removed_at is null order by ord, id",
  );
  const tasks = await rowsOf<TaskRow>(
    tx,
    `select t.id, t.no, t.text, t.their_person, t.our_person, t.due, t.done_at, t.done_by, m.no as meeting, r.no as request
       from hub_task t left join hub_meeting m on m.id = t.meeting_id left join hub_request r on r.id = t.request_id
      where t.removed_at is null and (t.meeting_id is null or m.note_state = 'shared')
      order by t.done_at is not null, t.due nulls last, t.no`,
  );
  return {
    products: found.map((p) => ({
      ...p,
      stages: p.stages.map((s) => ({
        ...s,
        deliveries: deliveries.filter((d) => d.stage_id === s.id),
      })),
    })),
    tasks: tasks.flatMap(({ their_person, our_person, done_by, ...t }) => {
      const owner = who.of(their_person, our_person);
      return owner ? [{ ...t, owner, done_by: who.by(done_by) }] : [];
    }),
  };
}

/** One stage whole, by its number. Null: this customer has no such stage. */
export async function stage(tx: HubTx, no: number): Promise<HubStage | null> {
  type Written<T, K extends keyof T> = Omit<T, K> & { [P in K]: string | null };
  type FileRow = Written<NonNullable<HubStage["deliveries"][number]["file"]>, "by">;
  type Row = StageRow &
    Pick<HubStage, "product" | "dropped_reason" | "tests"> & {
      may_answer: boolean;
      dates: Written<HubStage["dates"][number], "asked_by" | "answered_by">[];
      deliveries: (Omit<HubStage["deliveries"][number], "file"> & { file: FileRow | null })[];
      approvals: Written<HubStage["approvals"][number], "asked_by" | "answered_by">[];
      decisions: (Omit<HubStage["decisions"][number], "date" | "stage"> & {
        date_id: string | null;
      })[];
    };
  const list = (sql: string) => `(select coalesce(json_agg(x), '[]') from (${sql}) x)`;
  const row = (
    await rowsOf<Row>(
      tx,
      `select ${STAGE}, s.reason as dropped_reason, ${tx.side === "ours" ? "false" : "hub_may_answer(s.id)"} as may_answer,
              (select json_build_object('id', p.id, 'product', p.product, 'line', p.line)
                 from customer_product p where p.id = s.product_id) as product,
              ${list(`select d.id, d.day as date, d.state, d.reason, d.who as asked_by, d.at as asked_at, d.answered_by,
                             d.answered_at, d.note
                        from hub_stage_date d where d.stage_id = s.id order by d.at, d.id`)} as dates,
              ${list(`select d.id, d.name, d.state, d.line, d.link, d.page,
                             case when f.id is not null then json_build_object('id', f.id, 'no', f.no, 'name', f.name,
                               'type', f.type, 'bytes', f.bytes, 'at', f.at, 'by', f.who) end as file
                        from hub_delivery d left join hub_file f on f.id = d.file_id
                       where d.stage_id = s.id and d.removed_at is null order by d.ord, d.id`)} as deliveries,
              ${list(`select t.id, t.sentence, t.limit_value as limit,
                             ${list(`select r.id, r.day as on, r.passed, r.result, r.out_of
                                       from hub_test_result r where r.test_id = t.id order by r.day, r.at`)} as results
                        from hub_test t where t.stage_id = s.id and t.removed_at is null order by t.ord, t.id`)} as tests,
              ${list(`select a.id, a.who as asked_by, a.at as asked_at, a.answer, a.answered_by, a.answered_at, a.note
                        from hub_approval a where a.stage_id = s.id and a.taken_back_at is null order by a.at, a.id`)} as approvals,
              ${list(`select d.id, d.no, d.text, d.reason, d.state, d.at, m.no as meeting, d.date_id
                        from hub_decision d left join hub_meeting m on m.id = d.meeting_id
                       where d.stage_id = s.id and d.removed_at is null and (d.meeting_id is null or m.note_state = 'shared')
                         and not exists (select from hub_decision c where c.corrects = d.id and c.removed_at is null)
                       order by d.at, d.no`)} as decisions
         from ${STAGES} where s.no = $1`,
      [no],
    )
  )[0];
  if (!row) return null;
  const who = await names(tx);
  const { may_answer, approver, dates, deliveries, approvals, decisions, ...short } = row;
  /** The question a decision opened, from the day that was agreed when it was asked. */
  const dateOf = (id: string | null) => {
    const asked = dates.find((d) => d.id === id);
    if (!asked) return null;
    const agreed = dates
      .filter((d) => d.state === "first" || d.state === "accepted")
      .map((d) => ({ day: d.date, at: Date.parse(d.answered_at ?? d.asked_at) }))
      .filter((d) => d.at <= Date.parse(asked.asked_at))
      .sort((a, b) => b.at - a.at)[0];
    return { from: agreed?.day ?? row.first_date, to: asked.date, state: asked.state };
  };
  const both = <T extends { asked_by: string | null; answered_by: string | null }>(one: T) => ({
    ...one,
    asked_by: who.by(one.asked_by),
    answered_by: who.by(one.answered_by),
  });
  return {
    ...short,
    approver: who.of(approver),
    dates: dates.map(both),
    approvals: approvals.map(both),
    deliveries: deliveries.map((d) => ({ ...d, file: d.file && fileOut(d.file, who) })),
    decisions: decisions.map(({ date_id, ...d }) => ({
      ...d,
      stage: { no: row.no, name: row.name, product: row.product.product },
      date: dateOf(date_id),
    })),
    can: {
      answer_date: may_answer && dates.some((d) => d.state === "asked"),
      answer_approval: may_answer && approvals.some((a) => a.answer === null),
    },
  };
}

/** A file with the person who sent it. One that a rule or an agent of ours made has a sender without a name. */
function fileOut<T extends { id: string; by: string | null }>(file: T, who: Names) {
  const nameless = { id: file.id, name: null, title: null, side: "ours" as const };
  return { ...file, by: who.by(file.by) ?? nameless };
}
