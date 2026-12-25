// The played server: it answers the hub's calls in the browser from the invented customers of the contract, and changes
// its own copy when a person does something, so the next read says it. It stands in for fetch. Nothing leaves the page:
// a call it does not know is refused here.

import {
  HUB_ACTS,
  type HubAct,
  type HubFrame,
  type HubMeeting,
  type HubMeetings,
  type HubPeople,
  type HubStage,
  type HubTask,
} from "@hq/contracts";
import agency from "@hq/contracts/samples/hub/screens/ornek-ajans.json";
import maker from "@hq/contracts/samples/hub/screens/ornek-uretim.json";

type Customer = {
  frame: HubFrame;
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
    first: "/is-birligi/gorusmeler?ac=gorusme-7",
  },
  maker: {
    name: maker.frame.company.name,
    days: ["2026-12-24", "2026-12-28"],
    first: "/is-birligi/gorusmeler",
  },
} as const;
export type Who = keyof typeof CUSTOMERS;
const DATA = { agency, maker } as unknown as Record<Who, Customer>;

const id = () => crypto.randomUUID();
const answer = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
class Refused extends Error {}

/** One customer on one day, from the start. Returns what answers their calls, after `wait` ms. */
export function play(who: Who, day: string, wait = 120) {
  const data = structuredClone(DATA[who]);
  data.frame.today = day;
  const now = () => `${day}T12:00:00+03:00`;
  const { me } = data.frame;
  const mine = { id: me.id, name: me.name, title: me.title, side: me.side };
  const meetings = () => Object.values(data.meeting);
  const settle = () => {
    // The list says what the meetings hold.
    for (const one of data.meetings.meetings) {
      const whole = data.meeting[one.no];
      if (whole) one.points = whole.points.length;
    }
  };

  const acts: { [A in HubAct]?: (body: never) => void } = {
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
      if (data.frame.sides.hub) data.frame.sides.hub.waits -= 1;
      for (const one of meetings())
        for (const made of one.decisions)
          if (made.stage?.no === stage.no && made.date?.state === "asked")
            made.date.state = body.answer;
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
      const all = meetings().flatMap((one) => [...one.tasks, ...(one.last_time?.tasks ?? [])]);
      const found = all.filter(same);
      if (!found[0]) throw new Refused("not_found");
      if (found[0].owner.id !== me.id) throw new Refused("not_yours");
      if (found[0].done_at) throw new Refused("already_done");
      for (const task of found) Object.assign(task, { done_at: now(), done_by: mine });
    },
    ask_meeting: () => {},
  };

  const read = (path: string): unknown => {
    const [, what, no = ""] = /^\/([a-z]+)(?:\/(\d+))?$/.exec(path) ?? [];
    if (what === "frame") return data.frame;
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
    const act = acts[name] as ((body: unknown) => void) | undefined;
    const parsed = HUB_ACTS[name]?.body.safeParse(JSON.parse(body));
    if (!act || !parsed?.success) return answer({ error: "bad_request" }, 400);
    try {
      act(parsed.data);
    } catch (error) {
      if (error instanceof Refused) return answer({ error: error.message }, 409);
      throw error;
    }
    settle();
    return answer({ ok: true });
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
