// The played server: it answers the hub's calls in the browser from the invented customers of the contract, and changes
// its own copy when a person does something, so the next read says it. It stands in for fetch. Nothing leaves the page:
// a call it does not know is refused here.

import {
  HUB_ACTS,
  type HubAct,
  type HubFrame,
  type HubHome,
  type HubMeeting,
  type HubMeetingFound,
  type HubMeetings,
  type HubPeople,
  type HubPlan,
  type HubRequest,
  type HubRequestKind,
  type HubRequests,
  type HubStage,
  type HubTask,
} from "@hq/contracts";
import agency from "@hq/contracts/samples/hub/screens/ornek-ajans.json";
import maker from "@hq/contracts/samples/hub/screens/ornek-uretim.json";
import type { z } from "zod";
import { addWorking } from "../src/hub/dates.js";
import { foldName } from "../src/ui/fold.js";
import { many, none, sixty } from "./more.js";
import { fillMade, madeCustomer } from "./played-setup.js";

export type Customer = {
  frame: HubFrame;
  home: HubHome;
  plan: HubPlan;
  meetings: HubMeetings;
  meeting: Record<string, HubMeeting>;
  stage: Record<string, HubStage>;
  requests: HubRequests;
  request: Record<string, HubRequest>;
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
  /** Or the one the form of our side made last. */
  none: {
    get name() {
      return madeCustomer()?.name ?? none.name;
    },
    ...({ days: ["2026-12-24"], first: "/is-birligi" } as const),
  },
  sixty: { name: sixty.name, days: ["2026-12-24"], first: "/is-birligi/gorusmeler" },
} as const;
export type Who = keyof typeof CUSTOMERS;
const SAMPLES = { agency, maker } as unknown as Record<"agency" | "maker", Customer>;
const DATA: Record<Who, () => Customer> = {
  agency: () => structuredClone(SAMPLES.agency),
  maker: () => structuredClone(SAMPLES.maker),
  many: () => many.from(structuredClone(SAMPLES.agency)),
  none: () => fillMade(none.from(structuredClone(SAMPLES.maker))),
  sixty: () => sixty.from(structuredClone(SAMPLES.agency)),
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
  /** A new request, as the service writes it: its answer is due in working hours. */
  const newRequest = (kind: HubRequestKind, title: string, text?: string, productId?: string) => {
    const no = Math.max(0, ...data.requests.requests.map((one) => one.no)) + 1;
    const { answer_minutes, working_hours } = data.requests;
    const due = addWorking(day, "12.00", answer_minutes[kind], working_hours);
    const found = data.home.products.find((one) => one.id === productId);
    const short = {
      ...{ id: id(), no, kind, title, state: "sent" as const, from: mine, owner: null },
      ...{ at: now(), answer_due: `${due.day}T${due.time.replace(".", ":")}:00+03:00` },
      ...{ first_answer_at: null, last_at: now() },
    };
    data.requests.requests.unshift(short);
    data.request[no] = {
      ...short,
      ...{
        text: text ?? null,
        page: null,
        files: [],
        lines: [],
        meeting: null,
        can: { write: true },
      },
      product: found ? { id: found.id, product: found.product, line: found.line } : null,
    };
    return { no };
  };
  /** Told of, their bytes not here yet. */
  const told = new Map<string, z.output<(typeof HUB_ACTS)["add_file"]["body"]>>();
  let fileNo = 100;
  /** What waited for an answer about this stage or request is answered. */
  const answered = (on: { no: number }, kind: "date" | "approval" | "answer") => {
    const left = data.home.waits.filter((one) => one.kind !== kind || one.on.no !== on.no);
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

  let calendarSince: string | null = null;
  let addresses = 0;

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
    new_calendar: () => {
      calendarSince = now();
      addresses += 1;
      return { path: `/api/c/calendar/${`ornek${addresses}`.padEnd(43, "0")}.ics` };
    },
    put_letter_away: () => {
      data.home.letter = null;
    },
    ask_meeting: (body: { title: string; text?: string; product_id?: string }) =>
      newRequest("ask", body.title, body.text, body.product_id),
    send_request: (body: {
      kind: HubRequestKind;
      title: string;
      text?: string;
      product_id?: string;
    }) => newRequest(body.kind, body.title, body.text, body.product_id),
    write_line: (body: { request_id: string; text: string }) => {
      const whole = Object.values(data.request).find((one) => one.id === body.request_id);
      const short = data.requests.requests.find((one) => one.id === body.request_id);
      if (!whole || !short) throw new Refused("not_found");
      whole.lines.push({ id: id(), by: mine, at: now(), text: body.text, file: null });
      for (const one of [whole, short]) {
        one.last_at = now();
        if (one.state === "waits_for_you" || one.state === "done") one.state = "working";
      }
      answered(whole, "answer");
    },
    add_file: (body: z.output<(typeof HUB_ACTS)["add_file"]["body"]>) => {
      const file = id();
      told.set(file, body);
      return { id: file };
    },
  };

  /** The lines of the shared notes and decisions that hold these words, the newest meeting first. */
  const search = (words: string): { found: HubMeetingFound[] } => {
    const needle = foldName(words);
    const found = meetings()
      .sort((a, b) => b.starts_at.localeCompare(a.starts_at))
      .flatMap((m) => {
        const meeting = { no: m.no, title: m.title, starts_at: m.starts_at };
        const said = m.decisions.map((d) => ({
          ...{ meeting, kind: "decision" as const, topic: null, text: d.text },
          reason: foldName(d.text).includes(needle) ? null : d.reason,
          words: `${d.text} ${d.reason ?? ""}`,
        }));
        const noted = m.notes.items.map((n) => ({
          meeting,
          kind: n.topic === null ? ("summary" as const) : ("note" as const),
          topic: n.topic,
          text: n.text,
          reason: null,
          words: `${n.topic ?? ""} ${n.text}`,
        }));
        return [...said, ...noted];
      })
      .filter((one) => foldName(one.words).includes(needle))
      .slice(0, 30);
    return { found: found.map(({ words: _, ...line }) => line) };
  };

  const read = (path: string): unknown => {
    if (path.startsWith("/meetings/search?"))
      return search(new URLSearchParams(path.slice(path.indexOf("?"))).get("q") ?? "");
    const [, what, no = ""] = /^\/([a-z]+)(?:\/(\d+))?$/.exec(path) ?? [];
    if (what === "frame") return data.frame;
    if (what === "home") return data.home;
    if (what === "plan") return data.plan;
    if (what === "people") return data.people;
    if (what === "calendar") return { since: calendarSince };
    if (what === "meetings") return no ? data.meeting[no] : data.meetings;
    if (what === "requests") return no ? data.request[no] : data.requests;
    if (what === "stages") return data.stage[no];
    return undefined;
  };

  /** The bytes of a file: only now it exists, for the meeting or the request it belongs to. */
  const take = (file: string, bytes: Blob) => {
    const it = told.get(file);
    if (!it) return answer({ error: "not_found" }, 404);
    if (it.bytes !== bytes.size) return answer({ error: "bad_request" }, 400);
    told.delete(file);
    const no = ++fileNo;
    const { to, name, type } = it;
    const made = { ...{ id: file, no, name, type, bytes: it.bytes }, ...{ at: now(), by: mine } };
    if (to?.kind === "meeting")
      meetings()
        .find((one) => one.id === to.id)
        ?.files.push(made);
    if (to?.kind === "request")
      Object.values(data.request)
        .find((one) => one.id === to.id)
        ?.files.push(made);
    return answer({ ok: true, no });
  };

  const server = async (path: string, body?: string, bytes?: Blob): Promise<Response> => {
    if (path === SIGN_OUT) return answer({ ok: true });
    if (bytes) return take(path.replace("/files/", ""), bytes);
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
  /** Our side of the same customer reads and writes the same rows (played-ours.ts). */
  return Object.assign(server, {
    data,
    settle,
    look: <T>(path: string) => structuredClone(read(path)) as T,
  });
}

/** The one call of the door the hub makes. */
const SIGN_OUT = "/api/c/sign-out";

/** The line to the service: `down` breaks everything that is sent, a file in the middle of its way. */
export const line = { down: false };

/** Takes the place of the one XMLHttpRequest of the hub (putFile, src/hub/api.ts): ten steps, then the answer. */
export function playedPut(server: ReturnType<typeof play>, stepMs: number) {
  return class {
    upload: { onprogress?: (event: object) => void } = {};
    onload?: () => void;
    onerror?: () => void;
    status = 0;
    responseText = "";
    private path = "";
    open(_method: string, path: string) {
      this.path = path.slice("/api/c/hub".length);
    }
    async send(file: Blob) {
      for (let step = 1; step <= 10; step++) {
        await new Promise((resolve) => setTimeout(resolve, stepMs));
        if (line.down && step > 6) return this.onerror?.();
        this.upload.onprogress?.({ lengthComputable: true, loaded: step, total: 10 });
      }
      const reply = await server(this.path, undefined, file);
      this.status = reply.status;
      this.responseText = await reply.text();
      this.onload?.();
    }
  };
}

/** Takes the place of fetch. Only the hub's paths and the Panel's are answered; every other call is refused, here. */
export function standIn(
  server: ReturnType<typeof play>,
  ours?: (path: string, body?: string) => Promise<Response>,
  panel?: (path: string, body?: string) => Promise<Response>,
) {
  window.XMLHttpRequest = playedPut(server, 120) as unknown as typeof XMLHttpRequest;
  window.fetch = (input, init) => {
    const path = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const OURS = "/api/customers";
    if (ours && path === "/api/sign-out") return Promise.resolve(answer({ next: null }));
    if (ours && (path === OURS || path.startsWith(`${OURS}/`)))
      return ours(path.slice(OURS.length), typeof init?.body === "string" ? init.body : undefined);
    if (panel && /^\/api\/c\/(session|me|brains\/)/.test(path))
      return panel(
        path.slice("/api/c".length),
        typeof init?.body === "string" ? init.body : undefined,
      );
    if (!path.startsWith("/api/c/hub/") && path !== SIGN_OUT)
      return Promise.reject(new TypeError(`the preview calls nothing outside: ${path}`));
    // A file is told of before its line breaks: that shows more than a call that never went.
    if (line.down && init?.body && !path.endsWith("/add_file"))
      return new Promise((_, reject) => setTimeout(() => reject(new TypeError("line down")), 400));
    return server(
      path.replace("/api/c/hub", ""),
      typeof init?.body === "string" ? init.body : undefined,
    );
  };
}
