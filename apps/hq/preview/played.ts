// The played server: it answers the hub's calls in the browser from the invented customers of the contract, and changes
// its own copy when a person does something, so the next read says it. It stands in for fetch. Nothing leaves the page:
// a call it does not know is refused here.

import {
  HUB_ACTS,
  type HubAct,
  type HubFrame,
  type HubHome,
  type HubMeeting,
  type HubMeetings,
  type HubPeople,
  type HubPlan,
  type HubStage,
  type HubTask,
} from "@hq/contracts";
import agency from "@hq/contracts/samples/hub/screens/ornek-ajans.json";
import maker from "@hq/contracts/samples/hub/screens/ornek-uretim.json";
import { many, none } from "./more.js";

export type Customer = {
  frame: HubFrame;
  home: HubHome;
  plan: HubPlan;
  meetings: HubMeetings;
  meeting: Record<string, HubMeeting>;
  stage: Record<string, HubStage>;
  people: HubPeople;
};
/** Each customer, the days worth seeing, and the page to open first. */
export const CUSTOMERS = {
  agency: {
    name: agency.frame.company.name,
    days: ["2026-12-24", "2027-01-05"],
    first: "/is-birligi",
  },
  maker: {
    name: maker.frame.company.name,
    days: ["2026-12-24", "2026-12-28"],
    first: "/is-birligi",
  },
  many: { name: many.name, days: ["2026-12-24"], first: "/is-birligi" },
  none: { name: none.name, days: ["2026-12-24"], first: "/is-birligi" },
} as const;
export type Who = keyof typeof CUSTOMERS;
const SAMPLES = { agency, maker } as unknown as Record<"agency" | "maker", Customer>;
const DATA: Record<Who, () => Customer> = {
  agency: () => structuredClone(SAMPLES.agency),
  maker: () => structuredClone(SAMPLES.maker),
  many: () => many.from(structuredClone(SAMPLES.agency)),
  none: () => none.from(structuredClone(SAMPLES.maker)),
};

const id = () => crypto.randomUUID();
const answer = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
class Refused extends Error {}

/** One customer on one day, from the start. Returns what answers their calls, after `wait` ms. */
export function play(who: Who, day: string, wait = 120) {
  const data = DATA[who]();
  data.frame.today = day;
  const now = () => `${day}T12:00:00+03:00`;
  const { me } = data.frame;
  const mine = { id: me.id, name: me.name, title: me.title, side: me.side };
  const meetings = () => Object.values(data.meeting);
  /** What waited for an answer about this stage is answered. */
  const answered = (stage: HubStage, kind: "date" | "approval") => {
    const left = data.home.waits.filter((one) => one.kind !== kind || one.on.no !== stage.no);
    if (data.frame.sides.hub) data.frame.sides.hub.waits -= data.home.waits.length - left.length;
    data.home.waits = left;
  };
  const settle = () => {
    // The main page and the plan say what the stages hold.
    for (const product of [...data.home.products, ...data.plan.products]) {
      for (const short of product.stages) {
        const { state, date, asked_date, closed_on, ready } = data.stage[short.no] ?? short;
        Object.assign(short, { state, date, asked_date, closed_on, ready });
      }
      product.end = product.stages.findLast((one) => one.state !== "dropped")?.date ?? null;
    }
    // The list says what the meetings hold.
    for (const one of data.meetings.meetings) {
      const whole = data.meeting[one.no];
      if (whole) one.points = whole.points.length;
    }
  };

  // An act that makes a new thing says its number, the others only that it went through.
  const acts: { [A in HubAct]?: (body: never) => unknown } = {
    answer_date: (body: { date_id: string; answer: "accepted" | "declined"; note?: string }) => {
      const stage = Object.values(data.stage).find((one) =>
        one.dates.some((date) => date.id === body.date_id),
      );
      const asked = stage?.dates.find((date) => date.id === body.date_id);
      if (!stage || !asked) throw new Refused("not_found");
      if (asked.state !== "asked") throw new Refused("already_answered");
      if (!stage.can.answer_date) throw new Refused("not_yours");
      Object.assign(asked, {
        state: body.answer,
        note: body.note ?? null,
        answered_by: mine,
        answered_at: now(),
      });
      stage.asked_date = null;
      stage.can.answer_date = false;
      if (body.answer === "accepted") stage.date = asked.date;
      answered(stage, "date");
      for (const one of meetings())
        for (const made of one.decisions)
          if (made.stage?.no === stage.no && made.date?.state === "asked")
            made.date.state = body.answer;
    },
    answer_approval: (body: {
      approval_id: string;
      answer: "approved" | "sent_back";
      note?: string;
    }) => {
      const stage = Object.values(data.stage).find((one) =>
        one.approvals.some((asked) => asked.id === body.approval_id),
      );
      const asked = stage?.approvals.find((one) => one.id === body.approval_id);
      if (!stage || !asked) throw new Refused("not_found");
      if (asked.answer) throw new Refused("already_answered");
      if (!stage.can.answer_approval) throw new Refused("not_yours");
      Object.assign(asked, {
        answer: body.answer,
        note: body.note ?? null,
        answered_by: mine,
        answered_at: now(),
      });
      const yes = body.answer === "approved";
      Object.assign(stage, { state: yes ? "done" : "working", closed_on: yes ? day : null });
      stage.can = { answer_date: false, answer_approval: false };
      answered(stage, "approval");
    },
    add_point: (body: { meeting_id: string; text: string }) => {
      const meeting = meetings().find((one) => one.id === body.meeting_id);
      if (!meeting) throw new Refused("not_found");
      if (!meeting.can.add_point) throw new Refused("meeting_over");
      meeting.points.push({
        id: id(),
        text: body.text,
        by: mine,
        state: "open",
        moved_to: null,
        file: null,
      });
    },
    tick_task: (body: { task_id: string }) => {
      const same = (task: HubTask) => task.id === body.task_id;
      const all = [
        ...data.plan.tasks,
        ...meetings().flatMap((one) => [...one.tasks, ...(one.last_time?.tasks ?? [])]),
      ];
      const found = all.filter(same);
      if (!found[0]) throw new Refused("not_found");
      if (found[0].owner.id !== me.id) throw new Refused("not_yours");
      if (found[0].done_at) throw new Refused("already_done");
      for (const task of found) Object.assign(task, { done_at: now(), done_by: mine });
    },
    put_letter_away: () => {
      data.home.letter = null;
    },
    ask_meeting: () => ({ no: Math.max(0, ...meetings().map((one) => one.no)) + 1 }),
  };

  const read = (path: string): unknown => {
    const [, what, no = ""] = /^\/([a-z]+)(?:\/(\d+))?$/.exec(path) ?? [];
    if (what === "frame") return data.frame;
    if (what === "home") return data.home;
    if (what === "plan") return data.plan;
    if (what === "people") return data.people;
    if (what === "meetings") return no ? data.meeting[no] : data.meetings;
    if (what === "stages") return data.stage[no];
    return undefined;
  };

  return async (path: string, body?: string): Promise<Response> => {
    // As long as a real answer takes, so that waiting can be seen.
    await new Promise((resolve) => setTimeout(resolve, body === undefined ? wait : wait * 3));
    if (body === undefined) {
      const found = read(path);
      return found ? answer(found) : answer({ error: "not_found" }, 404);
    }
    const name = path.replace("/acts/", "") as HubAct;
    const act = acts[name] as ((body: unknown) => unknown) | undefined;
    const parsed = HUB_ACTS[name]?.body.safeParse(JSON.parse(body));
    if (!act || !parsed?.success) return answer({ error: "bad_request" }, 400);
    let made: unknown;
    try {
      made = act(parsed.data);
    } catch (error) {
      if (error instanceof Refused) return answer({ error: error.message }, 409);
      throw error;
    }
    settle();
    return answer({ ok: true, ...(made as object | undefined) });
  };
}

/** Takes the place of fetch. Only the hub's own paths are answered; every other call is refused, here. */
export function standIn(server: ReturnType<typeof play>) {
  window.fetch = (input, init) => {
    const path = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (!path.startsWith("/api/c/hub/"))
      return Promise.reject(new TypeError(`the preview calls nothing outside: ${path}`));
    return server(
      path.slice("/api/c/hub".length),
      typeof init?.body === "string" ? init.body : undefined,
    );
  };
}
